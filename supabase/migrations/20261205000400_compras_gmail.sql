-- Facturas de compra desde el Gmail de compras de Selecta.
--
-- La edge function sincronizar-gmail-compras (cron cada 10 min) lee el buzón por la API de
-- Gmail (solo lectura; la llave de acceso vive en el Vault), toma los correos con la factura
-- electrónica DIAN (ZIP/XML), guarda el XML y el PDF y llama a fn_ingresar_factura_compra:
--   · proveedor por NIT (lo crea si no existe),
--   · la factura con cada producto (cantidad, unidad, precio, IVA),
--   · cada producto ligado a su insumo cuando ya se aprendió (proveedor + código/descripción),
--   · el precio del insumo actualizado con la compra más reciente (historial en v_precios_insumo),
--   · la cuenta por pagar con su vencimiento (programación de pagos).
-- El costo se toma antes de IVA.

-- ── Conexión con Gmail ─────────────────────────────────────────────────────────────────────
create table if not exists public.gmail_conexion (
  id smallint primary key default 1 check (id = 1),
  correo text,
  conectado_at timestamptz,
  conectado_por uuid references auth.users(id) on delete set null,
  ultimo_sync_at timestamptz,
  ultimo_ok_at timestamptz,
  ultimo_error text,
  historial_completo boolean not null default false
);
alter table public.gmail_conexion enable row level security;  -- sin políticas: solo funciones

create or replace function public.fn_gmail_guardar_conexion(p_correo text, p_refresh text, p_user uuid)
returns void
language plpgsql
security definer
set search_path = public, vault, pg_temp
as $$
declare v_id uuid;
begin
  if coalesce(trim(p_refresh), '') = '' then raise exception 'Google no entregó la llave de acceso'; end if;
  select id into v_id from vault.secrets where name = 'gmail_refresh_token';
  if v_id is null then
    perform vault.create_secret(p_refresh, 'gmail_refresh_token', 'Llave de acceso (solo lectura) al Gmail de compras');
  else
    perform vault.update_secret(v_id, p_refresh);
  end if;
  insert into public.gmail_conexion (id, correo, conectado_at, conectado_por, ultimo_error)
  values (1, p_correo, now(), p_user, null)
  on conflict (id) do update set correo = excluded.correo, conectado_at = now(), conectado_por = excluded.conectado_por,
    ultimo_error = null,
    historial_completo = case when public.gmail_conexion.correo is distinct from excluded.correo then false
                              else public.gmail_conexion.historial_completo end;
end;
$$;
revoke execute on function public.fn_gmail_guardar_conexion(text, text, uuid) from public, anon, authenticated;

create or replace function public.fn_gmail_token()
returns text
language sql
security definer
set search_path = public, vault, pg_temp
as $$ select decrypted_secret from vault.decrypted_secrets where name = 'gmail_refresh_token' $$;
revoke execute on function public.fn_gmail_token() from public, anon, authenticated;

create or replace function public.fn_gmail_marcar_sync(p_ok boolean, p_error text, p_historial_completo boolean default null)
returns void
language sql
security definer
set search_path = public, pg_temp
as $$
  update public.gmail_conexion set
    ultimo_sync_at = now(),
    ultimo_ok_at = case when p_ok then now() else ultimo_ok_at end,
    ultimo_error = case when p_ok then null else left(p_error, 500) end,
    historial_completo = coalesce(p_historial_completo, historial_completo)
  where id = 1;
$$;
revoke execute on function public.fn_gmail_marcar_sync(boolean, text, boolean) from public, anon, authenticated;

-- ── Facturas de compra ─────────────────────────────────────────────────────────────────────
create table if not exists public.facturas_compra (
  id uuid primary key default gen_random_uuid(),
  proveedor_id uuid references public.proveedores(id) on delete set null,
  tipo text not null default 'factura' check (tipo in ('factura', 'nota_credito')),
  numero text,
  cufe text unique,
  fecha date,
  vencimiento date,
  forma_pago text check (forma_pago in ('contado', 'credito')),
  emisor_nit text,
  emisor_nombre text,
  receptor_nit text,
  receptor_nombre text,
  subtotal numeric,
  impuestos numeric,
  total numeric,
  moneda text,
  xml_path text,
  pdf_path text,
  origen text not null default 'gmail' check (origen in ('gmail', 'manual')),
  gmail_message_id text,
  remitente text,
  asunto text,
  recibido_at timestamptz,
  estado text not null default 'registrada' check (estado in ('registrada', 'descartada')),
  motivo text,
  evento_id uuid references public.eventos(id) on delete set null,
  cuenta_por_pagar_id uuid references public.cuentas_por_pagar(id) on delete set null,
  created_at timestamptz not null default now()
);
create unique index if not exists facturas_compra_numero_uidx on public.facturas_compra (emisor_nit, tipo, numero) where numero is not null;
create index if not exists facturas_compra_fecha_idx on public.facturas_compra (fecha desc);
create index if not exists facturas_compra_proveedor_idx on public.facturas_compra (proveedor_id, fecha desc);

create table if not exists public.facturas_compra_items (
  id uuid primary key default gen_random_uuid(),
  factura_id uuid not null references public.facturas_compra(id) on delete cascade,
  linea int not null,
  codigo text,
  descripcion text,
  cantidad numeric,
  unidad text,
  precio_unitario numeric,
  subtotal numeric,
  iva_pct numeric,
  impuestos numeric,
  ingrediente_id uuid references public.ingredientes_catalogo(id) on delete set null,
  -- Unidades del insumo (gr, ml, und) que trae una unidad facturada. Ej.: 1 KGM → 1000 gr.
  factor numeric check (factor is null or factor > 0),
  asociado text check (asociado in ('aprendido', 'manual', 'ignorado')),
  costo_unitario_base numeric generated always as (
    case when factor > 0 and cantidad > 0 and subtotal is not null then round(subtotal / (cantidad * factor), 4) end
  ) stored,
  unique (factura_id, linea)
);
create index if not exists facturas_compra_items_ing_idx on public.facturas_compra_items (ingrediente_id);

-- Lo aprendido: este producto de este proveedor es este insumo (o se ignora: flete, bolsas).
create table if not exists public.proveedor_producto_insumo (
  proveedor_id uuid not null references public.proveedores(id) on delete cascade,
  clave text not null,
  ingrediente_id uuid references public.ingredientes_catalogo(id) on delete cascade,
  factor numeric check (factor is null or factor > 0),
  ignorar boolean not null default false,
  actualizado_por uuid references auth.users(id) on delete set null,
  updated_at timestamptz not null default now(),
  primary key (proveedor_id, clave)
);

-- Correos ya revisados (para no volver a bajarlos).
create table if not exists public.gmail_mensajes (
  message_id text primary key,
  recibido_at timestamptz,
  remitente text,
  asunto text,
  estado text not null check (estado in ('factura', 'sin_factura', 'duplicada', 'venta', 'error')),
  motivo text,
  factura_compra_id uuid references public.facturas_compra(id) on delete set null,
  procesado_at timestamptz not null default now()
);

alter table public.facturas_compra enable row level security;
alter table public.facturas_compra_items enable row level security;
alter table public.proveedor_producto_insumo enable row level security;
alter table public.gmail_mensajes enable row level security;
drop policy if exists leer on public.facturas_compra;
create policy leer on public.facturas_compra for select to authenticated
  using (public.has_any_role('{admin,compras,finanzas}'::public.user_role[]));
drop policy if exists leer on public.facturas_compra_items;
create policy leer on public.facturas_compra_items for select to authenticated
  using (public.has_any_role('{admin,compras,finanzas}'::public.user_role[]));
drop policy if exists leer on public.proveedor_producto_insumo;
create policy leer on public.proveedor_producto_insumo for select to authenticated
  using (public.has_any_role('{admin,compras,finanzas}'::public.user_role[]));

-- Las cuentas por pagar también nacen de una factura de compra.
alter table public.cuentas_por_pagar drop constraint if exists cuentas_por_pagar_origen_check;
alter table public.cuentas_por_pagar add constraint cuentas_por_pagar_origen_check
  check (origen in ('recepcion', 'vehiculo_apoyo', 'gasto', 'factura_compra'));

insert into public.parametros (clave, valor, alcance, area, descripcion, unidad, valor_por_defecto)
select 'compras_pagadas_hasta', 'null'::jsonb, 'global', 'Finanzas',
       'Las facturas de compra importadas con fecha anterior a este día se registran como pagadas', 'fecha', 'null'::jsonb
where not exists (select 1 from public.parametros where clave = 'compras_pagadas_hasta' and alcance = 'global');

-- ── Unidades ───────────────────────────────────────────────────────────────────────────────
-- Cuántas unidades del insumo trae una unidad facturada; null si no se puede saber solo.
create or replace function public.fn_factor_ubl(p_ubl text, p_unidad_insumo text)
returns numeric
language sql
immutable
as $$
  select case
    when lower(p_unidad_insumo) = 'gr' then
      case upper(coalesce(p_ubl, '')) when 'KGM' then 1000 when 'GRM' then 1 when 'LBR' then 500 else null end
    when lower(p_unidad_insumo) = 'ml' then
      case upper(coalesce(p_ubl, '')) when 'LTR' then 1000 when 'MLT' then 1 else null end
    when lower(p_unidad_insumo) in ('und', 'unidad') then
      case when upper(coalesce(p_ubl, '')) in ('NIU', '94', 'EA', 'H87', 'UN', 'C62', 'U', 'UND') then 1 else null end
    else null end::numeric
$$;

create or replace function public.fn_clave_producto(p_codigo text, p_descripcion text)
returns text
language sql
immutable
as $$
  select case when nullif(trim(p_codigo), '') is not null then 'c:' || lower(trim(p_codigo))
              else 'd:' || coalesce(public.fn_normalizar_proveedor(p_descripcion), '') end
$$;

-- Precio del insumo = la compra asociada más reciente (núcleo sin chequeo de rol).
create or replace function public._fn_actualizar_costo_insumo(p_ingrediente uuid)
returns void
language sql
security definer
set search_path = public, pg_temp
as $$
  update public.ingredientes_catalogo ic set costo_por_unidad = u.costo
  from (
    select i.costo_unitario_base costo
    from public.facturas_compra_items i join public.facturas_compra f on f.id = i.factura_id
    where i.ingrediente_id = p_ingrediente and i.costo_unitario_base > 0 and f.estado = 'registrada' and f.tipo = 'factura'
    order by f.fecha desc nulls last, f.created_at desc, i.linea
    limit 1
  ) u
  where ic.id = p_ingrediente;
$$;
revoke execute on function public._fn_actualizar_costo_insumo(uuid) from public, anon, authenticated;

-- ── Ingreso desde el correo (service role) ────────────────────────────────────────────────
create or replace function public.fn_ingresar_factura_compra(
  p_message_id text, p_datos jsonb, p_remitente text, p_asunto text, p_recibido_at timestamptz,
  p_xml_path text, p_pdf_path text
)
returns text
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  d jsonb := coalesce(p_datos, '{}'::jsonb);
  v_tipo text := d->>'tipo';
  v_nit text := public.fn_nit(d->>'emisor_nit');
  v_prov uuid;
  v_dias int;
  v_fact uuid;
  v_fecha date := nullif(d->>'fecha', '')::date;
  v_venc date := nullif(d->>'vencimiento', '')::date;
  v_corte date := nullif(public.get_parametro('compras_pagadas_hasta') #>> '{}', '')::date;
  v_cxp uuid;
  l jsonb;
  m record;
  v_ing uuid;
  v_unidad text;
begin
  if exists (select 1 from public.gmail_mensajes where message_id = p_message_id) then return 'ya_procesado'; end if;

  if v_tipo not in ('factura', 'nota_credito') or v_nit is null then
    insert into public.gmail_mensajes (message_id, recibido_at, remitente, asunto, estado, motivo)
    values (p_message_id, p_recibido_at, p_remitente, p_asunto, 'sin_factura', 'El adjunto no es una factura electrónica');
    return 'sin_factura';
  end if;

  -- Facturas que emite Selecta (venta), no son compras.
  if exists (select 1 from public.empresas_emisoras e where public.fn_nit(e.nit) = v_nit) then
    insert into public.gmail_mensajes (message_id, recibido_at, remitente, asunto, estado, motivo)
    values (p_message_id, p_recibido_at, p_remitente, p_asunto, 'venta', 'Factura emitida por Selecta');
    return 'venta';
  end if;

  select id into v_fact from public.facturas_compra
  where (cufe is not null and cufe = d->>'cufe')
     or (emisor_nit = v_nit and tipo = v_tipo and numero = d->>'numero')
  limit 1;
  if v_fact is not null then
    insert into public.gmail_mensajes (message_id, recibido_at, remitente, asunto, estado, motivo, factura_compra_id)
    values (p_message_id, p_recibido_at, p_remitente, p_asunto, 'duplicada', 'La factura ya estaba registrada', v_fact);
    return 'duplicada';
  end if;

  -- Proveedor: por NIT; si no, por nombre (y se le completa el NIT); si no, se crea.
  select id, dias_credito into v_prov, v_dias from public.proveedores where public.fn_nit(nit) = v_nit order by activo desc limit 1;
  if v_prov is null then
    select id, dias_credito into v_prov, v_dias from public.proveedores
    where nombre_norm = public.fn_normalizar_proveedor(d->>'emisor_nombre') and nit is null limit 1;
    if v_prov is not null then update public.proveedores set nit = v_nit, updated_at = now() where id = v_prov; end if;
  end if;
  if v_prov is null then
    insert into public.proveedores (nombre, nit, activo, notas)
    values (coalesce(nullif(trim(d->>'emisor_nombre'), ''), 'NIT ' || v_nit), v_nit, true, 'Creado desde una factura electrónica')
    returning id, dias_credito into v_prov, v_dias;
  end if;

  insert into public.facturas_compra (proveedor_id, tipo, numero, cufe, fecha, vencimiento, forma_pago, emisor_nit, emisor_nombre,
    receptor_nit, receptor_nombre, subtotal, impuestos, total, moneda, xml_path, pdf_path, origen, gmail_message_id, remitente,
    asunto, recibido_at)
  values (v_prov, v_tipo, d->>'numero', nullif(d->>'cufe', ''), v_fecha, v_venc, nullif(d->>'forma_pago', ''), v_nit,
    d->>'emisor_nombre', public.fn_nit(d->>'cliente_nit'), d->>'cliente_nombre', (d->>'base')::numeric,
    (d->>'impuestos')::numeric, (d->>'total')::numeric, d->>'moneda', p_xml_path, p_pdf_path, 'gmail', p_message_id,
    p_remitente, p_asunto, p_recibido_at)
  returning id into v_fact;

  for l in select * from jsonb_array_elements(coalesce(d->'lineas', '[]'::jsonb)) loop
    select * into m from public.proveedor_producto_insumo
    where proveedor_id = v_prov and clave = public.fn_clave_producto(l->>'codigo', l->>'descripcion');
    v_ing := case when m.ignorar then null else m.ingrediente_id end;
    select unidad into v_unidad from public.ingredientes_catalogo where id = v_ing;
    insert into public.facturas_compra_items (factura_id, linea, codigo, descripcion, cantidad, unidad, precio_unitario, subtotal,
      iva_pct, impuestos, ingrediente_id, factor, asociado)
    values (v_fact, (l->>'linea')::int, l->>'codigo', l->>'descripcion', (l->>'cantidad')::numeric, l->>'unidad',
      (l->>'precio_unitario')::numeric, (l->>'subtotal')::numeric, (l->>'iva_pct')::numeric, (l->>'impuestos')::numeric,
      v_ing, case when v_ing is not null then coalesce(m.factor, public.fn_factor_ubl(l->>'unidad', v_unidad)) end,
      case when m.ignorar then 'ignorado' when v_ing is not null then 'aprendido' end)
    on conflict (factura_id, linea) do nothing;
    if v_ing is not null then perform public._fn_actualizar_costo_insumo(v_ing); end if;
  end loop;

  -- Cuenta por pagar (las notas crédito se ven en la factura, no crean deuda).
  if v_tipo = 'factura' and (d->>'total')::numeric > 0 then
    insert into public.cuentas_por_pagar (proveedor_id, origen, numero_factura, fecha_factura, monto, vencimiento, estado,
      pagado_at, factura_path, categoria, notas)
    values (v_prov, 'factura_compra', d->>'numero', coalesce(v_fecha, current_date), (d->>'total')::numeric,
      coalesce(v_venc, coalesce(v_fecha, current_date) + coalesce(v_dias, 0)),
      case when v_corte is not null and v_fecha < v_corte then 'pagada' else 'pendiente' end,
      case when v_corte is not null and v_fecha < v_corte then v_fecha end,
      coalesce(p_pdf_path, p_xml_path), 'insumos',
      case when v_corte is not null and v_fecha < v_corte then 'Factura del histórico: se asume pagada' end)
    returning id into v_cxp;
    update public.facturas_compra set cuenta_por_pagar_id = v_cxp where id = v_fact;
  end if;

  insert into public.gmail_mensajes (message_id, recibido_at, remitente, asunto, estado, factura_compra_id)
  values (p_message_id, p_recibido_at, p_remitente, p_asunto, 'factura', v_fact);
  return 'factura';
end;
$$;
revoke execute on function public.fn_ingresar_factura_compra(text, jsonb, text, text, timestamptz, text, text) from public, anon, authenticated;

create or replace function public.fn_gmail_marcar_error(p_message_id text, p_recibido_at timestamptz, p_remitente text, p_asunto text, p_motivo text)
returns void
language sql
security definer
set search_path = public, pg_temp
as $$
  insert into public.gmail_mensajes (message_id, recibido_at, remitente, asunto, estado, motivo)
  values (p_message_id, p_recibido_at, p_remitente, p_asunto, 'error', left(p_motivo, 500))
  on conflict (message_id) do nothing;
$$;
revoke execute on function public.fn_gmail_marcar_error(text, timestamptz, text, text, text) from public, anon, authenticated;

-- ── Asociar productos a insumos (la persona, una sola vez por producto) ───────────────────
create or replace function public.fn_asociar_item_compra(p_item uuid, p_ingrediente uuid, p_factor numeric, p_ignorar boolean default false)
returns int
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  it record;
  v_clave text;
  v_n int;
begin
  if not public.has_any_role('{admin,compras,finanzas}'::public.user_role[]) then
    raise exception 'Sin permiso para asociar compras' using errcode = '42501';
  end if;
  select i.*, f.proveedor_id into it from public.facturas_compra_items i join public.facturas_compra f on f.id = i.factura_id where i.id = p_item;
  if it.id is null then raise exception 'No existe ese producto de factura'; end if;
  if not p_ignorar and (p_ingrediente is null or coalesce(p_factor, 0) <= 0) then
    raise exception 'Elige el insumo y cuántas unidades del insumo trae cada unidad facturada' using errcode = '22023';
  end if;
  v_clave := public.fn_clave_producto(it.codigo, it.descripcion);

  if it.proveedor_id is not null then
    insert into public.proveedor_producto_insumo (proveedor_id, clave, ingrediente_id, factor, ignorar, actualizado_por, updated_at)
    values (it.proveedor_id, v_clave, case when p_ignorar then null else p_ingrediente end,
            case when p_ignorar then null else p_factor end, p_ignorar, auth.uid(), now())
    on conflict (proveedor_id, clave) do update set ingrediente_id = excluded.ingrediente_id, factor = excluded.factor,
      ignorar = excluded.ignorar, actualizado_por = excluded.actualizado_por, updated_at = now();
  end if;

  -- Este producto y todos los iguales del mismo proveedor que estén sin asociar.
  update public.facturas_compra_items i set
    ingrediente_id = case when p_ignorar then null else p_ingrediente end,
    factor = case when p_ignorar then null else p_factor end,
    asociado = case when p_ignorar then 'ignorado' when i.id = p_item then 'manual' else 'aprendido' end
  from public.facturas_compra f
  where f.id = i.factura_id
    and (i.id = p_item or (f.proveedor_id = it.proveedor_id and public.fn_clave_producto(i.codigo, i.descripcion) = v_clave
                           and (i.asociado is null or i.asociado = 'aprendido')));
  get diagnostics v_n = row_count;

  if not p_ignorar then perform public._fn_actualizar_costo_insumo(p_ingrediente); end if;
  if it.ingrediente_id is not null and it.ingrediente_id is distinct from p_ingrediente then
    perform public._fn_actualizar_costo_insumo(it.ingrediente_id);
  end if;
  return v_n;
end;
$$;
revoke execute on function public.fn_asociar_item_compra(uuid, uuid, numeric, boolean) from public, anon;
grant execute on function public.fn_asociar_item_compra(uuid, uuid, numeric, boolean) to authenticated;

-- ── Lectura ────────────────────────────────────────────────────────────────────────────────
create or replace view public.v_precios_insumo with (security_invoker = true) as
select i.ingrediente_id, f.fecha, f.proveedor_id, p.nombre proveedor, f.numero, i.descripcion, i.cantidad, i.unidad,
       i.precio_unitario, i.factor, i.costo_unitario_base, i.id item_id, f.id factura_id
from public.facturas_compra_items i
join public.facturas_compra f on f.id = i.factura_id
left join public.proveedores p on p.id = f.proveedor_id
where i.ingrediente_id is not null and i.costo_unitario_base > 0 and f.estado = 'registrada' and f.tipo = 'factura';

create or replace function public.fn_facturas_compra(p_desde date default null, p_hasta date default null, p_solo_pendientes boolean default false)
returns table (id uuid, fecha date, numero text, tipo text, proveedor_id uuid, proveedor text, nit text, subtotal numeric,
               impuestos numeric, total numeric, vencimiento date, forma_pago text, items int, por_asociar int,
               cxp_estado text, xml_path text, pdf_path text, evento_id uuid)
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select f.id, f.fecha, f.numero, f.tipo, f.proveedor_id, coalesce(p.nombre, f.emisor_nombre), f.emisor_nit, f.subtotal,
         f.impuestos, f.total, f.vencimiento, f.forma_pago,
         (select count(*)::int from public.facturas_compra_items i where i.factura_id = f.id),
         (select count(*)::int from public.facturas_compra_items i where i.factura_id = f.id and i.asociado is null),
         c.estado, f.xml_path, f.pdf_path, f.evento_id
  from public.facturas_compra f
  left join public.proveedores p on p.id = f.proveedor_id
  left join public.cuentas_por_pagar c on c.id = f.cuenta_por_pagar_id
  where public.has_any_role('{admin,compras,finanzas}'::public.user_role[])
    and f.estado = 'registrada'
    and (p_desde is null or f.fecha >= p_desde) and (p_hasta is null or f.fecha <= p_hasta)
    and (not p_solo_pendientes or exists (select 1 from public.facturas_compra_items i where i.factura_id = f.id and i.asociado is null))
  order by f.fecha desc nulls last, f.created_at desc;
$$;
revoke execute on function public.fn_facturas_compra(date, date, boolean) from public, anon;
grant execute on function public.fn_facturas_compra(date, date, boolean) to authenticated;

-- Productos de una factura, con hasta 3 insumos sugeridos por parecido del nombre.
create or replace function public.fn_factura_compra_items(p_factura uuid)
returns table (id uuid, linea int, codigo text, descripcion text, cantidad numeric, unidad text, precio_unitario numeric,
               subtotal numeric, iva_pct numeric, ingrediente_id uuid, ingrediente text, ingrediente_unidad text, factor numeric,
               costo_unitario_base numeric, costo_anterior numeric, asociado text, sugerencias jsonb)
language sql
stable
security definer
set search_path = public, extensions, pg_temp
as $$
  select i.id, i.linea, i.codigo, i.descripcion, i.cantidad, i.unidad, i.precio_unitario, i.subtotal, i.iva_pct,
         i.ingrediente_id, ic.nombre, ic.unidad, i.factor, i.costo_unitario_base,
         (select v.costo_unitario_base from public.v_precios_insumo v
          where v.ingrediente_id = i.ingrediente_id and v.item_id <> i.id and v.fecha <= f.fecha
          order by v.fecha desc limit 1),
         i.asociado,
         case when i.asociado is null then (
           select coalesce(jsonb_agg(jsonb_build_object('id', s.id, 'nombre', s.nombre, 'unidad', s.unidad,
                    'factor', public.fn_factor_ubl(i.unidad, s.unidad)) order by s.sim desc), '[]'::jsonb)
           from (select c.id, c.nombre, c.unidad, similarity(lower(c.nombre), lower(coalesce(i.descripcion, ''))) sim
                 from public.ingredientes_catalogo c
                 order by sim desc limit 3) s where s.sim > 0.15)
         end
  from public.facturas_compra_items i
  join public.facturas_compra f on f.id = i.factura_id
  left join public.ingredientes_catalogo ic on ic.id = i.ingrediente_id
  where i.factura_id = p_factura and public.has_any_role('{admin,compras,finanzas}'::public.user_role[])
  order by i.linea;
$$;
revoke execute on function public.fn_factura_compra_items(uuid) from public, anon;
grant execute on function public.fn_factura_compra_items(uuid) to authenticated;

create or replace function public.fn_gmail_estado()
returns table (conectado boolean, correo text, conectado_at timestamptz, ultimo_sync_at timestamptz, ultimo_ok_at timestamptz,
               ultimo_error text, historial_completo boolean, facturas int, por_asociar int, pagadas_hasta date)
language sql
stable
security definer
set search_path = public, vault, pg_temp
as $$
  select exists (select 1 from vault.secrets where name = 'gmail_refresh_token') and g.correo is not null,
         g.correo, g.conectado_at, g.ultimo_sync_at, g.ultimo_ok_at, g.ultimo_error, coalesce(g.historial_completo, false),
         (select count(*)::int from public.facturas_compra where estado = 'registrada'),
         (select count(*)::int from public.facturas_compra_items i join public.facturas_compra f on f.id = i.factura_id
           where f.estado = 'registrada' and i.asociado is null),
         nullif(public.get_parametro('compras_pagadas_hasta') #>> '{}', '')::date
  from (select 1) x left join public.gmail_conexion g on g.id = 1
  where public.has_any_role('{admin,compras,finanzas}'::public.user_role[]);
$$;
revoke execute on function public.fn_gmail_estado() from public, anon;
grant execute on function public.fn_gmail_estado() to authenticated;

-- "Sincronizar ahora" (personas) y el cron.
create or replace function public.fn_disparar_sync_gmail()
returns void
language plpgsql
security definer
set search_path = public, extensions, vault, pg_temp
as $$
declare v_key text;
begin
  if auth.uid() is not null and not public.has_any_role('{admin,compras,finanzas}'::public.user_role[]) then
    raise exception 'Sin permiso' using errcode = '42501';
  end if;
  if not exists (select 1 from vault.secrets where name = 'gmail_refresh_token') then return; end if;
  select decrypted_secret into v_key from vault.decrypted_secrets where name = 'service_role_key';
  if v_key is null or v_key = 'PENDIENTE' then return; end if;
  perform net.http_post(
    url := 'https://xvvbxyjcieckbbdcuoge.supabase.co/functions/v1/sincronizar-gmail-compras',
    headers := jsonb_build_object('Content-Type', 'application/json', 'Authorization', 'Bearer ' || v_key),
    body := '{}'::jsonb,
    timeout_milliseconds := 150000
  );
end;
$$;
revoke execute on function public.fn_disparar_sync_gmail() from public, anon;
grant execute on function public.fn_disparar_sync_gmail() to authenticated;

do $$ begin perform cron.unschedule('sync-gmail-compras'); exception when others then null; end $$;
select cron.schedule('sync-gmail-compras', '2-59/10 * * * *', 'select public.fn_disparar_sync_gmail();');

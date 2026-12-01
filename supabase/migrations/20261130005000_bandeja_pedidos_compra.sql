-- F2.2.4 · Bandeja de compras (Anlly) y F2.2.5 · pedido por proveedor.
-- La bandeja junta lo que piden las solicitudes de todos los eventos (aún sin pedido),
-- aplica la merma del insumo (compra = necesidad ÷ (1 − merma)), redondea al empaque del
-- proveedor (presentación) y agrupa por proveedor. Generar crea un pedido en borrador por
-- proveedor; el pedido se envía (texto para WhatsApp o correo) o se cancela. La recepción
-- con precio real es F2.2.6.

alter table public.ingredientes_catalogo add column if not exists merma_pct numeric not null default 0
  check (merma_pct >= 0 and merma_pct < 90);

create sequence if not exists public.pedido_compra_seq;

create table if not exists public.pedidos_compra (
  id uuid primary key default gen_random_uuid(),
  numero text not null unique default 'PC-' || lpad(nextval('public.pedido_compra_seq')::text, 5, '0'),
  proveedor_id uuid not null references public.proveedores(id) on delete restrict,
  estado text not null default 'borrador' check (estado in ('borrador', 'enviado', 'recibido_parcial', 'recibido', 'cancelado')),
  fecha_requerida date,
  enviado_at timestamptz,
  enviado_por uuid,
  notas text,
  creado_por uuid default auth.uid(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists pedidos_compra_estado_idx on public.pedidos_compra (estado, fecha_requerida);
alter table public.pedidos_compra enable row level security;
create policy leer on public.pedidos_compra for select
  using (public.has_any_role('{admin,compras,produccion,finanzas}'::public.user_role[]));

create table if not exists public.pedido_compra_items (
  id uuid primary key default gen_random_uuid(),
  pedido_id uuid not null references public.pedidos_compra(id) on delete cascade,
  ingrediente_id uuid not null references public.ingredientes_catalogo(id) on delete restrict,
  cantidad_necesaria numeric not null,           -- en la unidad del insumo, con merma
  presentacion_cantidad numeric,                 -- tamaño del empaque (en su unidad)
  presentacion_unidad text,
  factor numeric not null default 1,             -- unidad del empaque → unidad del insumo
  paquetes numeric,                              -- cuántos empaques (null: se compra a granel)
  cantidad_pedida numeric not null,              -- en la unidad del insumo
  precio_presentacion numeric,
  costo_estimado numeric not null default 0,
  cantidad_recibida numeric,                     -- F2.2.6
  precio_real numeric,                           -- F2.2.6
  unique (pedido_id, ingrediente_id)
);
alter table public.pedido_compra_items enable row level security;
create policy leer on public.pedido_compra_items for select
  using (public.has_any_role('{admin,compras,produccion,finanzas}'::public.user_role[]));

-- Qué renglón de solicitud quedó cubierto por qué pedido (sin FK: evita embeds ambiguos).
alter table public.solicitud_compra_items add column if not exists pedido_id uuid;
create index if not exists solicitud_compra_items_pedido_idx on public.solicitud_compra_items (pedido_id);

create or replace function public.fn_factor_unidad(p_desde text, p_hacia text)
returns numeric
language sql
immutable
set search_path = public, pg_temp
as $$
  select case
    when lower(coalesce(p_desde, '')) = lower(coalesce(p_hacia, '')) then 1
    when lower(p_desde) in ('kg', 'kilo', 'kilos') and lower(p_hacia) in ('gr', 'g', 'grs') then 1000
    when lower(p_desde) in ('lt', 'l', 'litro', 'litros') and lower(p_hacia) in ('ml') then 1000
    when lower(p_desde) in ('gr', 'g', 'grs') and lower(p_hacia) in ('kg') then 0.001
    when lower(p_desde) in ('ml') and lower(p_hacia) in ('lt', 'l') then 0.001
    else 1 end;
$$;

-- ── Bandeja ────────────────────────────────────────────────────────────────
create or replace function public.fn_bandeja_compras()
returns table (
  proveedor_id uuid, proveedor text, canal_pedido text, dias_entrega int,
  ingrediente_id uuid, insumo text, unidad text, necesidad numeric, merma_pct numeric, cantidad numeric,
  presentacion_cantidad numeric, presentacion_unidad text, factor numeric, paquetes numeric, cantidad_pedida numeric,
  precio_presentacion numeric, costo_estimado numeric, fecha_requerida date, eventos jsonb
)
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  with pend as (
    select it.ingrediente_id, it.proveedor_id, sum(it.cantidad) as necesidad, min(s.fecha_requerida) as fecha_requerida,
           jsonb_agg(distinct jsonb_build_object('evento_id', e.id, 'evento', e.nombre_evento, 'fecha', e.fecha_evento)) as eventos
    from public.solicitud_compra_items it
    join public.solicitudes_compra s on s.id = it.solicitud_id
    join public.eventos e on e.id = s.evento_id
    where it.pedido_id is null and s.estado in ('pendiente', 'en_compra')
    group by it.ingrediente_id, it.proveedor_id
  ), base as (
    select p.*, i.nombre, i.unidad, i.merma_pct, i.costo_por_unidad,
           round(p.necesidad / (1 - i.merma_pct / 100), 3) as cantidad,
           (select ip from public.ingrediente_proveedores ip
            where ip.ingrediente_id = p.ingrediente_id and ip.proveedor_id is not distinct from p.proveedor_id and ip.presentacion_cantidad > 0
            order by ip.es_principal desc, ip.created_at desc limit 1) as pres
    from pend p join public.ingredientes_catalogo i on i.id = p.ingrediente_id
  ), calc as (
    select b.*, (b.pres).presentacion_cantidad as pc, (b.pres).presentacion_unidad as pu, (b.pres).precio_presentacion as pp,
           public.fn_factor_unidad((b.pres).presentacion_unidad, b.unidad) as f
    from base b
  )
  select c.proveedor_id, pr.nombre, pr.canal_pedido, pr.dias_entrega,
         c.ingrediente_id, c.nombre, c.unidad, c.necesidad, c.merma_pct, c.cantidad,
         c.pc, c.pu, c.f,
         case when c.pc is not null then ceil(c.cantidad / (c.pc * c.f)) end,
         case when c.pc is not null then ceil(c.cantidad / (c.pc * c.f)) * c.pc * c.f else c.cantidad end,
         c.pp,
         round(case when c.pc is not null then ceil(c.cantidad / (c.pc * c.f)) * coalesce(c.pp, 0) else c.cantidad * coalesce(c.costo_por_unidad, 0) end),
         c.fecha_requerida, c.eventos
  from calc c left join public.proveedores pr on pr.id = c.proveedor_id
  where public.has_any_role('{admin,compras,produccion,finanzas}'::public.user_role[])
  order by pr.nombre nulls first, c.nombre;
$$;
revoke execute on function public.fn_bandeja_compras() from public, anon;
grant execute on function public.fn_bandeja_compras() to authenticated;

-- Asignar proveedor a un insumo de la bandeja (opcional: dejarlo como principal).
create or replace function public.fn_asignar_proveedor_bandeja(p_ingrediente_id uuid, p_proveedor_id uuid, p_principal boolean)
returns int
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare v_n int;
begin
  if not public.has_any_role('{admin,compras}'::public.user_role[]) then
    raise exception 'Solo compras asigna proveedores.' using errcode = '42501';
  end if;
  update public.solicitud_compra_items it set proveedor_id = p_proveedor_id
  from public.solicitudes_compra s
  where s.id = it.solicitud_id and it.ingrediente_id = p_ingrediente_id and it.pedido_id is null and s.estado in ('pendiente', 'en_compra');
  get diagnostics v_n = row_count;
  if p_principal and exists (select 1 from public.ingrediente_proveedores where ingrediente_id = p_ingrediente_id and proveedor_id = p_proveedor_id) then
    update public.ingrediente_proveedores set es_principal = (proveedor_id = p_proveedor_id) where ingrediente_id = p_ingrediente_id;
  end if;
  return v_n;
end;
$$;
revoke execute on function public.fn_asignar_proveedor_bandeja(uuid, uuid, boolean) from public, anon;
grant execute on function public.fn_asignar_proveedor_bandeja(uuid, uuid, boolean) to authenticated;

create or replace function public.fn_set_merma_insumo(p_ingrediente_id uuid, p_merma numeric)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if not public.has_any_role('{admin,compras,produccion}'::public.user_role[]) then
    raise exception 'Solo compras o producción cambian la merma.' using errcode = '42501';
  end if;
  update public.ingredientes_catalogo set merma_pct = coalesce(p_merma, 0) where id = p_ingrediente_id;
end;
$$;
revoke execute on function public.fn_set_merma_insumo(uuid, numeric) from public, anon;
grant execute on function public.fn_set_merma_insumo(uuid, numeric) to authenticated;

-- Generar pedidos (uno por proveedor) con lo de la bandeja. p_proveedores null = todos.
create or replace function public.fn_generar_pedidos_compra(p_proveedores uuid[])
returns int
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare r record; v_pedido uuid; v_n int := 0;
begin
  if not public.has_any_role('{admin,compras}'::public.user_role[]) then
    raise exception 'Solo compras genera pedidos.' using errcode = '42501';
  end if;
  drop table if exists _bandeja;
  create temp table _bandeja on commit drop as
  select * from public.fn_bandeja_compras() b where b.proveedor_id is not null and (p_proveedores is null or b.proveedor_id = any(p_proveedores));

  for r in select proveedor_id, min(fecha_requerida) fecha from _bandeja group by proveedor_id loop
    insert into public.pedidos_compra (proveedor_id, fecha_requerida) values (r.proveedor_id, r.fecha) returning id into v_pedido;
    insert into public.pedido_compra_items (pedido_id, ingrediente_id, cantidad_necesaria, presentacion_cantidad, presentacion_unidad, factor,
                                            paquetes, cantidad_pedida, precio_presentacion, costo_estimado)
    select v_pedido, ingrediente_id, cantidad, presentacion_cantidad, presentacion_unidad, factor, paquetes, cantidad_pedida, precio_presentacion, costo_estimado
    from _bandeja where proveedor_id = r.proveedor_id;
    update public.solicitud_compra_items it set pedido_id = v_pedido
    from public.solicitudes_compra s
    where s.id = it.solicitud_id and it.pedido_id is null and it.proveedor_id = r.proveedor_id and s.estado in ('pendiente', 'en_compra')
      and it.ingrediente_id in (select ingrediente_id from _bandeja where proveedor_id = r.proveedor_id);
    v_n := v_n + 1;
  end loop;

  update public.solicitudes_compra s set estado = 'en_compra', updated_at = now()
  where s.estado = 'pendiente' and exists (select 1 from public.solicitud_compra_items it where it.solicitud_id = s.id and it.pedido_id is not null);
  return v_n;
end;
$$;
revoke execute on function public.fn_generar_pedidos_compra(uuid[]) from public, anon;
grant execute on function public.fn_generar_pedidos_compra(uuid[]) to authenticated;

-- ── Pedido ─────────────────────────────────────────────────────────────────
create or replace function public.fn_ajustar_item_pedido(p_item_id uuid, p_paquetes numeric, p_cantidad numeric)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare it record;
begin
  if not public.has_any_role('{admin,compras}'::public.user_role[]) then
    raise exception 'Solo compras ajusta pedidos.' using errcode = '42501';
  end if;
  select i.* into it from public.pedido_compra_items i join public.pedidos_compra p on p.id = i.pedido_id where i.id = p_item_id and p.estado = 'borrador';
  if not found then raise exception 'Solo se ajusta un pedido en borrador.'; end if;
  if it.presentacion_cantidad is not null then
    if coalesce(p_paquetes, 0) <= 0 then raise exception 'Los paquetes tienen que ser más que cero (o quita el insumo).'; end if;
    update public.pedido_compra_items set paquetes = p_paquetes, cantidad_pedida = p_paquetes * presentacion_cantidad * factor,
           costo_estimado = round(p_paquetes * coalesce(precio_presentacion, 0)) where id = p_item_id;
  else
    if coalesce(p_cantidad, 0) <= 0 then raise exception 'La cantidad tiene que ser mayor que cero.'; end if;
    update public.pedido_compra_items set cantidad_pedida = p_cantidad,
           costo_estimado = round(p_cantidad * coalesce((select costo_por_unidad from public.ingredientes_catalogo where id = it.ingrediente_id), 0))
    where id = p_item_id;
  end if;
end;
$$;
revoke execute on function public.fn_ajustar_item_pedido(uuid, numeric, numeric) from public, anon;
grant execute on function public.fn_ajustar_item_pedido(uuid, numeric, numeric) to authenticated;

-- Quitar un insumo del pedido: vuelve a la bandeja.
create or replace function public.fn_quitar_item_pedido(p_item_id uuid)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare it record;
begin
  if not public.has_any_role('{admin,compras}'::public.user_role[]) then
    raise exception 'Solo compras ajusta pedidos.' using errcode = '42501';
  end if;
  select i.* into it from public.pedido_compra_items i join public.pedidos_compra p on p.id = i.pedido_id where i.id = p_item_id and p.estado = 'borrador';
  if not found then raise exception 'Solo se ajusta un pedido en borrador.'; end if;
  update public.solicitud_compra_items set pedido_id = null where pedido_id = it.pedido_id and ingrediente_id = it.ingrediente_id;
  delete from public.pedido_compra_items where id = p_item_id;
end;
$$;
revoke execute on function public.fn_quitar_item_pedido(uuid) from public, anon;
grant execute on function public.fn_quitar_item_pedido(uuid) to authenticated;

create or replace function public.fn_estado_pedido_compra(p_id uuid, p_estado text)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare p record;
begin
  if not public.has_any_role('{admin,compras}'::public.user_role[]) then
    raise exception 'Solo compras cambia el estado del pedido.' using errcode = '42501';
  end if;
  select * into p from public.pedidos_compra where id = p_id for update;
  if not found then raise exception 'Pedido no encontrado.'; end if;
  if not ((p.estado = 'borrador' and p_estado in ('enviado', 'cancelado')) or (p.estado = 'enviado' and p_estado in ('cancelado', 'borrador'))) then
    raise exception 'No se puede pasar de % a %.', p.estado, p_estado;
  end if;
  if p_estado = 'enviado' and not exists (select 1 from public.pedido_compra_items where pedido_id = p_id) then
    raise exception 'El pedido no tiene insumos.';
  end if;
  update public.pedidos_compra set estado = p_estado, updated_at = now(),
         enviado_at = case when p_estado = 'enviado' then now() else enviado_at end,
         enviado_por = case when p_estado = 'enviado' then auth.uid() else enviado_por end
  where id = p_id;
  if p_estado = 'cancelado' then
    -- lo pedido vuelve a la bandeja
    update public.solicitud_compra_items set pedido_id = null where pedido_id = p_id;
  end if;
end;
$$;
revoke execute on function public.fn_estado_pedido_compra(uuid, text) from public, anon;
grant execute on function public.fn_estado_pedido_compra(uuid, text) to authenticated;

create or replace function public.fn_listar_pedidos_compra(p_incluir_cerrados boolean)
returns table (id uuid, numero text, estado text, fecha_requerida date, enviado_at timestamptz, created_at timestamptz, notas text,
               proveedor_id uuid, proveedor text, contacto text, telefono text, correo text, canal_pedido text, dias_entrega int,
               items jsonb, total numeric)
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select p.id, p.numero, p.estado, p.fecha_requerida, p.enviado_at, p.created_at, p.notas,
         pr.id, pr.nombre, pr.contacto, pr.telefono, pr.correo, pr.canal_pedido, pr.dias_entrega,
         coalesce((select jsonb_agg(jsonb_build_object('id', it.id, 'ingrediente_id', it.ingrediente_id, 'insumo', i.nombre, 'unidad', i.unidad,
                       'cantidad_necesaria', it.cantidad_necesaria, 'presentacion_cantidad', it.presentacion_cantidad, 'presentacion_unidad', it.presentacion_unidad,
                       'paquetes', it.paquetes, 'cantidad_pedida', it.cantidad_pedida, 'precio_presentacion', it.precio_presentacion,
                       'costo_estimado', it.costo_estimado) order by i.nombre)
                   from public.pedido_compra_items it join public.ingredientes_catalogo i on i.id = it.ingrediente_id where it.pedido_id = p.id), '[]'::jsonb),
         (select coalesce(sum(costo_estimado), 0) from public.pedido_compra_items where pedido_id = p.id)
  from public.pedidos_compra p join public.proveedores pr on pr.id = p.proveedor_id
  where public.has_any_role('{admin,compras,produccion,finanzas}'::public.user_role[])
    and (p_incluir_cerrados or p.estado in ('borrador', 'enviado', 'recibido_parcial'))
  order by case p.estado when 'borrador' then 0 when 'enviado' then 1 when 'recibido_parcial' then 2 else 3 end, p.fecha_requerida nulls last, p.created_at desc;
$$;
revoke execute on function public.fn_listar_pedidos_compra(boolean) from public, anon;
grant execute on function public.fn_listar_pedidos_compra(boolean) to authenticated;

-- Si una solicitud se recalcula, sus renglones se reemplazan: los que estaban en un pedido
-- en borrador quedan en el pedido; la solicitud recalculada no debe duplicarlos.
-- (fn_asegurar_solicitud_compra solo recalcula entera la solicitud "pendiente" sin complementos,
--  y generar pedidos la pasa a "en_compra": desde ahí los cambios van por complemento.)

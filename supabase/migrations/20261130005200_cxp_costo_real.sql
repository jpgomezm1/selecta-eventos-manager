-- F2.2.7 · Cuentas por pagar · F2.2.8 · costo real en la rentabilidad.

-- ── Cuentas por pagar ──────────────────────────────────────────────────────
create table if not exists public.cuentas_por_pagar (
  id uuid primary key default gen_random_uuid(),
  proveedor_id uuid not null references public.proveedores(id) on delete restrict,
  origen text not null check (origen in ('recepcion', 'vehiculo_apoyo', 'gasto')),
  recepcion_id uuid unique,       -- sin FK: evita puentes ambiguos con pedidos/proveedores
  evento_id uuid,                 -- opcional (gasto o vehículo de un evento)
  numero_factura text,
  fecha_factura date not null,
  monto numeric not null check (monto >= 0),
  vencimiento date not null,
  estado text not null default 'pendiente' check (estado in ('pendiente', 'pagada', 'anulada')),
  pagado_at date,
  metodo_pago text,
  soporte_path text,
  notas text,
  creada_por uuid default auth.uid(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists cuentas_por_pagar_estado_idx on public.cuentas_por_pagar (estado, vencimiento);
alter table public.cuentas_por_pagar enable row level security;
create policy leer on public.cuentas_por_pagar for select
  using (public.has_any_role('{admin,finanzas,compras}'::public.user_role[]));

-- Finanzas sube soportes de pago al bucket de facturas de compra.
drop policy if exists "facturas-compra subir" on storage.objects;
create policy "facturas-compra subir" on storage.objects for insert
  with check (bucket_id = 'facturas-compra' and public.has_any_role('{admin,compras,finanzas}'::public.user_role[]));

-- La recepción genera su cuenta por pagar (contado: nace pagada).
create or replace function public.fn_cxp_desde_recepcion(p_recepcion_id uuid)
returns uuid
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare r record; pr record; v_monto numeric; v_id uuid;
begin
  select rc.*, p.proveedor_id into r from public.recepciones_compra rc join public.pedidos_compra p on p.id = rc.pedido_id where rc.id = p_recepcion_id;
  if not found then return null; end if;
  select * into pr from public.proveedores where id = r.proveedor_id;
  v_monto := coalesce(r.total_factura, (select sum(costo_total) from public.recepcion_compra_items where recepcion_id = r.id), 0);
  insert into public.cuentas_por_pagar (proveedor_id, origen, recepcion_id, numero_factura, fecha_factura, monto, vencimiento,
                                        estado, pagado_at, metodo_pago, notas)
  values (r.proveedor_id, 'recepcion', r.id, r.numero_factura, r.fecha, v_monto,
          r.fecha + case when pr.condicion_pago = 'credito' then pr.dias_credito else 0 end,
          case when pr.condicion_pago = 'credito' then 'pendiente' else 'pagada' end,
          case when pr.condicion_pago = 'credito' then null else r.fecha end,
          case when pr.condicion_pago = 'credito' then null else 'contado' end,
          case when pr.condicion_pago = 'credito' then null else 'De contado (registrada con la recepción)' end)
  on conflict (recepcion_id) do nothing
  returning id into v_id;
  return v_id;
end;
$$;
revoke execute on function public.fn_cxp_desde_recepcion(uuid) from public, anon, authenticated;

do $$
declare d text;
begin
  d := pg_get_functiondef('public.fn_registrar_recepcion(uuid, date, text, numeric, text, jsonb, boolean, text)'::regprocedure);
  if position('fn_cxp_desde_recepcion' in d) = 0 then
    d := replace(d, E'  return v_rec;\nend;', E'  perform public.fn_cxp_desde_recepcion(v_rec);\n  return v_rec;\nend;');
    if position('fn_cxp_desde_recepcion' in d) = 0 then raise exception 'No se encontró el punto de inyección en fn_registrar_recepcion'; end if;
    execute d;
  end if;
end $$;

create or replace function public.fn_crear_cxp(
  p_proveedor_id uuid, p_origen text, p_numero_factura text, p_fecha date, p_monto numeric, p_vencimiento date,
  p_evento_id uuid, p_notas text
)
returns uuid
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare v_id uuid; pr record;
begin
  if not public.has_any_role('{admin,finanzas,compras}'::public.user_role[]) then
    raise exception 'Solo finanzas o compras registran cuentas por pagar.' using errcode = '42501';
  end if;
  if p_origen not in ('vehiculo_apoyo', 'gasto') then raise exception 'Las compras de insumos se registran recibiendo el pedido.'; end if;
  if coalesce(p_monto, 0) <= 0 then raise exception 'El monto tiene que ser mayor que cero.'; end if;
  select * into pr from public.proveedores where id = p_proveedor_id;
  if not found then raise exception 'Proveedor no encontrado.'; end if;
  insert into public.cuentas_por_pagar (proveedor_id, origen, evento_id, numero_factura, fecha_factura, monto, vencimiento, notas)
  values (p_proveedor_id, p_origen, p_evento_id, nullif(trim(p_numero_factura), ''), coalesce(p_fecha, current_date), p_monto,
          coalesce(p_vencimiento, coalesce(p_fecha, current_date) + case when pr.condicion_pago = 'credito' then pr.dias_credito else 0 end),
          nullif(trim(p_notas), ''))
  returning id into v_id;
  return v_id;
end;
$$;
revoke execute on function public.fn_crear_cxp(uuid, text, text, date, numeric, date, uuid, text) from public, anon;
grant execute on function public.fn_crear_cxp(uuid, text, text, date, numeric, date, uuid, text) to authenticated;

create or replace function public.fn_pagar_cxp(p_id uuid, p_fecha date, p_metodo text, p_soporte_path text)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if not public.has_any_role('{admin,finanzas}'::public.user_role[]) then
    raise exception 'Solo finanzas registra pagos a proveedores.' using errcode = '42501';
  end if;
  update public.cuentas_por_pagar set estado = 'pagada', pagado_at = coalesce(p_fecha, current_date), metodo_pago = p_metodo,
         soporte_path = coalesce(nullif(p_soporte_path, ''), soporte_path), updated_at = now()
  where id = p_id and estado = 'pendiente';
  if not found then raise exception 'Solo se paga una cuenta pendiente.'; end if;
end;
$$;
revoke execute on function public.fn_pagar_cxp(uuid, date, text, text) from public, anon;
grant execute on function public.fn_pagar_cxp(uuid, date, text, text) to authenticated;

create or replace function public.fn_anular_cxp(p_id uuid, p_motivo text)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if not public.has_any_role('{admin,finanzas}'::public.user_role[]) then
    raise exception 'Solo finanzas anula cuentas por pagar.' using errcode = '42501';
  end if;
  if coalesce(trim(p_motivo), '') = '' then raise exception 'Escribe el motivo.'; end if;
  update public.cuentas_por_pagar set estado = 'anulada', notas = concat_ws(' · ', notas, 'Anulada: ' || trim(p_motivo)), updated_at = now()
  where id = p_id and estado = 'pendiente';
  if not found then raise exception 'Solo se anula una cuenta pendiente.'; end if;
end;
$$;
revoke execute on function public.fn_anular_cxp(uuid, text) from public, anon;
grant execute on function public.fn_anular_cxp(uuid, text) to authenticated;

create or replace function public.fn_listar_cxp(p_incluir_cerradas boolean)
returns table (id uuid, proveedor_id uuid, proveedor text, nit text, origen text, numero_factura text, fecha_factura date, monto numeric,
               vencimiento date, dias_para_vencer int, estado text, pagado_at date, metodo_pago text, soporte_path text, notas text,
               pedido text, factura_path text, evento text)
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select c.id, pr.id, pr.nombre, pr.nit, c.origen, c.numero_factura, c.fecha_factura, c.monto, c.vencimiento,
         (c.vencimiento - (now() at time zone 'America/Bogota')::date), c.estado, c.pagado_at, c.metodo_pago, c.soporte_path, c.notas,
         (select p.numero from public.recepciones_compra rc join public.pedidos_compra p on p.id = rc.pedido_id where rc.id = c.recepcion_id),
         (select rc.factura_path from public.recepciones_compra rc where rc.id = c.recepcion_id),
         (select e.nombre_evento from public.eventos e where e.id = c.evento_id)
  from public.cuentas_por_pagar c join public.proveedores pr on pr.id = c.proveedor_id
  where public.has_any_role('{admin,finanzas,compras}'::public.user_role[])
    and (p_incluir_cerradas or c.estado = 'pendiente')
  order by c.estado = 'pendiente' desc, c.vencimiento, pr.nombre;
$$;
revoke execute on function public.fn_listar_cxp(boolean) from public, anon;
grant execute on function public.fn_listar_cxp(boolean) to authenticated;

-- ── Costo real de alimentos ────────────────────────────────────────────────
-- Por insumo del evento: lo comprado para el evento a su precio real; lo que salió del
-- inventario (o aún no se compra) al costo del catálogo. Teórico = todo al costo del catálogo.
create or replace function public.fn_costo_alimentos_evento(p_evento_id uuid)
returns table (costo_teorico numeric, costo_real numeric, insumos bigint, insumos_con_compra bigint, comprado numeric)
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  with nec as (select * from public.fn_necesidades_evento(p_evento_id)),
  comp as (
    select ingrediente_id, sum(cantidad) as cant, sum(costo) as costo
    from public.compra_costo_eventos where evento_id = p_evento_id group by ingrediente_id
  )
  select round(coalesce(sum(n.cantidad * n.costo_unitario), 0)),
         round(coalesce(sum(case when c.cant > 0
                                 then least(n.cantidad, c.cant) * (c.costo / c.cant) + greatest(n.cantidad - c.cant, 0) * n.costo_unitario
                                 else n.cantidad * n.costo_unitario end), 0)),
         count(*), count(c.ingrediente_id),
         coalesce((select sum(costo) from comp), 0)
  from nec n left join comp c on c.ingrediente_id = n.ingrediente_id
  where public.has_any_role('{admin,comercial,finanzas,compras,produccion,operaciones}'::public.user_role[]);
$$;
revoke execute on function public.fn_costo_alimentos_evento(uuid) from public, anon;
grant execute on function public.fn_costo_alimentos_evento(uuid) to authenticated;

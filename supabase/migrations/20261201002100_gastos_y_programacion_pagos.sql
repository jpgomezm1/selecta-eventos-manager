-- F3.3.1 · Gastos generales: gastos que no son de un evento (servicios, internet, arriendo, oficina) con
-- categoría, centro de costo, empresa emisora, factura (foto, PDF o XML) y vencimiento → cuenta por pagar.
-- F3.3.2 · Programación de pagos: cada cuenta pendiente tiene fecha programada (por defecto el vencimiento)
-- y empresa que paga; la agenda semanal y mensual se arma con esto.

alter table public.cuentas_por_pagar
  add column if not exists categoria text,
  add column if not exists centro_costo text,
  add column if not exists empresa_emisora_id uuid references public.empresas_emisoras(id) on delete set null,
  add column if not exists factura_path text,
  add column if not exists fecha_programada date;

create or replace function public.fn_registrar_gasto(
  p_proveedor_id uuid, p_categoria text, p_centro_costo text, p_empresa_id uuid, p_numero_factura text,
  p_fecha date, p_monto numeric, p_vencimiento date, p_factura_path text, p_notas text
)
returns uuid language plpgsql security definer set search_path = public, pg_temp as $$
declare v_id uuid; pr record;
begin
  if not public.has_any_role('{admin,finanzas,compras}'::public.user_role[]) then
    raise exception 'Solo finanzas o compras registran gastos.' using errcode = '42501';
  end if;
  if nullif(trim(p_categoria), '') is null then raise exception 'Elige la categoría del gasto.' using errcode = '22023'; end if;
  if coalesce(p_monto, 0) <= 0 then raise exception 'El monto tiene que ser mayor que cero.' using errcode = '22023'; end if;
  select * into pr from public.proveedores where id = p_proveedor_id;
  if not found then raise exception 'Proveedor no encontrado.' using errcode = '22023'; end if;
  insert into public.cuentas_por_pagar (proveedor_id, origen, numero_factura, fecha_factura, monto, vencimiento, notas, creada_por,
                                        categoria, centro_costo, empresa_emisora_id, factura_path)
  values (p_proveedor_id, 'gasto', nullif(trim(p_numero_factura), ''), coalesce(p_fecha, current_date), p_monto,
          coalesce(p_vencimiento, coalesce(p_fecha, current_date) + case when pr.condicion_pago = 'credito' then pr.dias_credito else 0 end),
          nullif(trim(p_notas), ''), auth.uid(),
          trim(p_categoria), nullif(trim(p_centro_costo), ''), p_empresa_id, nullif(p_factura_path, ''))
  returning id into v_id;
  return v_id;
end; $$;
revoke execute on function public.fn_registrar_gasto(uuid, text, text, uuid, text, date, numeric, date, text, text) from public, anon;
grant execute on function public.fn_registrar_gasto(uuid, text, text, uuid, text, date, numeric, date, text, text) to authenticated;

-- Programa (o reprograma) el pago de una cuenta pendiente y la empresa que la paga.
create or replace function public.fn_programar_pago(p_id uuid, p_fecha date, p_empresa_id uuid)
returns void language plpgsql security definer set search_path = public, pg_temp as $$
declare c record;
begin
  if not public.has_any_role('{admin,finanzas}'::public.user_role[]) then
    raise exception 'Solo finanzas programa pagos.' using errcode = '42501';
  end if;
  select * into c from public.cuentas_por_pagar where id = p_id for update;
  if not found then raise exception 'La cuenta no existe.' using errcode = '22023'; end if;
  if c.estado <> 'pendiente' then raise exception 'La cuenta ya está %.', c.estado using errcode = '22023'; end if;
  update public.cuentas_por_pagar
     set fecha_programada = p_fecha, empresa_emisora_id = p_empresa_id, updated_at = now()
   where id = p_id;
end; $$;
revoke execute on function public.fn_programar_pago(uuid, date, uuid) from public, anon;
grant execute on function public.fn_programar_pago(uuid, date, uuid) to authenticated;

-- Categorías y centros de costo ya usados (sugerencias del formulario).
create or replace function public.fn_sugerencias_gasto()
returns jsonb language sql stable security definer set search_path = public, pg_temp as $$
  select jsonb_build_object(
    'categorias', coalesce((select jsonb_agg(distinct categoria) from public.cuentas_por_pagar where categoria is not null), '[]'::jsonb),
    'centros', coalesce((select jsonb_agg(distinct centro_costo) from public.cuentas_por_pagar where centro_costo is not null), '[]'::jsonb))
  where public.has_any_role('{admin,finanzas,compras}'::public.user_role[]);
$$;
revoke execute on function public.fn_sugerencias_gasto() from public, anon;
grant execute on function public.fn_sugerencias_gasto() to authenticated;

-- El listado trae los datos nuevos.
drop function if exists public.fn_listar_cxp(boolean);
create function public.fn_listar_cxp(p_incluir_cerradas boolean)
returns table (id uuid, proveedor_id uuid, proveedor text, nit text, origen text, numero_factura text, fecha_factura date,
  monto numeric, vencimiento date, dias_para_vencer integer, estado text, pagado_at date, metodo_pago text, soporte_path text,
  notas text, pedido text, factura_path text, evento text, categoria text, centro_costo text, empresa_emisora_id uuid,
  empresa text, fecha_programada date)
language sql stable security definer set search_path = public, pg_temp as $$
  select c.id, pr.id, pr.nombre, pr.nit, c.origen, c.numero_factura, c.fecha_factura, c.monto, c.vencimiento,
         (c.vencimiento - (now() at time zone 'America/Bogota')::date), c.estado, c.pagado_at, c.metodo_pago, c.soporte_path, c.notas,
         (select p.numero from public.recepciones_compra rc join public.pedidos_compra p on p.id = rc.pedido_id where rc.id = c.recepcion_id),
         coalesce(c.factura_path, (select rc.factura_path from public.recepciones_compra rc where rc.id = c.recepcion_id)),
         (select e.nombre_evento from public.eventos e where e.id = c.evento_id),
         c.categoria, c.centro_costo, c.empresa_emisora_id,
         (select em.nombre from public.empresas_emisoras em where em.id = c.empresa_emisora_id),
         coalesce(c.fecha_programada, c.vencimiento)
  from public.cuentas_por_pagar c join public.proveedores pr on pr.id = c.proveedor_id
  where public.has_any_role('{admin,finanzas,compras}'::public.user_role[])
    and (p_incluir_cerradas or c.estado = 'pendiente')
  order by c.estado = 'pendiente' desc, c.vencimiento, pr.nombre;
$$;
revoke execute on function public.fn_listar_cxp(boolean) from public, anon;
grant execute on function public.fn_listar_cxp(boolean) to authenticated;

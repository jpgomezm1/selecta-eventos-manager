-- Panorama de gerencia (2026-12-06): los datos de las gráficas del inicio de gerencia, en una llamada.
--  · meses: lo vendido (cotizaciones aceptadas), facturado, cobrado (pagos, sin retenciones) y gastado
--    (cuentas por pagar por fecha de factura), por mes.
--  · margen: eventos cerrados por mes con _fn_rentabilidad_evento (el mismo cálculo del panel del evento).
--  · gastos por categoría de los últimos 3 meses.
--  · cartera por edades y los clientes que más deben.
--  · pagos pendientes: cuentas por pagar sin pagar (vencidas, 7 días, 30 días) y las próximas.
--  · comercial: cotizaciones abiertas y aceptadas del mes.
--  · próximos eventos (30 días).
-- El flujo de caja no va aquí: la pantalla usa fn_flujo_caja (misma proyección de /flujo-caja).
create or replace function public.fn_panorama_gerencia(p_meses int default 12)
returns jsonb language plpgsql stable security definer set search_path = public, pg_temp as $$
declare v_hoy date := (now() at time zone 'America/Bogota')::date;
        v_ini date := (date_trunc('month', (now() at time zone 'America/Bogota')::date) - make_interval(months => greatest(p_meses, 1) - 1))::date;
        r jsonb;
begin
  if not public.has_any_role_ver('{admin,finanzas}'::public.user_role[]) then
    raise exception 'Sin permiso.' using errcode = '42501';
  end if;

  select jsonb_build_object(
    'hoy', v_hoy,
    'meses', (
      select jsonb_agg(jsonb_build_object(
        'mes', m.mes,
        'vendido', coalesce((select sum(c.total_cotizado) from public.cotizaciones c
                    where date_trunc('month', c.aceptada_at at time zone 'America/Bogota')::date = m.mes), 0),
        'facturado', coalesce((select sum(f.valor_total) from public.facturas_venta f
                    where not f.anulada and date_trunc('month', f.fecha_emision)::date = m.mes), 0),
        'cobrado', coalesce((select sum(a.monto) from public.factura_abonos a
                    where a.tipo = 'pago' and date_trunc('month', a.fecha)::date = m.mes), 0),
        'gastado', coalesce((select sum(p.monto) from public.cuentas_por_pagar p
                    where date_trunc('month', coalesce(p.fecha_factura, p.created_at::date))::date = m.mes), 0)
      ) order by m.mes)
      from (select generate_series(v_ini, date_trunc('month', v_hoy)::date, interval '1 month')::date as mes) m),
    'margen', (
      select coalesce(jsonb_agg(jsonb_build_object('mes', mes, 'eventos', n, 'ventas', ventas, 'margen', margen,
               'pct', case when ventas > 0 then round(margen / ventas * 100, 1) end) order by mes), '[]')
      from (
        select date_trunc('month', e.fecha_evento)::date mes, count(*) n,
               sum((public._fn_rentabilidad_evento(e.id)->>'ventas')::numeric) ventas,
               sum((public._fn_rentabilidad_evento(e.id)->>'margen')::numeric) margen
        from public.eventos e
        where e.fecha_evento between v_ini and v_hoy and e.estado in ('cerrado_operativo', 'facturado', 'pagado')
        group by 1) x),
    'gastos_categoria', (
      select coalesce(jsonb_agg(jsonb_build_object('categoria', categoria, 'monto', monto) order by monto desc), '[]')
      from (select coalesce(p.categoria, 'Sin categoría') categoria, sum(p.monto) monto from public.cuentas_por_pagar p
            where coalesce(p.fecha_factura, p.created_at::date) >= (date_trunc('month', v_hoy) - interval '2 months')::date
            group by 1) x),
    'cartera', (
      select jsonb_build_object(
        'total', coalesce(sum(saldo), 0),
        'vencida', coalesce(sum(saldo) filter (where dias_mora > 0), 0),
        'mas_de_30', coalesce(sum(saldo) filter (where dias_mora > 30), 0),
        'tramos', (select coalesce(jsonb_object_agg(tramo, s), '{}') from (select tramo, sum(saldo) s from public.v_cartera_facturas
                    where not anulada and saldo > 0.5 group by tramo) t),
        'deudores', (select coalesce(jsonb_agg(d order by (d->>'saldo')::numeric desc), '[]') from (
                      select jsonb_build_object('cliente', cliente_nombre, 'saldo', sum(saldo),
                               'vencido', sum(saldo) filter (where dias_mora > 0), 'facturas', count(*), 'mora_max', max(dias_mora)) d
                      from public.v_cartera_facturas where not anulada and saldo > 0.5
                      group by cliente_id, cliente_nombre order by sum(saldo) desc limit 8) z))
      from public.v_cartera_facturas where not anulada and saldo > 0.5),
    'pagos', (
      select jsonb_build_object(
        'vencido', coalesce(sum(monto) filter (where vencimiento < v_hoy), 0),
        'n_vencido', count(*) filter (where vencimiento < v_hoy),
        'semana', coalesce(sum(monto) filter (where vencimiento between v_hoy and v_hoy + 7), 0),
        'mes', coalesce(sum(monto) filter (where vencimiento between v_hoy and v_hoy + 30), 0),
        'total', coalesce(sum(monto), 0),
        'proximos', (select coalesce(jsonb_agg(x order by (x->>'fecha')::date), '[]') from (
                      select jsonb_build_object('proveedor', coalesce(pr.nombre, 'Sin proveedor'), 'monto', p.monto,
                               'fecha', coalesce(p.fecha_programada, p.vencimiento), 'vencimiento', p.vencimiento,
                               'categoria', p.categoria, 'programado', p.fecha_programada is not null) x
                      from public.cuentas_por_pagar p left join public.proveedores pr on pr.id = p.proveedor_id
                      where p.estado <> 'pagada' order by coalesce(p.fecha_programada, p.vencimiento) nulls last limit 12) z))
      from public.cuentas_por_pagar where estado <> 'pagada'),
    'comercial', (
      select jsonb_build_object(
        'abiertas', count(*) filter (where aceptada_at is null and estado not ilike '%rechaz%'),
        'abiertas_monto', coalesce(sum(total_cotizado) filter (where aceptada_at is null and estado not ilike '%rechaz%'), 0),
        'aceptadas_mes', count(*) filter (where date_trunc('month', aceptada_at at time zone 'America/Bogota') = date_trunc('month', v_hoy)),
        'aceptadas_mes_monto', coalesce(sum(total_cotizado) filter (where date_trunc('month', aceptada_at at time zone 'America/Bogota') = date_trunc('month', v_hoy)), 0))
      from public.cotizaciones),
    'eventos', (
      select coalesce(jsonb_agg(jsonb_build_object('id', e.id, 'fecha', e.fecha_evento, 'nombre', e.nombre_evento,
               'cliente', c.cliente_nombre, 'invitados', e.numero_invitados, 'valor', c.total_cotizado, 'estado', e.estado)
             order by e.fecha_evento), '[]')
      from public.eventos e
      left join public.cotizacion_versiones cv on cv.id = e.cotizacion_version_id
      left join public.cotizaciones c on c.id = cv.cotizacion_id
      where e.fecha_evento between v_hoy and v_hoy + 30 and e.estado::text <> 'cancelado')
  ) into r;
  return r;
end $$;
revoke execute on function public.fn_panorama_gerencia(int) from public, anon;
grant execute on function public.fn_panorama_gerencia(int) to authenticated;

-- Módulo de gerencia, fase 2 (pedido de JP, 2026-12-06): entrar al detalle de cada evento, la lista de
-- eventos con su margen y un módulo de estadísticas. Solo lectura, con has_any_role_ver.
--
-- 1. _fn_rentabilidad_evento devuelve también sus componentes (mismo cálculo, solo más llaves), para
--    mostrar de dónde sale el margen. La regla no cambia: calcularRentabilidad (TS) sigue igual.
-- 2. fn_eventos_gerencia(desde, hasta): cada evento con rentabilidad y las señales de cómo salió.
-- 3. fn_ficha_evento_gerencia(evento): todo lo de un evento: ventas y costos, compras cargadas al evento,
--    alimentos real vs. receta por insumo, gastos manuales, compras de urgencia, envíos urgentes, personal,
--    menaje, logística, cambios tardíos, mermas, facturación y cobro.
-- 4. fn_stats_gerencia(desde, hasta): por tipo de evento, por comercial, embudo, clientes, proveedores,
--    insumos más comprados, gastos por mes y categoría, mermas y almuerzos, ticket promedio, días de cobro.

do $$
declare d text := pg_get_functiondef('public._fn_rentabilidad_evento(uuid)'::regprocedure); n text;
begin
  n := replace(d, $q$'ajuste_compras', round(v_ajuste), 'costos_faltantes', v_faltan);$q$,
    $q$'ajuste_compras', round(v_ajuste), 'costos_faltantes', v_faltan,
    'cotizado', round(v_cotizado), 'no_despachado', round(v_no_desp), 'consumos', round(v_consumos),
    'menaje_cobrado', round(v_ventas - v_cotizado + v_no_desp - v_consumos),
    'personal', round(v_personal), 'personal_sin_liquidar', v_sin_liquidar, 'transporte', round(v_transp),
    'manuales', round(v_manuales), 'imprevisto', round(v_imprev), 'imprevisto_pct', coalesce(e.imprevisto_pct, 0));$q$);
  if n = d then raise exception 'No se aplicó el reemplazo en _fn_rentabilidad_evento'; end if;
  execute n;
end $$;

-- Señales del evento (lo que pesa para saber si salió bien): una sola definición para la lista y la ficha.
create or replace function public._fn_senales_evento(p_evento uuid)
returns jsonb language sql stable security definer set search_path = public, pg_temp as $$
  select jsonb_build_object(
    'alimentos_teorico', coalesce(a.costo_teorico, 0), 'alimentos_real', coalesce(a.costo_real, 0),
    'insumos', coalesce(a.insumos, 0), 'insumos_con_compra', coalesce(a.insumos_con_compra, 0),
    'urgencias', (select count(*) from public.evento_compras_emergencia where evento_id = p_evento),
    'urgencias_monto', (select coalesce(sum(monto), 0) from public.evento_compras_emergencia where evento_id = p_evento),
    'envios_urgentes', (select count(*) from public.bodega_envios_urgentes where evento_id = p_evento and estado <> 'cancelado'),
    'envios_error_despacho', (select count(*) from public.bodega_envios_urgentes where evento_id = p_evento and estado <> 'cancelado' and causa = 'error_despacho'),
    'horas_extra_cobradas', (select coalesce(sum(subtotal), 0) from public.evento_cargos_adicionales where evento_id = p_evento and tipo = 'hora_extra'),
    'horas_extra_pagadas', (select coalesce(sum(pago_extra), 0) from public.evento_personal where evento_id = p_evento),
    'ausentes', (select count(*) from public.evento_personal where evento_id = p_evento and ausente),
    'menaje_perdido_valor', (select coalesce(sum((ci.perdidos + ci.rotos) * coalesce(m.costo_reposicion, 0)), 0)
                             from public.bodega_remisiones r join public.bodega_conteos bc on bc.remision_id = r.id
                             join public.bodega_conteo_items ci on ci.conteo_id = bc.id join public.menaje_catalogo m on m.id = ci.menaje_id
                             where r.evento_id = p_evento),
    'menaje_cobrado', coalesce((public.fn_reporte_facturacion_evento(p_evento)->>'menaje_perdido')::numeric, 0),
    'cambios_tardios', (select count(*) from public.aprobaciones where tipo = 'cambio_tardio' and entidad_id = p_evento),
    'entregas', (select count(*) from public.ruta_paradas rp join public.evento_tramos t on t.id = rp.tramo_id
                 where t.evento_id = p_evento and rp.llegada_real is not null and rp.tipo in ('entrega_bodega', 'entrega_cocina', 'urgente')),
    'entregas_tarde', (select count(*) from public.ruta_paradas rp join public.evento_tramos t on t.id = rp.tramo_id
                 where t.evento_id = p_evento and rp.llegada_real is not null and rp.tipo in ('entrega_bodega', 'entrega_cocina', 'urgente')
                   and rp.llegada_real > t.ventana_fin),
    'mermas', (select coalesce(sum(costo), 0) from public.mermas where evento_id = p_evento),
    'facturado', (select coalesce(sum(valor_total), 0) from public.v_cartera_facturas where evento_id = p_evento and not anulada),
    'cobrado', (select coalesce(sum(abonado), 0) from public.v_cartera_facturas where evento_id = p_evento and not anulada),
    'saldo', (select coalesce(sum(saldo), 0) from public.v_cartera_facturas where evento_id = p_evento and not anulada),
    'mora_max', (select coalesce(max(dias_mora) filter (where saldo > 0.5), 0) from public.v_cartera_facturas where evento_id = p_evento and not anulada))
  from (select 1) x left join lateral public._fn_costo_alimentos_core(p_evento) a on true;
$$;
revoke execute on function public._fn_senales_evento(uuid) from public, anon, authenticated;

create or replace function public.fn_eventos_gerencia(p_desde date, p_hasta date)
returns jsonb language plpgsql stable security definer set search_path = public, pg_temp as $$
begin
  if not public.has_any_role_ver('{admin,finanzas}'::public.user_role[]) then
    raise exception 'Sin permiso.' using errcode = '42501';
  end if;
  return (
    select coalesce(jsonb_agg(jsonb_build_object(
      'id', e.id, 'fecha', e.fecha_evento, 'nombre', e.nombre_evento, 'estado', e.estado, 'tipo', e.tipo_evento,
      'invitados', e.numero_invitados, 'cliente', co.cliente_nombre, 'comercial', p.nombre, 'empresa', em.nombre,
      'rentabilidad', public._fn_rentabilidad_evento(e.id), 'senales', public._fn_senales_evento(e.id)
    ) order by e.fecha_evento desc), '[]')
    from public.eventos e
    left join public.cotizacion_versiones cv on cv.id = e.cotizacion_version_id
    left join public.cotizaciones co on co.id = cv.cotizacion_id
    left join public.perfiles p on p.user_id = co.comercial_id
    left join public.empresas_emisoras em on em.id = e.empresa_emisora_id
    where e.fecha_evento between p_desde and p_hasta and e.estado::text <> 'cancelado');
end $$;
revoke execute on function public.fn_eventos_gerencia(date, date) from public, anon;
grant execute on function public.fn_eventos_gerencia(date, date) to authenticated;

create or replace function public.fn_ficha_evento_gerencia(p_evento uuid)
returns jsonb language plpgsql stable security definer set search_path = public, pg_temp as $$
declare r jsonb;
begin
  if not public.has_any_role_ver('{admin,finanzas}'::public.user_role[]) then
    raise exception 'Sin permiso.' using errcode = '42501';
  end if;
  select jsonb_build_object(
    'evento', jsonb_build_object('id', e.id, 'fecha', e.fecha_evento, 'nombre', e.nombre_evento, 'estado', e.estado,
       'tipo', e.tipo_evento, 'invitados', e.numero_invitados, 'ubicacion', e.ubicacion, 'cliente', co.cliente_nombre,
       'comercial', pf.nombre, 'empresa', em.nombre, 'cotizacion_id', co.id, 'hora_inicio', e.hora_inicio, 'hora_fin', e.hora_fin),
    'rentabilidad', public._fn_rentabilidad_evento(e.id),
    'senales', public._fn_senales_evento(e.id),
    'menu', (select coalesce(jsonb_agg(jsonb_build_object('nombre', rp.nombre, 'cantidad', rp.cantidad, 'precio', rp.precio_unitario,
               'subtotal', rp.subtotal, 'costo_porcion', public._fn_costo_porcion(rp.plato_id)) order by rp.subtotal desc), '[]')
             from public.evento_requerimiento_platos rp where rp.evento_id = e.id),
    'alimentos', (
      with nec as (select * from public.fn_necesidades_evento(e.id)),
      comp as (select ingrediente_id, sum(cantidad) cant, sum(costo) costo from public.compra_costo_eventos where evento_id = e.id group by 1)
      select coalesce(jsonb_agg(jsonb_build_object('insumo', n.nombre, 'unidad', n.unidad, 'necesario', round(n.cantidad, 2),
               'teorico', round(n.cantidad * n.costo_unitario), 'comprado', round(coalesce(c.cant, 0), 2), 'costo_compra', round(coalesce(c.costo, 0)),
               'real', round(case when c.cant > 0 then least(n.cantidad, c.cant) * (c.costo / c.cant) + greatest(n.cantidad - c.cant, 0) * n.costo_unitario
                                  else n.cantidad * n.costo_unitario end))
             order by n.cantidad * n.costo_unitario desc), '[]')
      from nec n left join comp c on c.ingrediente_id = n.ingrediente_id),
    'compras', (select coalesce(jsonb_agg(jsonb_build_object('fecha', rc.fecha, 'insumo', ic.nombre, 'unidad', ic.unidad,
                  'cantidad', round(cce.cantidad, 2), 'costo', round(cce.costo), 'proveedor', pr.nombre, 'factura', rc.numero_factura, 'pedido', pc.numero)
                order by rc.fecha, ic.nombre), '[]')
               from public.compra_costo_eventos cce
               join public.recepcion_compra_items ri on ri.id = cce.recepcion_item_id
               join public.recepciones_compra rc on rc.id = ri.recepcion_id
               left join public.pedidos_compra pc on pc.id = rc.pedido_id
               left join public.proveedores pr on pr.id = pc.proveedor_id
               left join public.ingredientes_catalogo ic on ic.id = cce.ingrediente_id
               where cce.evento_id = e.id),
    'facturas_compra', (select coalesce(jsonb_agg(jsonb_build_object('fecha', fc.fecha, 'numero', fc.numero, 'proveedor', coalesce(pr.nombre, fc.emisor_nombre),
                  'total', fc.total) order by fc.fecha), '[]')
               from public.facturas_compra fc left join public.proveedores pr on pr.id = fc.proveedor_id where fc.evento_id = e.id),
    'costos_manuales', (select coalesce(jsonb_agg(jsonb_build_object('categoria', categoria, 'descripcion', descripcion, 'proveedor', proveedor,
                  'monto', monto, 'estado_pago', estado_pago) order by monto desc), '[]') from public.evento_costos where evento_id = e.id),
    'urgencias', (select coalesce(jsonb_agg(jsonb_build_object('fecha', created_at, 'descripcion', descripcion, 'proveedor', proveedor,
                  'monto', monto, 'causa', causa) order by created_at), '[]') from public.evento_compras_emergencia where evento_id = e.id),
    'envios_urgentes', (select coalesce(jsonb_agg(jsonb_build_object('fecha', created_at, 'causa', causa, 'estado', estado,
                  'items', jsonb_array_length(coalesce(items, '[]'))) order by created_at), '[]')
               from public.bodega_envios_urgentes where evento_id = e.id and estado <> 'cancelado'),
    'personal', (select jsonb_build_object('personas', count(*), 'ausentes', count(*) filter (where ep.ausente),
                  'horas', coalesce(sum(ep.horas_trabajadas), 0), 'horas_extra', coalesce(sum(ep.horas_extra), 0),
                  'pago', coalesce(sum(ep.pago_calculado), 0), 'pago_extra', coalesce(sum(ep.pago_extra), 0),
                  'cotizado', (select coalesce(sum(subtotal), 0) from public.evento_requerimiento_personal where evento_id = e.id),
                  'por_rol', (select coalesce(jsonb_agg(x order by (x->>'pago')::numeric desc), '[]') from (
                      select jsonb_build_object('rol', coalesce(pe.rol, 'Sin rol'), 'personas', count(*), 'horas', coalesce(sum(ep2.horas_trabajadas), 0),
                               'pago', coalesce(sum(ep2.pago_calculado), 0)) x
                      from public.evento_personal ep2 left join public.personal pe on pe.id = ep2.personal_id
                      where ep2.evento_id = e.id group by pe.rol) z))
                 from public.evento_personal ep where ep.evento_id = e.id),
    'menaje', (select coalesce(jsonb_agg(jsonb_build_object('pieza', m.nombre, 'despachado', ci.despachado, 'rotos', ci.rotos, 'perdidos', ci.perdidos,
                  'valor', (ci.rotos + ci.perdidos) * coalesce(m.costo_reposicion, 0)) order by (ci.rotos + ci.perdidos) * coalesce(m.costo_reposicion, 0) desc), '[]')
               from public.bodega_remisiones rm join public.bodega_conteos bc on bc.remision_id = rm.id
               join public.bodega_conteo_items ci on ci.conteo_id = bc.id join public.menaje_catalogo m on m.id = ci.menaje_id
               where rm.evento_id = e.id and (ci.rotos + ci.perdidos) > 0),
    'logistica', (select jsonb_build_object('tramos', count(*), 'costo', coalesce(sum(t.costo), 0),
                  'costo_rutas', (select coalesce(sum(costo), 0) from public.ruta_costo_eventos where evento_id = e.id))
                 from public.evento_tramos t where t.evento_id = e.id),
    'cambios', (select coalesce(jsonb_agg(jsonb_build_object('tipo', a.tipo, 'estado', a.estado, 'motivo', a.motivo, 'fecha', a.solicitado_at)
                  order by a.solicitado_at), '[]') from public.aprobaciones a where a.entidad_id = e.id),
    'mermas', (select coalesce(jsonb_agg(jsonb_build_object('fecha', mm.fecha, 'que', coalesce(ic.nombre, 'Plato'), 'costo', mm.costo, 'motivo', mm.motivo)), '[]')
               from public.mermas mm left join public.ingredientes_catalogo ic on ic.id = mm.ingrediente_id where mm.evento_id = e.id),
    'facturas', (select coalesce(jsonb_agg(jsonb_build_object('numero', v.numero, 'fecha', v.fecha_emision, 'valor', v.valor_total,
                  'abonado', v.abonado, 'retenido', coalesce(v.retenido, 0), 'saldo', v.saldo, 'dias_mora', v.dias_mora, 'vence', v.fecha_vencimiento)
                order by v.fecha_emision), '[]') from public.v_cartera_facturas v where v.evento_id = e.id and not v.anulada)
  ) into r
  from public.eventos e
  left join public.cotizacion_versiones cv on cv.id = e.cotizacion_version_id
  left join public.cotizaciones co on co.id = cv.cotizacion_id
  left join public.perfiles pf on pf.user_id = co.comercial_id
  left join public.empresas_emisoras em on em.id = e.empresa_emisora_id
  where e.id = p_evento;
  if r is null then raise exception 'El evento no existe.'; end if;
  return r;
end $$;
revoke execute on function public.fn_ficha_evento_gerencia(uuid) from public, anon;
grant execute on function public.fn_ficha_evento_gerencia(uuid) to authenticated;

create or replace function public.fn_stats_gerencia(p_desde date, p_hasta date)
returns jsonb language plpgsql stable security definer set search_path = public, pg_temp as $$
declare r jsonb; v_fact90 numeric; v_cartera numeric;
begin
  if not public.has_any_role_ver('{admin,finanzas}'::public.user_role[]) then
    raise exception 'Sin permiso.' using errcode = '42501';
  end if;
  select coalesce(sum(valor_total), 0) into v_fact90 from public.facturas_venta where not anulada and fecha_emision > current_date - 90;
  select coalesce(sum(saldo), 0) into v_cartera from public.v_cartera_facturas where not anulada and saldo > 0.5;

  with ev as (
    select e.id, coalesce(nullif(e.tipo_evento, ''), 'Sin tipo') tipo, e.numero_invitados inv, public._fn_rentabilidad_evento(e.id) x
    from public.eventos e where e.fecha_evento between p_desde and p_hasta and e.estado::text <> 'cancelado'
  ), cot as (
    select c.*, coalesce(p.nombre, 'Sin comercial') comercial from public.cotizaciones c left join public.perfiles p on p.user_id = c.comercial_id
    where (c.created_at at time zone 'America/Bogota')::date between p_desde and p_hasta
  )
  select jsonb_build_object(
    'eventos', jsonb_build_object('n', (select count(*) from ev),
       'ventas', (select coalesce(sum((x->>'ventas')::numeric), 0) from ev),
       'margen', (select coalesce(sum((x->>'margen')::numeric), 0) from ev),
       'invitados', (select coalesce(sum(inv), 0) from ev)),
    'por_tipo', (select coalesce(jsonb_agg(t order by (t->>'ventas')::numeric desc), '[]') from (
        select jsonb_build_object('tipo', tipo, 'eventos', count(*), 'ventas', sum((x->>'ventas')::numeric), 'margen', sum((x->>'margen')::numeric),
                 'invitados', coalesce(sum(inv), 0)) t from ev group by tipo) z),
    'por_comercial', (select coalesce(jsonb_agg(t order by (t->>'aceptado')::numeric desc), '[]') from (
        select jsonb_build_object('comercial', comercial, 'cotizaciones', count(*), 'aceptadas', count(*) filter (where aceptada_at is not null),
                 'cotizado', coalesce(sum(total_cotizado), 0), 'aceptado', coalesce(sum(total_cotizado) filter (where aceptada_at is not null), 0)) t
        from cot group by comercial) z),
    'embudo', (select coalesce(jsonb_agg(t), '[]') from (
        select jsonb_build_object('estado', estado, 'n', count(*), 'monto', coalesce(sum(total_cotizado), 0)) t from cot group by estado) z),
    'clientes', (select coalesce(jsonb_agg(t order by (t->>'facturado')::numeric desc), '[]') from (
        select jsonb_build_object('cliente', cliente_nombre, 'facturado', sum(valor_total), 'saldo', sum(saldo), 'facturas', count(*)) t
        from public.v_cartera_facturas where not anulada and fecha_emision between p_desde and p_hasta
        group by cliente_id, cliente_nombre order by sum(valor_total) desc limit 10) z),
    'proveedores', (select coalesce(jsonb_agg(t order by (t->>'monto')::numeric desc), '[]') from (
        select jsonb_build_object('proveedor', coalesce(pr.nombre, 'Sin proveedor'), 'monto', sum(p.monto), 'facturas', count(*),
                 'categoria', mode() within group (order by p.categoria)) t
        from public.cuentas_por_pagar p left join public.proveedores pr on pr.id = p.proveedor_id
        where coalesce(p.fecha_factura, p.created_at::date) between p_desde and p_hasta
        group by pr.id, pr.nombre order by sum(p.monto) desc limit 10) z),
    'insumos', (select coalesce(jsonb_agg(t order by (t->>'monto')::numeric desc), '[]') from (
        select jsonb_build_object('insumo', ic.nombre, 'monto', sum(i.subtotal), 'compras', count(*)) t
        from public.facturas_compra_items i join public.facturas_compra f on f.id = i.factura_id
        join public.ingredientes_catalogo ic on ic.id = i.ingrediente_id
        where f.fecha between p_desde and p_hasta group by ic.id, ic.nombre order by sum(i.subtotal) desc limit 10) z),
    'gastos_mes', (select coalesce(jsonb_agg(t order by t->>'mes', (t->>'monto')::numeric desc), '[]') from (
        select jsonb_build_object('mes', date_trunc('month', coalesce(p.fecha_factura, p.created_at::date))::date,
                 'categoria', coalesce(p.categoria, 'Sin categoría'), 'monto', sum(p.monto)) t
        from public.cuentas_por_pagar p where coalesce(p.fecha_factura, p.created_at::date) between p_desde and p_hasta
        group by date_trunc('month', coalesce(p.fecha_factura, p.created_at::date))::date, coalesce(p.categoria, 'Sin categoría')) z),
    'cocina', jsonb_build_object(
        'mermas', (select coalesce(sum(costo), 0) from public.mermas where fecha between p_desde and p_hasta),
        'mermas_n', (select count(*) from public.mermas where fecha between p_desde and p_hasta),
        'almuerzos', (select coalesce(sum(costo), 0) from public.consumos_internos where fecha between p_desde and p_hasta),
        'almuerzos_n', (select count(*) from public.consumos_internos where fecha between p_desde and p_hasta)),
    'cobro', jsonb_build_object('cartera', v_cartera, 'facturado_90', v_fact90,
        'dias_cobro', case when v_fact90 > 0 then round(v_cartera / (v_fact90 / 90)) end,
        'retenciones', (select coalesce(sum(monto), 0) from public.factura_abonos where tipo <> 'pago' and fecha between p_desde and p_hasta),
        'cobrado', (select coalesce(sum(monto), 0) from public.factura_abonos where tipo = 'pago' and fecha between p_desde and p_hasta))
  ) into r;
  return r;
end $$;
revoke execute on function public.fn_stats_gerencia(date, date) from public, anon;
grant execute on function public.fn_stats_gerencia(date, date) to authenticated;

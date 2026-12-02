-- F3.3.3 · Flujo de caja proyectado: cobros esperados (cuotas sin facturar, cartera con su compromiso de
-- pago) contra pagos programados (cuentas por pagar), con el saldo en bancos como punto de partida.
-- F3.3.4 · Estado de resultados de gestión: los datos de cada evento del periodo (los mismos de su panel
-- de rentabilidad) y los gastos generales por categoría; el cálculo del margen lo hace la app con la
-- misma función del panel, para que los números cuadren. Meta de ventas mensual como parámetro.

insert into public.parametros (clave, valor, alcance, area, descripcion, unidad, valor_por_defecto)
select v.clave, v.valor, 'global', 'Finanzas', v.descripcion, v.unidad, v.valor
from (values
  ('meta_ventas_mensual', '0'::jsonb, 'Meta de ventas del mes (0 = sin meta)', 'COP'),
  ('caja_saldo_inicial', '0'::jsonb, 'Saldo en bancos con el que arranca el flujo de caja proyectado', 'COP'),
  ('caja_saldo_fecha', 'null'::jsonb, 'Fecha en que se registró el saldo en bancos', 'fecha')
) v(clave, valor, descripcion, unidad)
where not exists (select 1 from public.parametros p where p.clave = v.clave and p.alcance = 'global');

create or replace function public.fn_guardar_saldo_caja(p_monto numeric)
returns void language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if not public.has_any_role('{admin,finanzas}'::public.user_role[]) then
    raise exception 'Solo finanzas registra el saldo en bancos.' using errcode = '42501';
  end if;
  if p_monto is null then raise exception 'Escribe el saldo.' using errcode = '22023'; end if;
  update public.parametros set valor = to_jsonb(p_monto), actualizado_por = auth.uid() where clave = 'caja_saldo_inicial' and alcance = 'global';
  update public.parametros set valor = to_jsonb((now() at time zone 'America/Bogota')::date::text), actualizado_por = auth.uid()
   where clave = 'caja_saldo_fecha' and alcance = 'global';
end; $$;
revoke execute on function public.fn_guardar_saldo_caja(numeric) from public, anon;
grant execute on function public.fn_guardar_saldo_caja(numeric) to authenticated;

-- Movimientos esperados de caja (sin agrupar: la app los reparte por semana).
create or replace function public.fn_flujo_caja()
returns jsonb language plpgsql stable security definer set search_path = public, pg_temp as $$
declare v_hoy date := (now() at time zone 'America/Bogota')::date; v jsonb;
begin
  if not public.has_any_role('{admin,finanzas}'::public.user_role[]) then
    raise exception 'Solo administración y finanzas ven el flujo de caja.' using errcode = '42501';
  end if;
  with cuotas as (
    -- Cuotas del plan de pagos que aún no tienen factura (las facturadas se cuentan en la cartera).
    select 'cobro' tipo, 'cuota' fuente, q.fecha_limite fecha, q.fecha_limite vence,
           q.monto - coalesce((select sum(a.monto) from public.factura_abonos a where a.cuota_id = q.id), 0) monto,
           concat_ws(' · ', coalesce(co.cliente_nombre, e.nombre_evento), initcap(q.tipo), e.nombre_evento) descripcion,
           coalesce(e.empresa_emisora_id, co.empresa_emisora_id) empresa_id
    from public.evento_cuotas q join public.eventos e on e.id = q.evento_id
    left join public.cotizacion_versiones cv on cv.id = e.cotizacion_version_id
    left join public.cotizaciones co on co.id = cv.cotizacion_id
    where q.estado in ('pendiente', 'vencida') and q.factura_id is null and e.estado <> 'cancelado'
  ), cartera as (
    -- Facturas con saldo: si el cliente se comprometió a pagar en una fecha, esa manda.
    select 'cobro' tipo, 'factura' fuente,
           coalesce((select max(p.hasta) from public.cobranza_pausas p
                     where p.factura_id = f.id and p.origen = 'compromiso' and p.activa and p.hasta >= v_hoy), f.fecha_vencimiento) fecha,
           f.fecha_vencimiento vence, f.saldo monto,
           concat_ws(' · ', f.cliente_nombre, 'Factura ' || f.numero) descripcion, f.empresa_emisora_id empresa_id
    from public.v_cartera_facturas f
    where not f.anulada and f.saldo > 0
  ), pagos as (
    select 'pago' tipo, c.origen fuente, coalesce(c.fecha_programada, c.vencimiento) fecha, c.vencimiento vence, c.monto,
           concat_ws(' · ', pr.nombre, coalesce(c.categoria, case c.origen when 'recepcion' then 'Compra de insumos' when 'vehiculo_apoyo' then 'Vehículo de apoyo' else 'Gasto' end)) descripcion,
           c.empresa_emisora_id empresa_id
    from public.cuentas_por_pagar c join public.proveedores pr on pr.id = c.proveedor_id
    where c.estado = 'pendiente'
  ), todos as (
    select * from cuotas where monto > 0 union all select * from cartera union all select * from pagos
  )
  select jsonb_build_object(
    'hoy', v_hoy,
    'saldo_inicial', public.fn_param_num('caja_saldo_inicial', 0),
    'saldo_fecha', (select valor #>> '{}' from public.parametros where clave = 'caja_saldo_fecha' and alcance = 'global'),
    'movimientos', coalesce(jsonb_agg(jsonb_build_object(
        'tipo', t.tipo, 'fuente', t.fuente, 'fecha', t.fecha, 'vence', t.vence, 'monto', round(t.monto),
        'descripcion', t.descripcion, 'empresa', em.nombre) order by t.fecha, t.tipo), '[]'::jsonb))
  into v
  from todos t left join public.empresas_emisoras em on em.id = t.empresa_id;
  return v;
end; $$;
revoke execute on function public.fn_flujo_caja() from public, anon;
grant execute on function public.fn_flujo_caja() to authenticated;

-- Datos del estado de resultados: eventos del periodo con las mismas entradas de su panel de rentabilidad,
-- gastos generales y meta.
create or replace function public.fn_datos_resultados(p_desde date, p_hasta date)
returns jsonb language plpgsql stable security definer set search_path = public, pg_temp as $$
declare v_eventos jsonb; v_gastos jsonb;
begin
  if not public.has_any_role('{admin,finanzas}'::public.user_role[]) then
    raise exception 'Solo administración y finanzas ven el estado de resultados.' using errcode = '42501';
  end if;

  select coalesce(jsonb_agg(jsonb_build_object(
    'id', e.id, 'nombre', e.nombre_evento, 'fecha', e.fecha_evento, 'estado', e.estado,
    'tipo_evento', coalesce(nullif(e.tipo_evento, ''), nullif(co.tipo_evento, ''), 'Sin tipo'),
    'cliente', coalesce(cli.nombre, co.cliente_nombre, 'Sin cliente'),
    'comercial', coalesce(pc.nombre, nullif(co.comercial_encargado, ''), 'Sin comercial'),
    'total_cotizado', coalesce(co.total_cotizado, 0),
    'precio_lugar', coalesce((select l.precio_referencia from public.cotizacion_lugares l where l.cotizacion_id = co.id
                              order by l.es_seleccionado desc, l.orden limit 1), 0),
    'platos', (select coalesce(jsonb_agg(jsonb_build_object('plato_id', p.plato_id, 'cantidad', p.cantidad, 'subtotal', p.subtotal)), '[]'::jsonb)
               from public.evento_requerimiento_platos p where p.evento_id = e.id),
    'personal_req', (select coalesce(sum(subtotal), 0) from public.evento_requerimiento_personal where evento_id = e.id),
    'menaje_req', (select coalesce(sum(subtotal), 0) from public.evento_requerimiento_menaje where evento_id = e.id),
    'transporte_req', (select coalesce(sum(subtotal), 0) from public.evento_requerimiento_transporte where evento_id = e.id),
    'consumos', (select coalesce(jsonb_agg(jsonb_build_object('plato_id', c.plato_id, 'cantidad', c.cantidad, 'subtotal', c.subtotal)), '[]'::jsonb)
                 from public.evento_cargos_adicionales c where c.evento_id = e.id),
    'menaje_no_despachado', coalesce((public.fn_reporte_facturacion_evento(e.id)->>'menaje_no_despachado')::numeric, 0),
    'pagos', (select coalesce(jsonb_agg(ep.pago_calculado), '[]'::jsonb) from public.evento_personal ep where ep.evento_id = e.id),
    'costos_manuales', (select coalesce(jsonb_agg(jsonb_build_object('categoria', c.categoria, 'monto', c.monto)), '[]'::jsonb)
                        from public.evento_costos c where c.evento_id = e.id),
    'imprevisto_pct', coalesce(e.imprevisto_pct, 0),
    'compras', (select jsonb_build_object('teorico', a.costo_teorico, 'real', a.costo_real, 'insumos', a.insumos, 'insumos_con_compra', a.insumos_con_compra)
                from public.fn_costo_alimentos_evento(e.id) a limit 1),
    'transporte', public.fn_costo_transporte_evento(e.id)
  ) order by e.fecha_evento), '[]'::jsonb)
  into v_eventos
  from public.eventos e
  left join public.cotizacion_versiones cv on cv.id = e.cotizacion_version_id
  left join public.cotizaciones co on co.id = cv.cotizacion_id
  left join public.clientes cli on cli.id = co.cliente_id
  left join public.perfiles pc on pc.user_id = co.comercial_id
  where e.fecha_evento between p_desde and p_hasta and e.estado not in ('tentativo', 'cancelado');

  select coalesce(jsonb_agg(jsonb_build_object('categoria', categoria, 'centro_costo', centro_costo, 'monto', monto)), '[]'::jsonb)
  into v_gastos
  from (select coalesce(c.categoria, 'Sin categoría') categoria, coalesce(c.centro_costo, 'Sin centro') centro_costo, sum(c.monto) monto
        from public.cuentas_por_pagar c
        where c.origen = 'gasto' and c.estado <> 'anulada' and c.fecha_factura between p_desde and p_hasta
        group by 1, 2) g;

  return jsonb_build_object('eventos', v_eventos, 'gastos', v_gastos, 'meta_mensual', public.fn_param_num('meta_ventas_mensual', 0));
end; $$;
revoke execute on function public.fn_datos_resultados(date, date) from public, anon;
grant execute on function public.fn_datos_resultados(date, date) to authenticated;

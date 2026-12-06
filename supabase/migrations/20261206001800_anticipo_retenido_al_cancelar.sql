-- Política de JP (2026-12-06): cuando el cliente cancela, el anticipo NO se devuelve.
--
-- 1. Al cancelar, una cuota pagada a medias se cierra por lo pagado (estado pagada): el saldo que faltaba
--    ya no se cobra ni aparece en cartera o en el flujo de caja. Las cuotas sin pagos se anulan (como antes).
-- 2. El aviso a finanzas dice que lo pagado se retiene como ingreso por cancelación (y si está o no facturado).
-- 3. fn_datos_resultados devuelve "cancelaciones": eventos cancelados en el periodo (por la fecha en que se
--    cancelaron) con lo retenido. El estado de resultados lo suma aparte del margen de los eventos.

do $$
declare d text; n text;
begin
  d := pg_get_functiondef('public.trg_evento_al_cancelar()'::regprocedure);
  n := replace(d,
$q$  update public.evento_cuotas q set estado = 'anulada'
  where q.evento_id = new.id and q.estado in ('pendiente', 'vencida')
    and not exists (select 1 from public.factura_abonos a where a.cuota_id = q.id);$q$,
$q$  update public.evento_cuotas q set estado = 'anulada'
  where q.evento_id = new.id and q.estado in ('pendiente', 'vencida')
    and not exists (select 1 from public.factura_abonos a where a.cuota_id = q.id);
  -- El anticipo no se devuelve (política de JP): la cuota pagada a medias se cierra por lo pagado.
  update public.evento_cuotas q
     set monto = (select sum(a.monto) from public.factura_abonos a where a.cuota_id = q.id), estado = 'pagada'
   where q.evento_id = new.id and q.estado in ('pendiente', 'vencida')
     and exists (select 1 from public.factura_abonos a where a.cuota_id = q.id);$q$);
  n := replace(n,
$q$    perform public._fn_avisar_roles(array['finanzas', 'admin'], 'Evento cancelado con pagos recibidos',
      format('%s (%s): el cliente ya pagó %s. Definir si se devuelve, se retiene o se abona a otro evento.', v_nombre, v_fecha,
             '$' || replace(to_char(v_pagado, 'FM999,999,999,990'), ',', '.')),
      v_enlace);$q$,
$q$    perform public._fn_avisar_roles(array['finanzas', 'admin'], 'Evento cancelado: anticipo retenido',
      format('%s (%s): el cliente había pagado %s. No se devuelve: queda como ingreso por cancelación%s.', v_nombre, v_fecha,
             '$' || replace(to_char(v_pagado, 'FM999,999,999,990'), ',', '.'),
             case when exists (select 1 from public.factura_abonos a join public.evento_cuotas q on q.id = a.cuota_id
                               where q.evento_id = new.id and a.factura_id is null)
                  then ' (ese pago no tiene factura de venta)' else '' end),
      v_enlace);$q$);
  if n = d or position('se cierra por lo pagado' in n) = 0 or position('anticipo retenido' in n) = 0 then
    raise exception 'No se aplicó el cambio en trg_evento_al_cancelar';
  end if;
  execute n;

  d := pg_get_functiondef('public.fn_datos_resultados(date, date)'::regprocedure);
  n := replace(d,
$q$  return jsonb_build_object('eventos', v_eventos, 'gastos', v_gastos, 'meta_mensual', public.fn_param_num('meta_ventas_mensual', 0));$q$,
$q$  return jsonb_build_object('eventos', v_eventos, 'gastos', v_gastos, 'meta_mensual', public.fn_param_num('meta_ventas_mensual', 0),
    -- Anticipos retenidos de eventos cancelados en el periodo (política: no se devuelven).
    'cancelaciones', (
      select coalesce(jsonb_agg(jsonb_build_object('id', x.id, 'nombre', x.nombre_evento, 'fecha', x.cancelado_el,
                                                   'cliente', x.cliente, 'retenido', x.retenido) order by x.cancelado_el), '[]'::jsonb)
      from (
        select e.id, e.nombre_evento, coalesce(co.cliente_nombre, 'Sin cliente') cliente,
               coalesce((select max(l.cambiado_at) from public.evento_estado_log l where l.evento_id = e.id and l.a = 'cancelado')
                          at time zone 'America/Bogota', e.fecha_evento)::date cancelado_el,
               (select coalesce(sum(a.monto), 0) from public.factura_abonos a
                left join public.evento_cuotas q on q.id = a.cuota_id
                left join public.facturas_venta f on f.id = a.factura_id
                where coalesce(q.evento_id, f.evento_id) = e.id) retenido
        from public.eventos e
        left join public.cotizacion_versiones cv on cv.id = e.cotizacion_version_id
        left join public.cotizaciones co on co.id = cv.cotizacion_id
        where e.estado = 'cancelado'
      ) x
      where x.retenido > 0 and x.cancelado_el between p_desde and p_hasta));$q$);
  if n = d or position('cancelaciones' in n) = 0 then
    raise exception 'No se aplicó el cambio en fn_datos_resultados';
  end if;
  execute n;
end $$;

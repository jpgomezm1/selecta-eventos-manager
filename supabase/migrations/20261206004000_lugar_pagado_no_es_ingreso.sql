-- Recorrido por roles: si el cliente paga el lugar directamente, el lugar no es ingreso de Selecta.
-- fn_total_version (recalcula el total de una versión), _fn_rentabilidad_evento y fn_datos_resultados
-- lo sumaban siempre; en la rentabilidad aparecía como ingreso y luego como un "descuento" del mismo valor.
do $$
declare d text; n text;
begin
  d := pg_get_functiondef('public.fn_total_version(uuid)'::regprocedure);
  n := replace(d, $q$      where v.id = p_version_id
      order by l.es_seleccionado desc, l.orden asc$q$,
$q$      join public.cotizaciones c on c.id = l.cotizacion_id
      where v.id = p_version_id and not coalesce(c.lugar_pagado_por_cliente, false)
      order by l.es_seleccionado desc, l.orden asc$q$);
  if n = d then raise exception 'No se aplicó el cambio en fn_total_version'; end if;
  execute n;

  d := pg_get_functiondef('public._fn_rentabilidad_evento(uuid)'::regprocedure);
  n := replace(d, $q$  select coalesce((select precio_referencia from public.cotizacion_lugares where cotizacion_id = e.cot_id order by es_seleccionado desc, orden limit 1), 0) into v_lugar;$q$,
$q$  select coalesce((select l.precio_referencia from public.cotizacion_lugares l join public.cotizaciones c on c.id = l.cotizacion_id
                    where l.cotizacion_id = e.cot_id and not coalesce(c.lugar_pagado_por_cliente, false)
                    order by l.es_seleccionado desc, l.orden limit 1), 0) into v_lugar;$q$);
  if n = d then raise exception 'No se aplicó el cambio en _fn_rentabilidad_evento'; end if;
  execute n;

  d := pg_get_functiondef('public.fn_datos_resultados(date, date)'::regprocedure);
  n := replace(d, $q$    'precio_lugar', coalesce((select l.precio_referencia from public.cotizacion_lugares l where l.cotizacion_id = co.id$q$,
$q$    'precio_lugar', coalesce((select l.precio_referencia from public.cotizacion_lugares l where l.cotizacion_id = co.id and not coalesce(co.lugar_pagado_por_cliente, false)$q$);
  if n = d then raise exception 'No se aplicó el cambio en fn_datos_resultados'; end if;
  execute n;
end $$;

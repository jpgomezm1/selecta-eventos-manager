-- QA 21-dic, hallazgo 7: "Vendido" y "aceptadas" contaban cotizaciones cuyo evento se canceló.
-- Lo retenido de un cancelado ya sale aparte en el estado de resultados (cancelaciones); aquí no es venta.

create or replace function public._fn_cotizacion_cancelada(p_cotizacion uuid)
returns boolean language sql stable security definer set search_path = public, pg_temp as $$
  select exists (
    select 1 from public.eventos e
    join public.cotizacion_versiones v on v.id = e.cotizacion_version_id
    where v.cotizacion_id = p_cotizacion and e.estado::text = 'cancelado');
$$;
revoke execute on function public._fn_cotizacion_cancelada(uuid) from public, anon, authenticated;

do $$
declare d text; n text;
begin
  -- Panorama: vendido por mes y aceptadas del mes.
  d := pg_get_functiondef('public.fn_panorama_gerencia(integer)'::regprocedure);
  n := replace(d, 'where date_trunc(''month'', c.aceptada_at at time zone ''America/Bogota'')::date = m.mes), 0),',
                  'where date_trunc(''month'', c.aceptada_at at time zone ''America/Bogota'')::date = m.mes and not public._fn_cotizacion_cancelada(c.id)), 0),');
  n := replace(n, '''aceptadas_mes'', count(*) filter (where date_trunc(''month'', aceptada_at at time zone ''America/Bogota'') = date_trunc(''month'', v_hoy)),',
                  '''aceptadas_mes'', count(*) filter (where date_trunc(''month'', aceptada_at at time zone ''America/Bogota'') = date_trunc(''month'', v_hoy) and not public._fn_cotizacion_cancelada(id)),');
  n := replace(n, '''aceptadas_mes_monto'', coalesce(sum(total_cotizado) filter (where date_trunc(''month'', aceptada_at at time zone ''America/Bogota'') = date_trunc(''month'', v_hoy)), 0))',
                  '''aceptadas_mes_monto'', coalesce(sum(total_cotizado) filter (where date_trunc(''month'', aceptada_at at time zone ''America/Bogota'') = date_trunc(''month'', v_hoy) and not public._fn_cotizacion_cancelada(id)), 0))');
  if (length(n) - length(replace(n, '_fn_cotizacion_cancelada', ''))) / length('_fn_cotizacion_cancelada') <> 3 then
    raise exception 'El reemplazo no aplicó en fn_panorama_gerencia';
  end if;
  execute n;

  -- Estadísticas: aceptadas y aceptado por comercial.
  d := pg_get_functiondef('public.fn_stats_gerencia(date, date)'::regprocedure);
  n := replace(d, 'filter (where aceptada_at is not null)', 'filter (where aceptada_at is not null and not public._fn_cotizacion_cancelada(id))');
  if (length(n) - length(replace(n, '_fn_cotizacion_cancelada', ''))) / length('_fn_cotizacion_cancelada') <> 2 then
    raise exception 'El reemplazo no aplicó en fn_stats_gerencia';
  end if;
  execute n;

  -- Indicadores de la semana (correo del lunes y "La semana").
  d := pg_get_functiondef('public._fn_calcular_indicadores'::regproc);
  n := replace(d, 'from public.cotizaciones where aceptada_at is not null and',
                  'from public.cotizaciones where aceptada_at is not null and not public._fn_cotizacion_cancelada(id) and');
  if n = d then raise exception 'El reemplazo no aplicó en _fn_calcular_indicadores'; end if;
  execute n;
end $$;

-- F3.1.3 · Tablero semanal de logística: todos los tramos de la semana (cualquier estado y tipo) para
-- los indicadores y la lista; el plan por camión lo arma el optimizador en la app.
create or replace function public.fn_tablero_tramos(p_desde date, p_hasta date)
returns table (
  tramo_id uuid, evento_id uuid, evento text, fecha_evento date, tipo text, estado text,
  origen text, destino text, ventana_inicio timestamptz, ventana_fin timestamptz,
  volumen_m3 numeric, viajes integer, tarifa numeric, con_ubicacion boolean, vehiculo text
)
language sql stable security definer set search_path = public, pg_temp as $$
  select t.id, t.evento_id, e.nombre_evento, e.fecha_evento, t.tipo, t.estado, t.origen, t.destino,
         t.ventana_inicio, t.ventana_fin, t.volumen_m3, t.viajes, t.tarifa,
         t.destino_lat is not null, v.nombre
  from public.evento_tramos t
  join public.eventos e on e.id = t.evento_id
  left join public.vehiculos v on v.id = t.vehiculo_id
  where (t.ventana_inicio at time zone 'America/Bogota')::date between p_desde and p_hasta + 1
    and public.has_any_role('{admin,logistica,bodega}'::public.user_role[])
  order by t.ventana_inicio, e.nombre_evento;
$$;
revoke execute on function public.fn_tablero_tramos(date, date) from public, anon;
grant execute on function public.fn_tablero_tramos(date, date) to authenticated;

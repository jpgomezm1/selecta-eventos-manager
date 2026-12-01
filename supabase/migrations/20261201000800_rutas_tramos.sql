-- F2.4.4 · Distancia y tiempo reales de cada tramo (Routes API vía maps-proxy, con la hora de
-- salida planeada y tráfico previsto). Incluye los km sin carga: el camión sale de su base (la
-- cocina de Medellín) y vuelve a ella. La app arma el recorrido (src/lib/rutas.ts), consulta cada
-- par de puntos y guarda aquí el total. `ruta_firma` resume las entradas (puntos, viajes y hora):
-- si cambian, el tramo queda "por recalcular".

alter table public.evento_tramos
  add column if not exists km_cargado numeric,
  add column if not exists km_vacio numeric,
  add column if not exists minutos_conduccion integer,
  add column if not exists polilineas jsonb,
  add column if not exists peajes_google jsonb,
  add column if not exists ruta_firma text,
  add column if not exists ruta_at timestamptz,
  add column if not exists ruta_nota text;

-- Lo que la app necesita para rutear: los puntos de cada tramo y la firma esperada.
create or replace function public.fn_datos_ruteo(p_evento_id uuid)
returns table (
  tramo_id uuid, tipo text, viajes integer, ventana_inicio timestamptz,
  base_lat double precision, base_lng double precision,
  deposito_lat double precision, deposito_lng double precision,
  lugar_lat double precision, lugar_lng double precision,
  firma text, ruta_firma text, falta text
)
language sql stable security definer set search_path = public, pg_temp
as $$
  with cam as (
    select d.lat, d.lng from public.vehiculos v join public.depositos d on d.id = v.deposito_base_id
    where v.activo order by (v.tipo = 'propio') desc, v.nombre limit 1
  ), t as (
    select t.*, dep.lat dep_lat, dep.lng dep_lng
    from public.evento_tramos t
    left join public.depositos dep on dep.id = coalesce(t.origen_deposito_id, t.destino_deposito_id)
    where t.evento_id = p_evento_id and t.estado <> 'cancelado' and t.tipo <> 'montaje'
  )
  select t.id, t.tipo, greatest(t.viajes, 1), t.ventana_inicio,
         cam.lat, cam.lng, t.dep_lat, t.dep_lng, t.destino_lat, t.destino_lng,
         md5(concat_ws('|', t.tipo, greatest(t.viajes, 1), cam.lat, cam.lng, t.dep_lat, t.dep_lng, t.destino_lat, t.destino_lng,
                       to_char(t.ventana_inicio at time zone 'America/Bogota', 'YYYY-MM-DD HH24'))),
         t.ruta_firma,
         case when t.destino_lat is null or t.destino_lng is null then 'El lugar del evento no tiene ubicación en el mapa'
              when t.dep_lat is null then 'La bodega o la cocina no tiene ubicación'
              when cam.lat is null then 'Ningún vehículo activo tiene base con ubicación' end
  from t left join cam on true
  where public.has_any_role('{admin,logistica,bodega,comercial}'::public.user_role[])
  order by t.ventana_inicio nulls last;
$$;
revoke execute on function public.fn_datos_ruteo(uuid) from public, anon;
grant execute on function public.fn_datos_ruteo(uuid) to authenticated;

create or replace function public.fn_guardar_ruta_tramo(
  p_tramo_id uuid, p_km_cargado numeric, p_km_vacio numeric, p_minutos integer,
  p_polilineas jsonb, p_peajes jsonb, p_firma text, p_nota text default null
)
returns void
language plpgsql security definer set search_path = public, pg_temp
as $$
begin
  if not public.has_any_role('{admin,logistica,bodega,comercial}'::public.user_role[]) then
    raise exception 'No puedes guardar rutas.' using errcode = '42501';
  end if;
  if p_km_cargado < 0 or p_km_vacio < 0 or p_minutos < 0 then
    raise exception 'Distancias y tiempos no pueden ser negativos.' using errcode = '22023';
  end if;
  update public.evento_tramos
     set km_cargado = round(p_km_cargado, 1), km_vacio = round(p_km_vacio, 1),
         km = round(p_km_cargado + p_km_vacio, 1), minutos_conduccion = p_minutos,
         polilineas = p_polilineas, peajes_google = p_peajes, ruta_firma = p_firma,
         ruta_at = now(), ruta_nota = nullif(trim(p_nota), ''), updated_at = now()
   where id = p_tramo_id;
  if not found then raise exception 'El tramo no existe.' using errcode = '22023'; end if;
end;
$$;
revoke execute on function public.fn_guardar_ruta_tramo(uuid, numeric, numeric, integer, jsonb, jsonb, text, text) from public, anon;
grant execute on function public.fn_guardar_ruta_tramo(uuid, numeric, numeric, integer, jsonb, jsonb, text, text) to authenticated;

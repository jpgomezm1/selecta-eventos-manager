-- F2.4.5 · Peajes por corredor (D2 P7.3). Tabla propia: Google no da las tarifas de Colombia.
-- La app detecta los peajes sobre el trazado de cada pierna del recorrido (con y sin carga) y suma
-- el valor de la categoría del vehículo. Peaje sin valor para esa categoría = "precio por confirmar".
--
-- Fuentes 2026:
--   · Variante Las Palmas, Santa Elena y Túnel de Oriente (Seminario / Sajonia): Decreto Gobernación
--     de Antioquia D 2026070000086 (16-ene-2026), vigente desde el 17-ene-2026. El Túnel de Oriente
--     tiene restringido el paso de vehículos de carga de categoría 3 en adelante.
--   · Copacabana y Palmas (El Retiro): tarifas Devimed 2026 publicadas en prensa (DiariOriente, MiOriente).
--   · Pajarito: prensa (MiOriente). Trapiche, Amagá y Aburrá: solo categoría I (ANI, prensa).
--   · Ubicaciones: casetas de OpenStreetMap (barrier=toll_booth).

create table if not exists public.peajes (
  id uuid primary key default gen_random_uuid(),
  nombre text not null unique,
  corredor text not null,
  grupo text,                         -- casetas que cobran un solo paso (p. ej. las dos del Túnel de Oriente)
  lat double precision,
  lng double precision,
  tarifas jsonb not null default '{}'::jsonb,   -- {"1": 20200, "3": 40200, ...} por categoría
  restringe_carga_desde smallint,     -- categoría desde la que los camiones de carga no pueden pasar
  fuente text,
  vigente_desde date,
  activo boolean not null default true,
  updated_at timestamptz not null default now()
);
alter table public.peajes enable row level security;
drop policy if exists leer on public.peajes;
drop policy if exists escribir on public.peajes;
create policy leer on public.peajes for select using (auth.uid() is not null);
create policy escribir on public.peajes for all
  using (public.has_any_role('{admin,logistica}'::public.user_role[]))
  with check (public.has_any_role('{admin,logistica}'::public.user_role[]));

insert into public.peajes (nombre, corredor, grupo, lat, lng, tarifas, restringe_carga_desde, fuente, vigente_desde)
values
  ('Variante Las Palmas', 'Medellín – Rionegro (Variante Las Palmas)', null, 6.17063, -75.47879,
   '{"1":20200,"2":23400,"3":40200,"4":44300,"5":48800,"6":57900}', null, 'Decreto D 2026070000086', '2026-01-17'),
  ('Túnel de Oriente – Seminario', 'Medellín – Rionegro (Túnel de Oriente)', 'tunel_oriente', 6.22308, -75.53386,
   '{"1":26300,"2":32900,"3":58600,"4":65300,"5":72500,"6":87100}', 3, 'Decreto D 2026070000086', '2026-01-17'),
  ('Túnel de Oriente – Sajonia', 'Medellín – Rionegro (Túnel de Oriente)', 'tunel_oriente', 6.17922, -75.45281,
   '{"1":26300,"2":32900,"3":58600,"4":65300,"5":72500,"6":87100}', 3, 'Decreto D 2026070000086', '2026-01-17'),
  ('Santa Elena', 'Medellín – Santa Elena – Rionegro', null, null, null,
   '{"1":15100,"2":18000,"3":32900,"4":36500,"5":40500,"6":48500}', null, 'Decreto D 2026070000086 · ubicación por confirmar (en traslado)', '2026-01-17'),
  ('Copacabana', 'Autopista Medellín – Bogotá', null, 6.32801, -75.51551,
   '{"1":18500,"3":25700}', null, 'Tarifas Devimed 2026 (prensa)', '2026-01-16'),
  ('Las Palmas – El Retiro', 'Las Palmas – El Retiro', null, 6.15066, -75.53125,
   '{"1":13500,"3":16200,"4":16200}', null, 'Tarifas Devimed 2026 (prensa)', '2026-01-16'),
  ('Pajarito', 'Medellín – San Pedro de los Milagros', null, 6.33175, -75.59942,
   '{"1":12900,"3":17700,"4":22100}', null, 'Prensa (MiOriente) 2026', '2026-01-17'),
  ('Trapiche', 'Autopista Norte (Medellín – Barbosa)', null, 6.39957, -75.43296, '{"1":20300}', null, 'ANI 2026: solo categoría I', '2026-01-16'),
  ('Cabildo', 'Autopista Norte (Medellín – Barbosa)', null, 6.3958, -75.42367, '{}', null, 'Valor por confirmar', null),
  ('El Escobero', 'Envigado – El Retiro', null, 6.1432, -75.5248, '{}', null, 'Valor por confirmar', null),
  ('Aburrá (Túnel de Occidente)', 'Medellín – Santa Fe de Antioquia', null, 6.29318, -75.65110, '{"1":27300}', null, 'Prensa 2026: solo categoría I', '2026-01-16'),
  ('Amagá', 'Medellín – Amagá', null, 6.04695, -75.65989, '{"1":20600}', null, 'ANI 2026: solo categoría I', '2026-01-16'),
  ('Primavera', 'Medellín – Caldas – La Pintada', null, 5.96888, -75.59405, '{}', null, 'Valor por confirmar', null),
  ('Pintada', 'Medellín – La Pintada', null, 5.81225, -75.67931, '{}', null, 'Valor por confirmar', null),
  ('Cocorná', 'Autopista Medellín – Bogotá (Oriente lejano)', null, 6.12458, -75.24301, '{}', null, 'Valor por confirmar', null),
  ('Pandequeso', 'Barbosa – Cisneros', null, 6.52760, -75.39601, '{}', null, 'Valor por confirmar', null)
on conflict (nombre) do nothing;

alter table public.vehiculos add column if not exists categoria_peaje smallint not null default 3 check (categoria_peaje between 1 and 7);

alter table public.evento_tramos
  add column if not exists peajes_valor numeric,
  add column if not exists peajes_detalle jsonb;

create or replace function public.fn_listar_peajes()
returns setof public.peajes language sql stable security definer set search_path = public, pg_temp as $$
  select * from public.peajes where auth.uid() is not null order by activo desc, corredor, nombre;
$$;
revoke execute on function public.fn_listar_peajes() from public, anon;
grant execute on function public.fn_listar_peajes() to authenticated;

-- fn_datos_ruteo devuelve también la categoría de peaje del vehículo.
drop function if exists public.fn_datos_ruteo(uuid);
create function public.fn_datos_ruteo(p_evento_id uuid)
returns table (
  tramo_id uuid, tipo text, viajes integer, ventana_inicio timestamptz,
  base_lat double precision, base_lng double precision,
  deposito_lat double precision, deposito_lng double precision,
  lugar_lat double precision, lugar_lng double precision,
  categoria_peaje smallint, firma text, ruta_firma text, falta text
)
language sql stable security definer set search_path = public, pg_temp
as $$
  with cam as (
    select d.lat, d.lng, v.categoria_peaje from public.vehiculos v join public.depositos d on d.id = v.deposito_base_id
    where v.activo order by (v.tipo = 'propio') desc, v.nombre limit 1
  ), t as (
    select t.*, dep.lat dep_lat, dep.lng dep_lng
    from public.evento_tramos t
    left join public.depositos dep on dep.id = coalesce(t.origen_deposito_id, t.destino_deposito_id)
    where t.evento_id = p_evento_id and t.estado <> 'cancelado' and t.tipo <> 'montaje'
  )
  select t.id, t.tipo, greatest(t.viajes, 1), t.ventana_inicio,
         cam.lat, cam.lng, t.dep_lat, t.dep_lng, t.destino_lat, t.destino_lng, coalesce(cam.categoria_peaje, 3::smallint),
         md5(concat_ws('|', t.tipo, greatest(t.viajes, 1), cam.lat, cam.lng, t.dep_lat, t.dep_lng, t.destino_lat, t.destino_lng,
                       to_char(t.ventana_inicio at time zone 'America/Bogota', 'YYYY-MM-DD HH24'), cam.categoria_peaje,
                       (select max(updated_at) from public.peajes))),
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

-- Guardar ruta con los peajes detectados.
drop function if exists public.fn_guardar_ruta_tramo(uuid, numeric, numeric, integer, jsonb, jsonb, text, text);
create function public.fn_guardar_ruta_tramo(
  p_tramo_id uuid, p_km_cargado numeric, p_km_vacio numeric, p_minutos integer,
  p_polilineas jsonb, p_peajes jsonb, p_firma text, p_nota text default null,
  p_peajes_valor numeric default null, p_peajes_detalle jsonb default null
)
returns void
language plpgsql security definer set search_path = public, pg_temp
as $$
begin
  if not public.has_any_role('{admin,logistica,bodega,comercial}'::public.user_role[]) then
    raise exception 'No puedes guardar rutas.' using errcode = '42501';
  end if;
  if p_km_cargado < 0 or p_km_vacio < 0 or p_minutos < 0 or coalesce(p_peajes_valor, 0) < 0 then
    raise exception 'Distancias, tiempos y peajes no pueden ser negativos.' using errcode = '22023';
  end if;
  update public.evento_tramos
     set km_cargado = round(p_km_cargado, 1), km_vacio = round(p_km_vacio, 1),
         km = round(p_km_cargado + p_km_vacio, 1), minutos_conduccion = p_minutos,
         polilineas = p_polilineas, peajes_google = p_peajes, ruta_firma = p_firma,
         peajes_valor = p_peajes_valor, peajes_detalle = p_peajes_detalle,
         ruta_at = now(), ruta_nota = nullif(trim(p_nota), ''), updated_at = now()
   where id = p_tramo_id;
  if not found then raise exception 'El tramo no existe.' using errcode = '22023'; end if;
end;
$$;
revoke execute on function public.fn_guardar_ruta_tramo(uuid, numeric, numeric, integer, jsonb, jsonb, text, text, numeric, jsonb) from public, anon;
grant execute on function public.fn_guardar_ruta_tramo(uuid, numeric, numeric, integer, jsonb, jsonb, text, text, numeric, jsonb) to authenticated;

create or replace function public.fn_peajes_touch() returns trigger language plpgsql as $$
begin new.updated_at := now(); return new; end; $$;
drop trigger if exists trg_peajes_touch on public.peajes;
create trigger trg_peajes_touch before update on public.peajes for each row execute function public.fn_peajes_touch();

drop function if exists public.fn_listar_vehiculos();
create function public.fn_listar_vehiculos()
returns table (
  id uuid, nombre text, placa text, tipo text, capacidad_m3 numeric, capacidad_kg numeric, factor_llenado numeric,
  costo_km numeric, costo_hora_conductor numeric, costo_hora_desgaste numeric, conductor_id uuid, conductor text,
  deposito_base_id uuid, deposito_base text, dia_pico_placa smallint, apto_alimentos boolean, activo boolean, notas text,
  categoria_peaje smallint
)
language sql stable security definer set search_path = public, pg_temp
as $$
  select v.id, v.nombre, v.placa, v.tipo, v.capacidad_m3, v.capacidad_kg, v.factor_llenado, v.costo_km,
         v.costo_hora_conductor, v.costo_hora_desgaste, v.conductor_id, p.nombre_completo, v.deposito_base_id, d.nombre,
         v.dia_pico_placa, v.apto_alimentos, v.activo, v.notas, v.categoria_peaje
  from public.vehiculos v
  left join public.personal p on p.id = v.conductor_id
  left join public.depositos d on d.id = v.deposito_base_id
  where auth.uid() is not null
  order by v.activo desc, v.nombre;
$$;
revoke execute on function public.fn_listar_vehiculos() from public, anon;
grant execute on function public.fn_listar_vehiculos() to authenticated;

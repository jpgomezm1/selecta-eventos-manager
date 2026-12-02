-- F3.1.1 / F3.1.2 · Datos del optimizador de rutas propio (decisión de JP, 2026-12-01: optimizador en
-- la app en vez de Google Route Optimization). La app reparte los tramos de la semana entre los
-- camiones (src/lib/optimizador.ts); aquí van los datos, los parámetros y la caché de tiempos.

insert into public.parametros (clave, valor, alcance, area, descripcion, unidad, valor_por_defecto)
select v.clave, v.valor::jsonb, 'global', 'Transporte', v.descripcion, v.unidad, v.valor::jsonb
from (values
  ('transporte_jornada_inicio', '5', 'Hora desde la que un camión puede salir de su base', 'h'),
  ('transporte_jornada_max_horas', '12', 'Horas de jornada del conductor antes de avisar', 'h'),
  ('transporte_max_minutos_alimentos', '120', 'Minutos máximos de la comida en el camión (de la cocina al lugar)', 'min'),
  ('transporte_factor_costo_apoyo', '1.5', 'Cuánto más cuesta un vehículo de apoyo alquilado frente a uno propio', 'factor')
) v(clave, valor, descripcion, unidad)
where not exists (select 1 from public.parametros p where p.clave = v.clave and p.alcance = 'global');

-- Caché de tiempos entre dos puntos (Google Routes, sin tráfico): la planeación semanal consulta
-- muchos pares y casi siempre son los mismos (bodega, cocina y los lugares de la semana).
create table if not exists public.rutas_cache (
  origen text not null,     -- "lat,lng" con 5 decimales
  destino text not null,
  km numeric not null,
  minutos numeric not null,
  fuente text not null default 'google',
  updated_at timestamptz not null default now(),
  primary key (origen, destino)
);
alter table public.rutas_cache enable row level security;
drop policy if exists leer on public.rutas_cache;
drop policy if exists escribir on public.rutas_cache;
create policy leer on public.rutas_cache for select using (auth.uid() is not null);
create policy escribir on public.rutas_cache for insert
  with check (public.has_any_role('{admin,logistica,bodega,comercial}'::public.user_role[]));
create policy actualizar on public.rutas_cache for update
  using (public.has_any_role('{admin,logistica,bodega,comercial}'::public.user_role[]));

-- Tramos que hay que mover en un rango de días (los de moto, mensajería y montaje no van en camión).
create or replace function public.fn_tramos_semana(p_desde date, p_hasta date)
returns table (
  tramo_id uuid, evento_id uuid, evento text, tipo text, estado text,
  origen text, destino text, origen_lat double precision, origen_lng double precision,
  destino_lat double precision, destino_lng double precision,
  ventana_inicio timestamptz, ventana_fin timestamptz, volumen_m3 numeric, peso_kg numeric,
  embalajes integer, viajes integer, vehiculo_id uuid
)
language sql stable security definer set search_path = public, pg_temp as $$
  select t.id, t.evento_id, e.nombre_evento, t.tipo, t.estado, t.origen, t.destino,
         case when t.tipo = 'recogida' then t.destino_lat else d.lat end,
         case when t.tipo = 'recogida' then t.destino_lng else d.lng end,
         case when t.tipo = 'recogida' then d.lat else t.destino_lat end,
         case when t.tipo = 'recogida' then d.lng else t.destino_lng end,
         t.ventana_inicio, t.ventana_fin, t.volumen_m3, t.peso_kg, t.embalajes, greatest(t.viajes, 1), t.vehiculo_id
  from public.evento_tramos t
  join public.eventos e on e.id = t.evento_id
  left join public.depositos d on d.id = coalesce(t.origen_deposito_id, t.destino_deposito_id)
  where t.estado in ('pendiente', 'programado')
    and t.tipo in ('entrega_bodega', 'entrega_cocina', 'recogida', 'urgente')
    and e.estado <> 'cancelado'
    and (t.ventana_inicio at time zone 'America/Bogota')::date between p_desde and p_hasta + 1
    and public.has_any_role('{admin,logistica,bodega}'::public.user_role[])
  order by t.ventana_inicio;
$$;
revoke execute on function public.fn_tramos_semana(date, date) from public, anon;
grant execute on function public.fn_tramos_semana(date, date) to authenticated;

-- Flota con su base (coordenadas) y los parámetros de planeación.
create or replace function public.fn_flota_ruteo()
returns jsonb language sql stable security definer set search_path = public, pg_temp as $$
  select jsonb_build_object(
    'vehiculos', coalesce((select jsonb_agg(jsonb_build_object(
        'id', v.id, 'nombre', v.nombre, 'tipo', v.tipo, 'placa', v.placa,
        'capacidad_m3', v.capacidad_m3 * v.factor_llenado, 'capacidad_kg', v.capacidad_kg,
        'costo_km', v.costo_km, 'costo_hora', v.costo_hora_conductor + v.costo_hora_desgaste
                                              + public.fn_param_num('transporte_auxiliares', 2) * public.fn_param_num('transporte_costo_hora_auxiliar', 8718),
        'dia_pico_placa', v.dia_pico_placa, 'apto_alimentos', v.apto_alimentos,
        'base_lat', d.lat, 'base_lng', d.lng) order by v.nombre)
      from public.vehiculos v left join public.depositos d on d.id = v.deposito_base_id where v.activo), '[]'::jsonb),
    'jornada_inicio', public.fn_param_num('transporte_jornada_inicio', 5),
    'jornada_max_horas', public.fn_param_num('transporte_jornada_max_horas', 12),
    'max_minutos_alimentos', public.fn_param_num('transporte_max_minutos_alimentos', 120),
    'factor_costo_apoyo', public.fn_param_num('transporte_factor_costo_apoyo', 1.5),
    'min_embalaje', public.fn_param_num('transporte_min_cargue_embalaje', 1),
    'auxiliares', public.fn_param_num('transporte_auxiliares', 2),
    'espera_horas', public.fn_param_num('transporte_espera_horas', 0.5))
  where public.has_any_role('{admin,logistica,bodega}'::public.user_role[]);
$$;
revoke execute on function public.fn_flota_ruteo() from public, anon;
grant execute on function public.fn_flota_ruteo() to authenticated;

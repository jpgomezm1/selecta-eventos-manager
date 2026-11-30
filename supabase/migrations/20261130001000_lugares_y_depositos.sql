-- Lugares con coordenadas y restricciones, y depósitos (backlog F0.6.2, F0.6.5).
-- Las coordenadas se llenan con el proxy de Google (F0.6.1) cuando JP entregue
-- la llave; mientras tanto las columnas quedan listas y vacías.

-- ── 1. Lugares (F0.6.2) ────────────────────────────────────────────────────
alter table public.lugares_catalogo
  add column if not exists lat double precision,
  add column if not exists lng double precision,
  add column if not exists place_id text,
  add column if not exists direccion_normalizada text,
  add column if not exists horario_cargue jsonb,          -- {"lun": ["06:00","10:00"], …} o {"sin_restriccion": true}
  add column if not exists acceso_camion text,            -- 'libre' | 'restringido' | 'solo_pequeno' + notas
  add column if not exists tiene_cocina boolean,
  add column if not exists notas_logistica text;

alter table public.cotizacion_lugares
  add column if not exists lat double precision,
  add column if not exists lng double precision,
  add column if not exists place_id text,
  add column if not exists direccion_normalizada text,
  add column if not exists horario_cargue jsonb,
  add column if not exists acceso_camion text,
  add column if not exists tiene_cocina boolean,
  add column if not exists notas_logistica text;

-- ── 2. Depósitos (F0.6.5): puntos de origen del ruteo ──────────────────────
create table if not exists public.depositos (
  id uuid primary key default gen_random_uuid(),
  nombre text not null unique,
  tipo text not null check (tipo in ('cocina', 'bodega')),
  direccion text,
  lat double precision,
  lng double precision,
  horario jsonb,
  es_base_camiones boolean not null default false,
  notas text,
  created_at timestamptz not null default now()
);
alter table public.depositos enable row level security;
drop policy if exists leer on public.depositos;
create policy leer on public.depositos for select to authenticated using (true);
drop policy if exists "admin y logística editan" on public.depositos;
create policy "admin y logística editan" on public.depositos for all to authenticated
  using (public.has_any_role('{admin,logistica}'::public.user_role[]))
  with check (public.has_any_role('{admin,logistica}'::public.user_role[]));

insert into public.depositos (nombre, tipo, direccion, es_base_camiones, notas) values
  ('Cocina', 'cocina', 'Calle 10A #41-18, Medellín', true,
   'Producción: sale de aquí todo lo de alimentos y equipo de cocina. Los camiones duermen aquí (2b §22).'),
  ('Bodega', 'bodega', null, false,
   'Junto al aeropuerto José María Córdova, Rionegro. Dirección exacta pendiente para geocodificar (2b §21).')
on conflict (nombre) do nothing;

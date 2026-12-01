-- F2.4.1 · Vehículos. Flota propia de 2 camiones medianos con conductor fijo (2b §2). Todos los
-- valores son supuestos por defecto, editables: 14 m³, 3.000 kg, llenado 85 %, $456/km,
-- conductor $11.038/h + desgaste $6.700/h (Excel de tarifas del cliente). Base: la cocina de Medellín.

create table if not exists public.vehiculos (
  id uuid primary key default gen_random_uuid(),
  nombre text not null,
  placa text,
  tipo text not null default 'propio' check (tipo in ('propio', 'apoyo')),
  capacidad_m3 numeric not null default 14 check (capacidad_m3 > 0),
  capacidad_kg numeric not null default 3000 check (capacidad_kg > 0),
  factor_llenado numeric not null default 0.85 check (factor_llenado > 0 and factor_llenado <= 1),
  costo_km numeric not null default 456 check (costo_km >= 0),
  costo_hora_conductor numeric not null default 11038 check (costo_hora_conductor >= 0),
  costo_hora_desgaste numeric not null default 6700 check (costo_hora_desgaste >= 0),
  conductor_id uuid references public.personal(id) on delete set null,
  deposito_base_id uuid references public.depositos(id) on delete set null,
  dia_pico_placa smallint check (dia_pico_placa between 1 and 5),   -- 1 = lunes … 5 = viernes
  apto_alimentos boolean not null default true,
  activo boolean not null default true,
  notas text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create unique index if not exists vehiculos_placa_uk on public.vehiculos (upper(placa)) where placa is not null;

alter table public.vehiculos enable row level security;
drop policy if exists leer on public.vehiculos;
drop policy if exists escribir on public.vehiculos;
create policy leer on public.vehiculos for select using (auth.uid() is not null);
create policy escribir on public.vehiculos for all
  using (public.has_any_role('{admin,logistica}'::public.user_role[]))
  with check (public.has_any_role('{admin,logistica}'::public.user_role[]));

create or replace function public.fn_vehiculos_touch() returns trigger language plpgsql as $$
begin new.updated_at := now(); return new; end; $$;
drop trigger if exists trg_vehiculos_touch on public.vehiculos;
create trigger trg_vehiculos_touch before update on public.vehiculos
  for each row execute function public.fn_vehiculos_touch();

insert into public.vehiculos (nombre, tipo, deposito_base_id, notas)
select v.nombre, 'propio', (select id from public.depositos where tipo = 'cocina' order by created_at limit 1),
       'Valores por defecto (2b §2): confirmar placa, pico y placa y capacidad real'
from (values ('Camión 1'), ('Camión 2')) v(nombre)
where not exists (select 1 from public.vehiculos);

-- Lo que comparten los vehículos y se usa en el cálculo del tramo (F2.4.6).
insert into public.parametros (clave, valor, alcance, area, descripcion, unidad, valor_por_defecto)
select 'transporte_costo_hora_auxiliar', '8718'::jsonb, 'global', 'Transporte',
       'Costo por hora de cada auxiliar de cargue', 'COP/h', '8718'::jsonb
where not exists (select 1 from public.parametros where clave = 'transporte_costo_hora_auxiliar' and alcance = 'global');
insert into public.parametros (clave, valor, alcance, area, descripcion, unidad, valor_por_defecto)
select 'transporte_recargo_mano_obra', '1.25'::jsonb, 'global', 'Transporte',
       'Factor sobre la mano de obra en horario nocturno, domingo o festivo', 'factor', '1.25'::jsonb
where not exists (select 1 from public.parametros where clave = 'transporte_recargo_mano_obra' and alcance = 'global');

create or replace function public.fn_listar_vehiculos()
returns table (
  id uuid, nombre text, placa text, tipo text, capacidad_m3 numeric, capacidad_kg numeric, factor_llenado numeric,
  costo_km numeric, costo_hora_conductor numeric, costo_hora_desgaste numeric, conductor_id uuid, conductor text,
  deposito_base_id uuid, deposito_base text, dia_pico_placa smallint, apto_alimentos boolean, activo boolean, notas text
)
language sql stable security definer set search_path = public, pg_temp
as $$
  select v.id, v.nombre, v.placa, v.tipo, v.capacidad_m3, v.capacidad_kg, v.factor_llenado, v.costo_km,
         v.costo_hora_conductor, v.costo_hora_desgaste, v.conductor_id, p.nombre_completo, v.deposito_base_id, d.nombre,
         v.dia_pico_placa, v.apto_alimentos, v.activo, v.notas
  from public.vehiculos v
  left join public.personal p on p.id = v.conductor_id
  left join public.depositos d on d.id = v.deposito_base_id
  where auth.uid() is not null
  order by v.activo desc, v.nombre;
$$;
revoke execute on function public.fn_listar_vehiculos() from public, anon;
grant execute on function public.fn_listar_vehiculos() to authenticated;

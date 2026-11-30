-- El comercial como usuario, no como texto (backlog F0.3.5).
--
-- `cotizaciones.comercial_encargado` (texto) se queda como nombre visible;
-- `comercial_id` apunta al usuario. Un trigger resuelve el id a partir del
-- nombre del perfil, así la creación de cotizaciones (RPC) no cambia y los
-- textos viejos se migran solos cuando coinciden.

-- ── 1. Perfil: nombre y teléfono de cada usuario ───────────────────────────
create table if not exists public.perfiles (
  user_id uuid primary key references auth.users(id) on delete cascade,
  nombre text not null check (length(trim(nombre)) > 0),
  telefono text,
  updated_at timestamptz not null default now()
);
create unique index if not exists perfiles_nombre_unico on public.perfiles (lower(trim(nombre)));
alter table public.perfiles enable row level security;

drop policy if exists leer on public.perfiles;
create policy leer on public.perfiles for select to authenticated using (true);
drop policy if exists "admin o el propio" on public.perfiles;
create policy "admin o el propio" on public.perfiles for all to authenticated
  using (public.has_role('admin') or user_id = auth.uid())
  with check (public.has_role('admin') or user_id = auth.uid());

-- ── 2. Comercial de la cotización ──────────────────────────────────────────
alter table public.cotizaciones
  add column if not exists comercial_id uuid references auth.users(id) on delete set null;
create index if not exists cotizaciones_comercial_id_idx on public.cotizaciones (comercial_id);

create or replace function public.trg_cotizacion_resolver_comercial()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if new.comercial_encargado is not null
     and (tg_op = 'INSERT' or new.comercial_encargado is distinct from old.comercial_encargado or new.comercial_id is null) then
    select p.user_id into new.comercial_id
    from public.perfiles p
    where lower(trim(p.nombre)) = lower(trim(new.comercial_encargado));
  end if;
  return new;
end;
$$;
revoke execute on function public.trg_cotizacion_resolver_comercial() from public, anon;

drop trigger if exists cotizacion_resolver_comercial on public.cotizaciones;
create trigger cotizacion_resolver_comercial
  before insert or update of comercial_encargado, comercial_id on public.cotizaciones
  for each row execute function public.trg_cotizacion_resolver_comercial();

-- ── 3. Lista de comerciales para el selector ───────────────────────────────
create or replace function public.fn_comerciales()
returns table (user_id uuid, nombre text, telefono text)
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select p.user_id, p.nombre, p.telefono
  from public.perfiles p
  where exists (
    select 1 from public.user_roles r
    where r.user_id = p.user_id and r.role in ('comercial', 'admin')
  )
  order by p.nombre;
$$;
revoke execute on function public.fn_comerciales() from public, anon;
grant execute on function public.fn_comerciales() to authenticated;

-- Listas de precios (backlog F1.1.5, 2b §9).
-- Lista base = el portafolio (precios del catálogo). Las listas derivadas
-- tienen un % de descuento general y/o precios especiales por ítem, con
-- vigencia. El cliente tiene una lista asignada y el cotizador la aplica.
-- Crear o cambiar listas es acción de aprobadora (o administración).

create table if not exists public.listas_precio (
  id uuid primary key default gen_random_uuid(),
  nombre text not null unique,
  pct_descuento numeric not null default 0 check (pct_descuento >= 0 and pct_descuento < 100),
  vigente_desde date not null default current_date,
  vigente_hasta date,
  activa boolean not null default true,
  notas text,
  creado_por uuid references auth.users(id) on delete set null default auth.uid(),
  created_at timestamptz not null default now(),
  constraint listas_precio_vigencia_ok check (vigente_hasta is null or vigente_hasta >= vigente_desde)
);

create table if not exists public.lista_precio_items (
  lista_id uuid not null references public.listas_precio(id) on delete cascade,
  item_tipo text not null check (item_tipo in ('plato', 'personal', 'menaje', 'transporte')),
  item_id uuid not null,
  precio numeric not null check (precio >= 0),
  primary key (lista_id, item_tipo, item_id)
);

alter table public.clientes
  add column if not exists lista_precio_id uuid references public.listas_precio(id) on delete set null;

alter table public.listas_precio enable row level security;
alter table public.lista_precio_items enable row level security;
drop policy if exists leer on public.listas_precio;
create policy leer on public.listas_precio for select to authenticated using (auth.uid() is not null);
drop policy if exists leer on public.lista_precio_items;
create policy leer on public.lista_precio_items for select to authenticated using (auth.uid() is not null);
drop policy if exists "aprobadoras gestionan" on public.listas_precio;
create policy "aprobadoras gestionan" on public.listas_precio for all to authenticated
  using (public.has_role('admin') or public.has_permiso('aprobador'))
  with check (public.has_role('admin') or public.has_permiso('aprobador'));
drop policy if exists "aprobadoras gestionan" on public.lista_precio_items;
create policy "aprobadoras gestionan" on public.lista_precio_items for all to authenticated
  using (public.has_role('admin') or public.has_permiso('aprobador'))
  with check (public.has_role('admin') or public.has_permiso('aprobador'));

-- Precio de un ítem para un cliente: especial de su lista vigente; si no, el
-- precio base menos el % de la lista; si no tiene lista vigente, el base.
create or replace function public.fn_precio_para_cliente(p_cliente_id uuid, p_tipo text, p_item_id uuid, p_precio_base numeric)
returns numeric
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select coalesce(
    (select i.precio from public.lista_precio_items i where i.lista_id = l.id and i.item_tipo = p_tipo and i.item_id = p_item_id),
    round(p_precio_base * (1 - l.pct_descuento / 100)),
    p_precio_base
  )
  from (select 1) uno
  left join public.clientes c on c.id = p_cliente_id
  left join public.listas_precio l on l.id = c.lista_precio_id and l.activa
       and l.vigente_desde <= current_date and (l.vigente_hasta is null or l.vigente_hasta >= current_date);
$$;
revoke execute on function public.fn_precio_para_cliente(uuid, text, uuid, numeric) from public, anon;
grant execute on function public.fn_precio_para_cliente(uuid, text, uuid, numeric) to authenticated;

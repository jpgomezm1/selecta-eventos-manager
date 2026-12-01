-- F2.2.1 · Maestro de proveedores. Los textos sueltos de ingrediente_proveedores.proveedor
-- e inventario_movimientos.proveedor pasan a un proveedor_id. Un trigger resuelve el texto
-- contra el maestro (sin distinguir mayúsculas, tildes ni puntuación) y crea el proveedor si
-- no existe, para que las pantallas que aún escriben texto sigan funcionando.
-- "Fuentes de precio" (p. ej. "Estandarización costos 2025") no son proveedores: quedan sin id.

create or replace function public.fn_normalizar_proveedor(p text)
returns text
language sql
immutable
set search_path = public, pg_temp
as $$
  select nullif(regexp_replace(lower(translate(coalesce(p, ''), 'ÁÉÍÓÚÜÑáéíóúüñ', 'AEIOUUNaeiouun')), '[^a-z0-9]', '', 'g'), '');
$$;

create table if not exists public.proveedores (
  id uuid primary key default gen_random_uuid(),
  nombre text not null,
  nombre_norm text generated always as (public.fn_normalizar_proveedor(nombre)) stored,
  nit text,
  canal_pedido text check (canal_pedido in ('web', 'en_persona', 'telefono', 'whatsapp', 'correo', 'entrega')),
  contacto text,
  telefono text,
  correo text,
  condicion_pago text not null default 'contado' check (condicion_pago in ('contado', 'credito')),
  dias_credito int not null default 0 check (dias_credito >= 0),
  dias_entrega int not null default 1 check (dias_entrega >= 0),
  activo boolean not null default true,
  notas text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create unique index if not exists proveedores_nombre_norm_uk on public.proveedores (nombre_norm);
alter table public.proveedores enable row level security;
create policy leer on public.proveedores for select using (auth.uid() is not null);
create policy escribir on public.proveedores for all
  using (public.has_any_role('{admin,compras,finanzas}'::public.user_role[]))
  with check (public.has_any_role('{admin,compras,finanzas}'::public.user_role[]));

insert into public.parametros (clave, valor, alcance, area, descripcion, unidad, valor_por_defecto)
select 'proveedor_fuentes_precio', '["Estandarización costos 2025", "Precios compras 2025", "—"]'::jsonb, 'global', 'Precios',
       'Textos que se usaron como "proveedor" pero son fuentes de precio: no crean proveedor', 'lista', '["Estandarización costos 2025", "Precios compras 2025", "—"]'::jsonb
where not exists (select 1 from public.parametros where clave = 'proveedor_fuentes_precio' and alcance = 'global');

create or replace function public.fn_es_fuente_precio(p text)
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select exists (
    select 1 from jsonb_array_elements_text(coalesce(public.get_parametro('proveedor_fuentes_precio', '{}'::jsonb), '[]'::jsonb)) f
    where public.fn_normalizar_proveedor(f) = public.fn_normalizar_proveedor(p)
  );
$$;

-- Busca o crea. Null si el texto está vacío o es una fuente de precio.
create or replace function public.fn_proveedor_por_nombre(p_nombre text)
returns uuid
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare v_id uuid; v_norm text := public.fn_normalizar_proveedor(p_nombre);
begin
  if v_norm is null or public.fn_es_fuente_precio(p_nombre) then return null; end if;
  select id into v_id from public.proveedores where nombre_norm = v_norm;
  if v_id is null then
    insert into public.proveedores (nombre) values (trim(regexp_replace(p_nombre, '\s+', ' ', 'g')))
    on conflict (nombre_norm) do nothing
    returning id into v_id;
    if v_id is null then select id into v_id from public.proveedores where nombre_norm = v_norm; end if;
  end if;
  return v_id;
end;
$$;
revoke execute on function public.fn_proveedor_por_nombre(text) from public, anon, authenticated;

alter table public.ingrediente_proveedores add column if not exists proveedor_id uuid references public.proveedores(id) on delete set null;
alter table public.inventario_movimientos add column if not exists proveedor_id uuid references public.proveedores(id) on delete set null;
create index if not exists ingrediente_proveedores_proveedor_idx on public.ingrediente_proveedores (proveedor_id);
create index if not exists inventario_movimientos_proveedor_idx on public.inventario_movimientos (proveedor_id);

-- Texto ↔ id: si llega id, el texto toma el nombre del maestro; si llega solo texto, se resuelve.
create or replace function public.trg_resolver_proveedor()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if new.proveedor_id is not null and (tg_op = 'INSERT' or new.proveedor_id is distinct from old.proveedor_id) then
    select nombre into new.proveedor from public.proveedores where id = new.proveedor_id;
  elsif new.proveedor is not null and (tg_op = 'INSERT' or new.proveedor is distinct from old.proveedor) then
    new.proveedor_id := public.fn_proveedor_por_nombre(new.proveedor);
  end if;
  return new;
end;
$$;
drop trigger if exists trg_resolver_proveedor on public.ingrediente_proveedores;
create trigger trg_resolver_proveedor before insert or update of proveedor, proveedor_id on public.ingrediente_proveedores
  for each row execute function public.trg_resolver_proveedor();
drop trigger if exists trg_resolver_proveedor on public.inventario_movimientos;
create trigger trg_resolver_proveedor before insert or update of proveedor, proveedor_id on public.inventario_movimientos
  for each row execute function public.trg_resolver_proveedor();

-- Migrar lo existente. El nombre que queda es la variante más usada.
insert into public.proveedores (nombre)
select distinct on (public.fn_normalizar_proveedor(t.proveedor)) trim(t.proveedor)
from (
  select proveedor from public.ingrediente_proveedores
  union all select proveedor from public.inventario_movimientos
) t
where public.fn_normalizar_proveedor(t.proveedor) is not null and not public.fn_es_fuente_precio(t.proveedor)
group by public.fn_normalizar_proveedor(t.proveedor), trim(t.proveedor)
order by public.fn_normalizar_proveedor(t.proveedor), count(*) desc
on conflict (nombre_norm) do nothing;

update public.ingrediente_proveedores set proveedor_id = public.fn_proveedor_por_nombre(proveedor) where proveedor_id is null and proveedor is not null;
update public.inventario_movimientos set proveedor_id = public.fn_proveedor_por_nombre(proveedor) where proveedor_id is null and proveedor is not null;

-- Fusionar dos proveedores que son el mismo (el origen se elimina).
create or replace function public.fn_fusionar_proveedores(p_origen uuid, p_destino uuid)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if not public.has_any_role('{admin,compras,finanzas}'::public.user_role[]) then
    raise exception 'Solo compras o finanzas fusionan proveedores.' using errcode = '42501';
  end if;
  if p_origen = p_destino then raise exception 'Elige dos proveedores distintos.'; end if;
  if not exists (select 1 from public.proveedores where id = p_destino) then raise exception 'Proveedor destino no encontrado.'; end if;
  update public.ingrediente_proveedores set proveedor_id = p_destino where proveedor_id = p_origen;
  update public.inventario_movimientos set proveedor_id = p_destino where proveedor_id = p_origen;
  update public.proveedores d set
    nit = coalesce(d.nit, o.nit), contacto = coalesce(d.contacto, o.contacto), telefono = coalesce(d.telefono, o.telefono),
    correo = coalesce(d.correo, o.correo), canal_pedido = coalesce(d.canal_pedido, o.canal_pedido),
    notas = nullif(concat_ws(' · ', d.notas, o.notas), ''), updated_at = now()
  from public.proveedores o where d.id = p_destino and o.id = p_origen;
  delete from public.proveedores where id = p_origen;
end;
$$;
revoke execute on function public.fn_fusionar_proveedores(uuid, uuid) from public, anon;
grant execute on function public.fn_fusionar_proveedores(uuid, uuid) to authenticated;

create or replace function public.fn_listar_proveedores()
returns table (id uuid, nombre text, nit text, canal_pedido text, contacto text, telefono text, correo text,
               condicion_pago text, dias_credito int, dias_entrega int, activo boolean, notas text,
               insumos bigint, principal_de bigint, movimientos bigint)
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select p.id, p.nombre, p.nit, p.canal_pedido, p.contacto, p.telefono, p.correo, p.condicion_pago, p.dias_credito, p.dias_entrega,
         p.activo, p.notas,
         (select count(distinct ingrediente_id) from public.ingrediente_proveedores ip where ip.proveedor_id = p.id),
         (select count(*) from public.ingrediente_proveedores ip where ip.proveedor_id = p.id and ip.es_principal),
         (select count(*) from public.inventario_movimientos m where m.proveedor_id = p.id)
  from public.proveedores p
  where auth.uid() is not null
  order by p.activo desc, p.nombre;
$$;
revoke execute on function public.fn_listar_proveedores() from public, anon;
grant execute on function public.fn_listar_proveedores() to authenticated;

-- F2.3.1 · Sub-recetas: un plato usa otra receta (salsa, fondo, masa). El costo y las
-- cantidades se calculan en cadena: si sube la crema, sube la salsa y todos los platos que
-- la usan. La cantidad de una sub-receta se expresa en su unidad de rendimiento
-- (porciones_receta × rendimiento_unidad; p. ej. la salsa rinde 2.000 gr y el plato usa 80).
--
-- Tabla aparte (no columna en plato_ingredientes) y subreceta_id SIN FK: plato_ingredientes
-- se consulta con el embed platos_catalogo(...) y una segunda FK a platos lo volvería
-- ambiguo (PGRST201). La existencia y los ciclos se validan con triggers.

alter table public.platos_catalogo
  add column if not exists es_subreceta boolean not null default false,
  add column if not exists rendimiento_unidad text;

create table if not exists public.plato_subrecetas (
  id uuid primary key default gen_random_uuid(),
  plato_id uuid not null references public.platos_catalogo(id) on delete cascade,
  subreceta_id uuid not null,
  cantidad numeric not null check (cantidad > 0),
  created_at timestamptz not null default now(),
  unique (plato_id, subreceta_id)
);
create index if not exists plato_subrecetas_sub_idx on public.plato_subrecetas (subreceta_id);
alter table public.plato_subrecetas enable row level security;
create policy leer on public.plato_subrecetas for select using (auth.uid() is not null);
create policy escribir on public.plato_subrecetas for all
  using (public.has_any_role('{admin,produccion,compras}'::public.user_role[]))
  with check (public.has_any_role('{admin,produccion,compras}'::public.user_role[]));

-- ¿La receta p_desde usa (directa o indirectamente) a p_buscar?
create or replace function public.fn_receta_contiene(p_desde uuid, p_buscar uuid)
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  with recursive arbol(id, nivel) as (
    select p_desde, 0
    union
    select s.subreceta_id, a.nivel + 1 from arbol a join public.plato_subrecetas s on s.plato_id = a.id where a.nivel < 20
  )
  select exists (select 1 from arbol where id = p_buscar);
$$;

create or replace function public.trg_validar_subreceta()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if new.subreceta_id = new.plato_id then raise exception 'Una receta no puede usarse a sí misma.'; end if;
  if not exists (select 1 from public.platos_catalogo where id = new.subreceta_id) then raise exception 'La sub-receta no existe.'; end if;
  if public.fn_receta_contiene(new.subreceta_id, new.plato_id) then
    raise exception 'Se formaría un ciclo: esa sub-receta ya usa (directa o indirectamente) este plato.';
  end if;
  return new;
end;
$$;
drop trigger if exists trg_validar_subreceta on public.plato_subrecetas;
create trigger trg_validar_subreceta before insert or update on public.plato_subrecetas
  for each row execute function public.trg_validar_subreceta();

-- No borrar una receta que otros platos usan como sub-receta.
create or replace function public.trg_plato_usado_como_subreceta()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare v_usos text;
begin
  select string_agg(p.nombre, ', ') into v_usos
  from public.plato_subrecetas s join public.platos_catalogo p on p.id = s.plato_id where s.subreceta_id = old.id;
  if v_usos is not null then raise exception 'No se puede borrar: la usan como sub-receta %.', v_usos; end if;
  return old;
end;
$$;
drop trigger if exists trg_plato_usado_como_subreceta on public.platos_catalogo;
create trigger trg_plato_usado_como_subreceta before delete on public.platos_catalogo
  for each row execute function public.trg_plato_usado_como_subreceta();

-- Explosión: insumos para p_cantidad unidades del plato (porciones o su unidad de rendimiento).
-- Cada nivel divide por las porciones de su receta (sin porciones se asume 1).
create or replace function public.fn_explotar_plato(p_plato_id uuid, p_cantidad numeric)
returns table (ingrediente_id uuid, cantidad numeric, sin_porciones boolean)
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  with recursive arbol(plato_id, factor, nivel, sin_porc) as (
    select pc.id, p_cantidad / coalesce(nullif(pc.porciones_receta, 0), 1), 0, (pc.porciones_receta is null or pc.porciones_receta = 0)
    from public.platos_catalogo pc where pc.id = p_plato_id
    union all
    select sc.id, a.factor * s.cantidad / coalesce(nullif(sc.porciones_receta, 0), 1), a.nivel + 1,
           a.sin_porc or (sc.porciones_receta is null or sc.porciones_receta = 0)
    from arbol a join public.plato_subrecetas s on s.plato_id = a.plato_id
    join public.platos_catalogo sc on sc.id = s.subreceta_id
    where a.nivel < 10
  )
  select pi.ingrediente_id, sum(pi.cantidad * a.factor), bool_or(a.sin_porc)
  from arbol a join public.plato_ingredientes pi on pi.plato_id = a.plato_id
  group by pi.ingrediente_id;
$$;
revoke execute on function public.fn_explotar_plato(uuid, numeric) from public, anon;
grant execute on function public.fn_explotar_plato(uuid, numeric) to authenticated;

-- Necesidades del evento con sub-recetas (mismas columnas que antes).
create or replace function public.fn_necesidades_evento(p_evento_id uuid)
returns table (ingrediente_id uuid, nombre text, unidad text, cantidad numeric, costo_unitario numeric, proveedor_id uuid, platos_sin_porciones bigint)
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  with req as (
    select rp.plato_id, sum(rp.cantidad) as platos
    from public.evento_requerimiento_platos rp where rp.evento_id = p_evento_id group by rp.plato_id
  ), lineas as (
    select x.ingrediente_id, x.cantidad as cant, x.sin_porciones, r.plato_id
    from req r cross join lateral public.fn_explotar_plato(r.plato_id, r.platos) x
  )
  select i.id, i.nombre, i.unidad, round(sum(l.cant), 3), coalesce(i.costo_por_unidad, 0),
         (select ip.proveedor_id from public.ingrediente_proveedores ip where ip.ingrediente_id = i.id and ip.proveedor_id is not null
          order by ip.es_principal desc, ip.created_at limit 1),
         count(distinct l.plato_id) filter (where l.sin_porciones)
  from lineas l join public.ingredientes_catalogo i on i.id = l.ingrediente_id
  group by i.id, i.nombre, i.unidad, i.costo_por_unidad
  having sum(l.cant) > 0;
$$;

-- Sub-recetas de todos los platos (para el costeo en el navegador), con las porciones del
-- plato que las usa (puede no tener ingredientes propios).
drop function if exists public.fn_listar_plato_subrecetas();
create or replace function public.fn_listar_plato_subrecetas()
returns table (id uuid, plato_id uuid, subreceta_id uuid, cantidad numeric, nombre text, porciones_receta numeric, rendimiento_unidad text, plato_porciones numeric)
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select s.id, s.plato_id, s.subreceta_id, s.cantidad, p.nombre, p.porciones_receta::numeric, p.rendimiento_unidad,
         (select pp.porciones_receta::numeric from public.platos_catalogo pp where pp.id = s.plato_id)
  from public.plato_subrecetas s join public.platos_catalogo p on p.id = s.subreceta_id
  where auth.uid() is not null;
$$;
revoke execute on function public.fn_listar_plato_subrecetas() from public, anon;
grant execute on function public.fn_listar_plato_subrecetas() to authenticated;

-- Guardar las sub-recetas de un plato (reemplaza todas).
create or replace function public.fn_guardar_subrecetas(p_plato_id uuid, p_items jsonb)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if not public.has_any_role('{admin,produccion,compras}'::public.user_role[]) then
    raise exception 'Solo producción o compras editan recetas.' using errcode = '42501';
  end if;
  delete from public.plato_subrecetas where plato_id = p_plato_id;
  insert into public.plato_subrecetas (plato_id, subreceta_id, cantidad)
  select p_plato_id, (x->>'subreceta_id')::uuid, (x->>'cantidad')::numeric
  from jsonb_array_elements(coalesce(p_items, '[]'::jsonb)) x
  where coalesce((x->>'cantidad')::numeric, 0) > 0;
end;
$$;
revoke execute on function public.fn_guardar_subrecetas(uuid, jsonb) from public, anon;
grant execute on function public.fn_guardar_subrecetas(uuid, jsonb) to authenticated;

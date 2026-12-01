-- F2.3.4 · Registro de producción (Lucas): por tanda, la receta escalada precargada; se
-- confirma o corrige la cantidad producida, los insumos usados, la merma y el tiempo.
-- F2.3.5 (rendimiento y merma) y F2.3.6 (descontar inventario) usan estos registros.

create table if not exists public.producciones (
  id uuid primary key default gen_random_uuid(),
  receta_id uuid not null references public.platos_catalogo(id) on delete restrict,
  fecha date not null default (now() at time zone 'America/Bogota')::date,
  cantidad_planeada numeric not null check (cantidad_planeada >= 0),
  cantidad_producida numeric not null check (cantidad_producida >= 0),
  unidad text not null default 'porciones',
  merma numeric not null default 0 check (merma >= 0),     -- en la unidad de la receta
  minutos numeric check (minutos >= 0),
  eventos uuid[] not null default '{}',
  notas text,
  registrado_por uuid default auth.uid(),
  created_at timestamptz not null default now()
);
create index if not exists producciones_fecha_idx on public.producciones (fecha, receta_id);
alter table public.producciones enable row level security;
create policy leer on public.producciones for select
  using (public.has_any_role('{admin,produccion,cocina,compras,finanzas,operaciones}'::public.user_role[]));

create table if not exists public.produccion_insumos (
  id uuid primary key default gen_random_uuid(),
  produccion_id uuid not null references public.producciones(id) on delete cascade,
  ingrediente_id uuid not null references public.ingredientes_catalogo(id) on delete restrict,
  cantidad_teorica numeric not null default 0,
  cantidad_usada numeric not null check (cantidad_usada >= 0),
  unique (produccion_id, ingrediente_id)
);
alter table public.produccion_insumos enable row level security;
create policy leer on public.produccion_insumos for select
  using (public.has_any_role('{admin,produccion,cocina,compras,finanzas,operaciones}'::public.user_role[]));

-- p_insumos: [{ ingrediente_id, cantidad_teorica, cantidad_usada }]
create or replace function public.fn_registrar_produccion(
  p_receta_id uuid, p_fecha date, p_cantidad_planeada numeric, p_cantidad_producida numeric, p_unidad text,
  p_merma numeric, p_minutos numeric, p_insumos jsonb, p_eventos uuid[], p_notas text
)
returns uuid
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare v_id uuid;
begin
  if not public.has_any_role('{admin,produccion,cocina}'::public.user_role[]) then
    raise exception 'Solo cocina registra la producción.' using errcode = '42501';
  end if;
  if not exists (select 1 from public.platos_catalogo where id = p_receta_id) then raise exception 'Receta no encontrada.'; end if;
  if coalesce(p_cantidad_producida, -1) < 0 then raise exception 'Escribe cuánto se produjo.'; end if;
  insert into public.producciones (receta_id, fecha, cantidad_planeada, cantidad_producida, unidad, merma, minutos, eventos, notas)
  values (p_receta_id, coalesce(p_fecha, (now() at time zone 'America/Bogota')::date), coalesce(p_cantidad_planeada, 0), p_cantidad_producida,
          coalesce(nullif(trim(p_unidad), ''), 'porciones'), coalesce(p_merma, 0), p_minutos, coalesce(p_eventos, '{}'), nullif(trim(p_notas), ''))
  returning id into v_id;
  insert into public.produccion_insumos (produccion_id, ingrediente_id, cantidad_teorica, cantidad_usada)
  select v_id, (x->>'ingrediente_id')::uuid, coalesce((x->>'cantidad_teorica')::numeric, 0), (x->>'cantidad_usada')::numeric
  from jsonb_array_elements(coalesce(p_insumos, '[]'::jsonb)) x
  where (x->>'cantidad_usada') is not null and (x->>'cantidad_usada')::numeric >= 0;
  return v_id;
end;
$$;
revoke execute on function public.fn_registrar_produccion(uuid, date, numeric, numeric, text, numeric, numeric, jsonb, uuid[], text) from public, anon;
grant execute on function public.fn_registrar_produccion(uuid, date, numeric, numeric, text, numeric, numeric, jsonb, uuid[], text) to authenticated;

-- Deshacer un registro equivocado (solo el mismo día y si aún no descontó inventario).
create or replace function public.fn_eliminar_produccion(p_id uuid)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if not public.has_any_role('{admin,produccion,cocina}'::public.user_role[]) then
    raise exception 'Solo cocina corrige la producción.' using errcode = '42501';
  end if;
  delete from public.producciones where id = p_id and created_at::date >= (now() at time zone 'America/Bogota')::date - 1;
  if not found then raise exception 'Solo se borra un registro de hoy o de ayer.'; end if;
end;
$$;
revoke execute on function public.fn_eliminar_produccion(uuid) from public, anon;
grant execute on function public.fn_eliminar_produccion(uuid) to authenticated;

-- El plan muestra cuánto ya se produjo de cada receta ese día.
drop function if exists public.fn_plan_produccion(date, date);
create or replace function public.fn_plan_produccion(p_desde date, p_hasta date)
returns table (fecha_produccion date, tipo text, receta_id uuid, nombre text, cantidad numeric, unidad text, nivel int, eventos jsonb, producido numeric)
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  with recursive ev as (
    select e.id, e.nombre_evento, e.fecha_evento, e.numero_invitados,
           e.fecha_evento - public.fn_dias_produccion(e.numero_invitados) as fecha_prod
    from public.eventos e
    where e.estado in ('confirmado', 'congelado', 'en_ejecucion')
  ), base as (
    select ev.fecha_prod, ev.id as evento_id, ev.nombre_evento, ev.fecha_evento, rp.plato_id as receta_id, sum(rp.cantidad)::numeric as cant, 0 as nivel
    from ev join public.evento_requerimiento_platos rp on rp.evento_id = ev.id
    where ev.fecha_prod between p_desde and p_hasta
    group by ev.fecha_prod, ev.id, ev.nombre_evento, ev.fecha_evento, rp.plato_id
  ), arbol as (
    select * from base
    union all
    select a.fecha_prod, a.evento_id, a.nombre_evento, a.fecha_evento, s.subreceta_id,
           a.cant / coalesce(nullif(p.porciones_receta, 0), 1) * s.cantidad, a.nivel + 1
    from arbol a
    join public.platos_catalogo p on p.id = a.receta_id
    join public.plato_subrecetas s on s.plato_id = a.receta_id
    where a.nivel < 10
  )
  select a.fecha_prod,
         case when bool_and(a.nivel = 0) then 'plato' when bool_and(a.nivel > 0) then 'subreceta' else 'ambos' end,
         a.receta_id, pc.nombre, round(sum(a.cant), 2),
         case when bool_and(a.nivel = 0) then 'porciones' else coalesce(pc.rendimiento_unidad, 'porciones') end,
         min(a.nivel),
         jsonb_agg(distinct jsonb_build_object('evento_id', a.evento_id, 'evento', a.nombre_evento, 'fecha', a.fecha_evento)),
         coalesce((select sum(pr.cantidad_producida) from public.producciones pr where pr.receta_id = a.receta_id and pr.fecha = a.fecha_prod), 0)
  from arbol a join public.platos_catalogo pc on pc.id = a.receta_id
  where public.has_any_role('{admin,produccion,compras,cocina,comercial,operaciones}'::public.user_role[])
  group by a.fecha_prod, a.receta_id, pc.nombre, pc.rendimiento_unidad
  order by a.fecha_prod, max(a.nivel) desc, pc.nombre;
$$;
revoke execute on function public.fn_plan_produccion(date, date) from public, anon;
grant execute on function public.fn_plan_produccion(date, date) to authenticated;

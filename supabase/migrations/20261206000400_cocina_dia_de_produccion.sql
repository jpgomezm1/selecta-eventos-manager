-- Día de producción en cocina (3–4 eventos a la vez): que registrar sea rápido y que el
-- inventario cuadre.
--   1. Preparaciones: una salsa, un dip o una base que se guarda en nevera es un insumo con
--      receta (ingredientes_catalogo.receta_id + rinde_receta). Producirla SUMA al stock de
--      la preparación y descuenta sus ingredientes; un plato que la usa la descuenta a ella.
--      El plan la pide en su unidad (g, ml) y muestra cuánto hay en nevera. Lo que rinde se
--      aprende de lo que cocina pesa al registrar.
--   2. Cronómetro: "Empezar" guarda la hora; al registrar, los minutos salen medidos (por el
--      número de personas). Nunca se suponen.
--   3. Mermas: de un insumo (vencido, dañado…) o de un plato terminado, con motivo y costo.
--   4. Consumo interno: el almuerzo del equipo descuenta inventario y queda al costo por
--      descontar de nómina; finanzas lo marca descontado.

-- ── Tipos de movimiento ──────────────────────────────────────────────────────
do $$
declare c text;
begin
  for c in select conname from pg_constraint
           where conrelid = 'public.inventario_movimientos'::regclass and contype = 'c' and pg_get_constraintdef(oid) ilike '%tipo%'
  loop
    execute format('alter table public.inventario_movimientos drop constraint %I', c);
  end loop;
end $$;
alter table public.inventario_movimientos add constraint inventario_movimientos_tipo_check
  check (tipo in ('compra', 'uso', 'ajuste', 'devolucion', 'produccion', 'merma', 'consumo_interno'));

-- Descuenta del stock sin dejarlo negativo y lo anota en el movimiento. Devuelve lo descontado.
create or replace function public._fn_descontar_stock(p_mov uuid, p_ingrediente uuid, p_cantidad numeric)
returns numeric
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare v_stock numeric; v_costo numeric; v_desc numeric;
begin
  if coalesce(p_cantidad, 0) <= 0 then return 0; end if;
  select coalesce(stock_actual, 0), coalesce(costo_por_unidad, 0) into v_stock, v_costo
  from public.ingredientes_catalogo where id = p_ingrediente for update;
  if not found then return 0; end if;
  v_desc := least(p_cantidad, greatest(v_stock, 0));
  if v_desc > 0 then
    update public.ingredientes_catalogo set stock_actual = v_stock - v_desc where id = p_ingrediente;
    insert into public.inventario_mov_items (movimiento_id, ingrediente_id, cantidad, costo_unitario)
    values (p_mov, p_ingrediente, v_desc, v_costo);
  end if;
  return v_desc;
end;
$$;
revoke execute on function public._fn_descontar_stock(uuid, uuid, numeric) from public, anon, authenticated;

-- Devuelve al stock lo de un movimiento y lo borra.
create or replace function public._fn_revertir_movimiento(p_mov uuid, p_signo int default 1)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare it record;
begin
  if p_mov is null then return; end if;
  for it in select ingrediente_id, cantidad from public.inventario_mov_items where movimiento_id = p_mov loop
    update public.ingredientes_catalogo
    set stock_actual = greatest(coalesce(stock_actual, 0) + p_signo * it.cantidad, 0) where id = it.ingrediente_id;
  end loop;
  delete from public.inventario_mov_items where movimiento_id = p_mov;
  delete from public.inventario_movimientos where id = p_mov;
end;
$$;
revoke execute on function public._fn_revertir_movimiento(uuid, int) from public, anon, authenticated;

-- ── 1. Preparaciones ─────────────────────────────────────────────────────────
alter table public.ingredientes_catalogo
  add column if not exists receta_id uuid references public.platos_catalogo(id) on delete set null,
  add column if not exists rinde_receta numeric check (rinde_receta > 0),
  add column if not exists rinde_aprendido boolean not null default false;
create unique index if not exists ingredientes_catalogo_receta_uidx on public.ingredientes_catalogo (receta_id) where receta_id is not null;

-- Costo por unidad de la preparación = costo de una receta completa ÷ lo que rinde.
create or replace function public._fn_costo_preparacion(p_ingrediente uuid)
returns numeric
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select round(public._fn_costo_porcion(i.receta_id) * coalesce(nullif(p.porciones_receta, 0), 1) / i.rinde_receta, 4)
  from public.ingredientes_catalogo i join public.platos_catalogo p on p.id = i.receta_id
  where i.id = p_ingrediente and i.rinde_receta > 0;
$$;
revoke execute on function public._fn_costo_preparacion(uuid) from public, anon, authenticated;

create or replace function public.fn_recalcular_preparaciones()
returns integer
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare v_n int;
begin
  update public.ingredientes_catalogo i set costo_por_unidad = c.costo
  from (select id, public._fn_costo_preparacion(id) costo from public.ingredientes_catalogo where receta_id is not null) c
  where i.id = c.id and c.costo is not null and c.costo is distinct from i.costo_por_unidad;
  get diagnostics v_n = row_count;
  return v_n;
end;
$$;
revoke execute on function public.fn_recalcular_preparaciones() from public, anon, authenticated;

-- Enlazar (o soltar, con p_receta null) una preparación con su receta.
create or replace function public.fn_vincular_preparacion(p_ingrediente uuid, p_receta uuid, p_rinde numeric)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if not public.has_any_role('{admin,produccion}'::public.user_role[]) then
    raise exception 'Solo producción enlaza preparaciones.' using errcode = '42501';
  end if;
  if p_receta is not null then
    if coalesce(p_rinde, 0) <= 0 then raise exception 'Escribe cuánto rinde una receta completa.'; end if;
    if exists (select 1 from public.plato_ingredientes where plato_id = p_receta and ingrediente_id = p_ingrediente) then
      raise exception 'La receta usa este mismo insumo: no puede producirlo.';
    end if;
  end if;
  update public.ingredientes_catalogo
  set receta_id = p_receta, rinde_receta = case when p_receta is null then null else p_rinde end, rinde_aprendido = false
  where id = p_ingrediente;
  if p_receta is not null then
    update public.ingredientes_catalogo set costo_por_unidad = coalesce(public._fn_costo_preparacion(id), costo_por_unidad) where id = p_ingrediente;
  end if;
end;
$$;
revoke execute on function public.fn_vincular_preparacion(uuid, uuid, numeric) from public, anon;
grant execute on function public.fn_vincular_preparacion(uuid, uuid, numeric) to authenticated;

-- ── 2. Cronómetro y registro ─────────────────────────────────────────────────
alter table public.producciones
  add column if not exists personas int check (personas between 1 and 30),
  add column if not exists entrada numeric not null default 0,
  add column if not exists entrada_mov_id uuid;

create table if not exists public.produccion_en_curso (
  id uuid primary key default gen_random_uuid(),
  receta_id uuid not null references public.platos_catalogo(id) on delete cascade,
  fecha date not null,
  unidad text not null,
  personas int not null default 1 check (personas between 1 and 30),
  iniciado_at timestamptz not null default now(),
  iniciado_por uuid default auth.uid(),
  unique (receta_id, fecha, unidad)
);
alter table public.produccion_en_curso enable row level security;
drop policy if exists leer on public.produccion_en_curso;
create policy leer on public.produccion_en_curso for select
  using (public.has_any_role('{admin,produccion,cocina,compras,finanzas,operaciones,bodega_alimentos}'::public.user_role[]));

create or replace function public.fn_iniciar_produccion(p_receta uuid, p_fecha date, p_unidad text, p_personas int default 1)
returns timestamptz
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare v timestamptz;
begin
  if not public.has_any_role('{admin,produccion,cocina}'::public.user_role[]) then
    raise exception 'Solo cocina registra la producción.' using errcode = '42501';
  end if;
  insert into public.produccion_en_curso (receta_id, fecha, unidad, personas)
  values (p_receta, p_fecha, coalesce(nullif(trim(p_unidad), ''), 'porciones'), greatest(coalesce(p_personas, 1), 1))
  on conflict (receta_id, fecha, unidad) do update set personas = excluded.personas
  returning iniciado_at into v;
  return v;
end;
$$;
revoke execute on function public.fn_iniciar_produccion(uuid, date, text, int) from public, anon;
grant execute on function public.fn_iniciar_produccion(uuid, date, text, int) to authenticated;

create or replace function public.fn_cancelar_cronometro(p_receta uuid, p_fecha date, p_unidad text)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if not public.has_any_role('{admin,produccion,cocina}'::public.user_role[]) then
    raise exception 'Solo cocina registra la producción.' using errcode = '42501';
  end if;
  delete from public.produccion_en_curso where receta_id = p_receta and fecha = p_fecha and unidad = p_unidad;
end;
$$;
revoke execute on function public.fn_cancelar_cronometro(uuid, date, text) from public, anon;
grant execute on function public.fn_cancelar_cronometro(uuid, date, text) to authenticated;

-- Si lo producido es una preparación (misma unidad que su insumo), entra al stock.
create or replace function public._fn_entrada_preparacion(p_produccion uuid)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare pr record; ic record; v_mov uuid;
begin
  select * into pr from public.producciones where id = p_produccion;
  if not found or pr.cantidad_producida <= 0 or pr.entrada_mov_id is not null then return; end if;
  select * into ic from public.ingredientes_catalogo where receta_id = pr.receta_id and unidad = pr.unidad;
  if not found then return; end if;
  insert into public.inventario_movimientos (tipo, fecha, estado, notas)
  values ('produccion', pr.fecha, 'confirmado', 'Preparación producida: ' || ic.nombre)
  returning id into v_mov;
  update public.ingredientes_catalogo set stock_actual = coalesce(stock_actual, 0) + pr.cantidad_producida where id = ic.id;
  insert into public.inventario_mov_items (movimiento_id, ingrediente_id, cantidad, costo_unitario)
  values (v_mov, ic.id, pr.cantidad_producida, coalesce(ic.costo_por_unidad, 0));
  update public.producciones set entrada = pr.cantidad_producida, entrada_mov_id = v_mov where id = pr.id;
end;
$$;
revoke execute on function public._fn_entrada_preparacion(uuid) from public, anon, authenticated;

-- Lo que rinde una preparación se aprende de lo que cocina pesó: promedio de las últimas 3 tandas
-- (lo producido ÷ cuántas recetas completas se usaron según los insumos).
create or replace function public._fn_aprender_rinde(p_produccion uuid)
returns numeric
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare pr record; ic record; v_rinde numeric;
begin
  select * into pr from public.producciones where id = p_produccion;
  if not found then return null; end if;
  select * into ic from public.ingredientes_catalogo where receta_id = pr.receta_id and unidad = pr.unidad;
  if not found then return null; end if;
  select avg(m.rinde) into v_rinde from (
    select x.cantidad_producida / (
             select percentile_cont(0.5) within group (order by pi.cantidad_usada / i.cantidad)
             from public.produccion_insumos pi
             join public.plato_ingredientes i on i.plato_id = x.receta_id and i.ingrediente_id = pi.ingrediente_id
             where pi.produccion_id = x.id and pi.cantidad_usada > 0 and i.cantidad > 0
           ) * coalesce(nullif(p.porciones_receta, 0), 1) as rinde
    from public.producciones x join public.platos_catalogo p on p.id = x.receta_id
    where x.receta_id = pr.receta_id and x.unidad = pr.unidad and x.cantidad_producida > 0
    order by x.created_at desc limit 3
  ) m where m.rinde > 0;
  if v_rinde is null or v_rinde <= 0 then return null; end if;
  update public.ingredientes_catalogo set rinde_receta = round(v_rinde, 1), rinde_aprendido = true where id = ic.id;
  update public.ingredientes_catalogo set costo_por_unidad = coalesce(public._fn_costo_preparacion(id), costo_por_unidad) where id = ic.id;
  return v_rinde;
end;
$$;
revoke execute on function public._fn_aprender_rinde(uuid) from public, anon, authenticated;

-- Registrar una tanda: ahora con personas (para los minutos de mano de obra), cierra el
-- cronómetro y, si es una preparación, la suma a la nevera.
drop function if exists public.fn_registrar_produccion(uuid, date, numeric, numeric, text, numeric, numeric, jsonb, uuid[], text);
create or replace function public.fn_registrar_produccion(
  p_receta_id uuid, p_fecha date, p_cantidad_planeada numeric, p_cantidad_producida numeric, p_unidad text,
  p_merma numeric, p_minutos numeric, p_insumos jsonb, p_eventos uuid[], p_notas text, p_personas int default null
)
returns uuid
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare v_id uuid; v_unidad text := coalesce(nullif(trim(p_unidad), ''), 'porciones'); v_fecha date := coalesce(p_fecha, (now() at time zone 'America/Bogota')::date);
begin
  if not public.has_any_role('{admin,produccion,cocina}'::public.user_role[]) then
    raise exception 'Solo cocina registra la producción.' using errcode = '42501';
  end if;
  if not exists (select 1 from public.platos_catalogo where id = p_receta_id) then raise exception 'Receta no encontrada.'; end if;
  if coalesce(p_cantidad_producida, -1) < 0 then raise exception 'Escribe cuánto se produjo.'; end if;
  insert into public.producciones (receta_id, fecha, cantidad_planeada, cantidad_producida, unidad, merma, minutos, personas, eventos, notas)
  values (p_receta_id, v_fecha, coalesce(p_cantidad_planeada, 0), p_cantidad_producida, v_unidad, coalesce(p_merma, 0),
          p_minutos, case when p_minutos is not null then greatest(coalesce(p_personas, 1), 1) end, coalesce(p_eventos, '{}'), nullif(trim(p_notas), ''))
  returning id into v_id;
  insert into public.produccion_insumos (produccion_id, ingrediente_id, cantidad_teorica, cantidad_usada)
  select v_id, (x->>'ingrediente_id')::uuid, coalesce((x->>'cantidad_teorica')::numeric, 0), (x->>'cantidad_usada')::numeric
  from jsonb_array_elements(coalesce(p_insumos, '[]'::jsonb)) x
  where (x->>'cantidad_usada') is not null and (x->>'cantidad_usada')::numeric >= 0;
  perform public.fn_aplicar_consumo_produccion(v_id);
  perform public._fn_entrada_preparacion(v_id);
  perform public._fn_aprender_rinde(v_id);
  perform public.fn_aprender_porciones(v_id);
  delete from public.produccion_en_curso where receta_id = p_receta_id and fecha = v_fecha and unidad = v_unidad;
  return v_id;
end;
$$;
revoke execute on function public.fn_registrar_produccion(uuid, date, numeric, numeric, text, numeric, numeric, jsonb, uuid[], text, int) from public, anon;
grant execute on function public.fn_registrar_produccion(uuid, date, numeric, numeric, text, numeric, numeric, jsonb, uuid[], text, int) to authenticated;

-- Borrar una tanda devuelve lo descontado y saca de la nevera lo que había entrado.
create or replace function public.fn_eliminar_produccion(p_id uuid)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare pr record; it record;
begin
  if not public.has_any_role('{admin,produccion,cocina}'::public.user_role[]) then
    raise exception 'Solo cocina corrige la producción.' using errcode = '42501';
  end if;
  select * into pr from public.producciones where id = p_id and created_at::date >= (now() at time zone 'America/Bogota')::date - 1;
  if not found then raise exception 'Solo se borra un registro de hoy o de ayer.'; end if;
  for it in select * from public.produccion_insumos where produccion_id = p_id and descontado > 0 loop
    update public.ingredientes_catalogo set stock_actual = coalesce(stock_actual, 0) + it.descontado where id = it.ingrediente_id;
  end loop;
  if pr.movimiento_id is not null then
    delete from public.inventario_mov_items where movimiento_id = pr.movimiento_id;
    delete from public.inventario_movimientos where id = pr.movimiento_id;
  end if;
  perform public._fn_revertir_movimiento(pr.entrada_mov_id, -1);
  delete from public.producciones where id = p_id;
end;
$$;

-- Plan: también las preparaciones que piden los platos (en su unidad, con lo que hay en nevera),
-- cuánto rinde una receta completa (para escalar) y el cronómetro si está corriendo.
drop function if exists public.fn_plan_produccion(date, date);
create or replace function public.fn_plan_produccion(p_desde date, p_hasta date)
returns table (fecha_produccion date, tipo text, receta_id uuid, nombre text, cantidad numeric, unidad text, nivel int,
               eventos jsonb, producido numeric, base numeric, en_nevera numeric, iniciado_at timestamptz, personas int)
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
  ), hijos as (
    select s.plato_id as padre, s.subreceta_id as hijo, s.cantidad::numeric as cant,
           coalesce(nullif(p.porciones_receta, 0), 1)::numeric as base, coalesce(p.rendimiento_unidad, 'porciones') as unidad
    from public.plato_subrecetas s join public.platos_catalogo p on p.id = s.subreceta_id
    union all
    select pi.plato_id, ic.receta_id, pi.cantidad::numeric, ic.rinde_receta, ic.unidad
    from public.plato_ingredientes pi join public.ingredientes_catalogo ic on ic.id = pi.ingrediente_id
    where ic.receta_id is not null and ic.rinde_receta > 0 and ic.receta_id <> pi.plato_id
  ), raiz as (
    select ev.fecha_prod, ev.id as evento_id, ev.nombre_evento, ev.fecha_evento, rp.plato_id as receta_id,
           sum(rp.cantidad)::numeric as cant, 0 as nivel,
           coalesce(nullif(max(pc.porciones_receta), 0), 1)::numeric as base, 'porciones'::text as unidad
    from ev join public.evento_requerimiento_platos rp on rp.evento_id = ev.id
    join public.platos_catalogo pc on pc.id = rp.plato_id
    where ev.fecha_prod between p_desde and p_hasta
    group by ev.fecha_prod, ev.id, ev.nombre_evento, ev.fecha_evento, rp.plato_id
  ), arbol as (
    select * from raiz
    union all
    select a.fecha_prod, a.evento_id, a.nombre_evento, a.fecha_evento, h.hijo, a.cant / a.base * h.cant, a.nivel + 1, h.base, h.unidad
    from arbol a join hijos h on h.padre = a.receta_id
    where a.nivel < 10
  )
  select a.fecha_prod,
         case when bool_and(a.nivel = 0) then 'plato' when bool_and(a.nivel > 0) then 'subreceta' else 'ambos' end,
         a.receta_id, pc.nombre, round(sum(a.cant), 2), a.unidad, min(a.nivel),
         jsonb_agg(distinct jsonb_build_object('evento_id', a.evento_id, 'evento', a.nombre_evento, 'fecha', a.fecha_evento)),
         coalesce((select sum(pr.cantidad_producida) from public.producciones pr
                   where pr.receta_id = a.receta_id and pr.fecha = a.fecha_prod and pr.unidad = a.unidad), 0),
         max(a.base),
         (select ic.stock_actual from public.ingredientes_catalogo ic where ic.receta_id = a.receta_id and ic.unidad = a.unidad),
         (select c.iniciado_at from public.produccion_en_curso c where c.receta_id = a.receta_id and c.fecha = a.fecha_prod and c.unidad = a.unidad),
         (select c.personas from public.produccion_en_curso c where c.receta_id = a.receta_id and c.fecha = a.fecha_prod and c.unidad = a.unidad)
  from arbol a join public.platos_catalogo pc on pc.id = a.receta_id
  where public.has_any_role('{admin,produccion,compras,cocina,comercial,operaciones,bodega_alimentos,finanzas}'::public.user_role[])
  group by a.fecha_prod, a.receta_id, pc.nombre, a.unidad
  order by a.fecha_prod, max(a.nivel) desc, pc.nombre;
$$;
revoke execute on function public.fn_plan_produccion(date, date) from public, anon;
grant execute on function public.fn_plan_produccion(date, date) to authenticated;

-- Rendimiento: minutos de mano de obra medidos (minutos × personas) por unidad producida.
drop function if exists public.fn_rendimiento_receta(uuid);
create or replace function public.fn_rendimiento_receta(p_receta_id uuid)
returns table (producciones bigint, rendimiento_pct numeric, merma_pct numeric, minutos_prom numeric,
               ultima date, porciones_aprendidas boolean, consumo_sin_stock bigint, tandas_cronometradas bigint, minutos_mo_por_unidad numeric)
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select count(*),
         round(avg(case when p.cantidad_planeada > 0 then p.cantidad_producida / p.cantidad_planeada * 100 end), 1),
         round(avg(case when p.cantidad_producida + p.merma > 0 then p.merma / (p.cantidad_producida + p.merma) * 100 end), 1),
         round(avg(p.minutos), 0),
         max(p.fecha),
         (select porciones_aprendidas from public.platos_catalogo where id = p_receta_id),
         (select count(*) from public.produccion_insumos pi join public.producciones x on x.id = pi.produccion_id
          where x.receta_id = p_receta_id and pi.descontado < pi.cantidad_usada),
         count(*) filter (where p.minutos is not null and p.cantidad_producida > 0),
         round(sum(p.minutos * coalesce(p.personas, 1)) filter (where p.minutos is not null and p.cantidad_producida > 0)
               / nullif(sum(p.cantidad_producida) filter (where p.minutos is not null and p.cantidad_producida > 0), 0), 2)
  from public.producciones p
  where p.receta_id = p_receta_id and p.unidad = 'porciones' and auth.uid() is not null;
$$;
revoke execute on function public.fn_rendimiento_receta(uuid) from public, anon;
grant execute on function public.fn_rendimiento_receta(uuid) to authenticated;

-- ── 3. Mermas ────────────────────────────────────────────────────────────────
create table if not exists public.mermas (
  id uuid primary key default gen_random_uuid(),
  fecha date not null default (now() at time zone 'America/Bogota')::date,
  ingrediente_id uuid references public.ingredientes_catalogo(id) on delete restrict,
  receta_id uuid references public.platos_catalogo(id) on delete restrict,
  cantidad numeric not null check (cantidad > 0),
  unidad text not null,
  motivo text not null check (motivo in ('vencido', 'danado', 'quemado', 'se_cayo', 'sobrante_evento', 'otro')),
  costo numeric not null default 0,
  descontado numeric not null default 0,
  evento_id uuid references public.eventos(id) on delete set null,
  movimiento_id uuid,
  notas text,
  registrado_por uuid default auth.uid(),
  created_at timestamptz not null default now(),
  check (num_nonnulls(ingrediente_id, receta_id) = 1)
);
create index if not exists mermas_fecha_idx on public.mermas (fecha);
alter table public.mermas enable row level security;
drop policy if exists leer on public.mermas;
create policy leer on public.mermas for select
  using (public.has_any_role('{admin,produccion,cocina,compras,finanzas,bodega_alimentos}'::public.user_role[]));

create or replace function public.fn_registrar_merma(
  p_ingrediente uuid, p_receta uuid, p_cantidad numeric, p_motivo text, p_notas text default null, p_evento uuid default null
)
returns uuid
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare v_id uuid; v_mov uuid; v_unidad text; v_costo numeric; v_desc numeric := 0; v_nombre text;
begin
  if not public.has_any_role('{admin,produccion,cocina,bodega_alimentos}'::public.user_role[]) then
    raise exception 'Sin permiso para registrar mermas.' using errcode = '42501';
  end if;
  if num_nonnulls(p_ingrediente, p_receta) <> 1 then raise exception 'Elige el insumo o el plato.'; end if;
  if coalesce(p_cantidad, 0) <= 0 then raise exception 'Escribe la cantidad.'; end if;
  if p_motivo = 'otro' and nullif(trim(p_notas), '') is null then raise exception 'Cuenta qué pasó en la nota.'; end if;
  if p_ingrediente is not null then
    select unidad, coalesce(costo_por_unidad, 0) * p_cantidad, nombre into v_unidad, v_costo, v_nombre
    from public.ingredientes_catalogo where id = p_ingrediente;
    if v_unidad is null then raise exception 'Insumo no encontrado.'; end if;
    insert into public.inventario_movimientos (tipo, fecha, estado, evento_id, notas)
    values ('merma', (now() at time zone 'America/Bogota')::date, 'confirmado', p_evento, 'Merma: ' || v_nombre)
    returning id into v_mov;
    v_desc := public._fn_descontar_stock(v_mov, p_ingrediente, p_cantidad);
    if v_desc = 0 then delete from public.inventario_movimientos where id = v_mov; v_mov := null; end if;
  else
    select 'porciones', public._fn_costo_porcion(id) * p_cantidad into v_unidad, v_costo from public.platos_catalogo where id = p_receta;
    if v_unidad is null then raise exception 'Plato no encontrado.'; end if;
  end if;
  insert into public.mermas (ingrediente_id, receta_id, cantidad, unidad, motivo, costo, descontado, evento_id, movimiento_id, notas)
  values (p_ingrediente, p_receta, p_cantidad, v_unidad, p_motivo, round(v_costo), v_desc, p_evento, v_mov, nullif(trim(p_notas), ''))
  returning id into v_id;
  return v_id;
end;
$$;
revoke execute on function public.fn_registrar_merma(uuid, uuid, numeric, text, text, uuid) from public, anon;
grant execute on function public.fn_registrar_merma(uuid, uuid, numeric, text, text, uuid) to authenticated;

-- ── 4. Consumo interno (almuerzos del equipo, al costo, por descontar de nómina) ─
create table if not exists public.consumos_internos (
  id uuid primary key default gen_random_uuid(),
  fecha date not null default (now() at time zone 'America/Bogota')::date,
  personal_id uuid references public.personal(id) on delete set null,
  persona text not null,
  receta_id uuid references public.platos_catalogo(id) on delete restrict,
  ingrediente_id uuid references public.ingredientes_catalogo(id) on delete restrict,
  cantidad numeric not null check (cantidad > 0),
  unidad text not null,
  costo numeric not null default 0,
  estado text not null default 'por_descontar' check (estado in ('por_descontar', 'descontado')),
  descontado_at timestamptz,
  descontado_por uuid,
  movimiento_id uuid,
  notas text,
  registrado_por uuid default auth.uid(),
  created_at timestamptz not null default now(),
  check (num_nonnulls(receta_id, ingrediente_id) = 1)
);
create index if not exists consumos_internos_fecha_idx on public.consumos_internos (fecha);
alter table public.consumos_internos enable row level security;
drop policy if exists leer on public.consumos_internos;
create policy leer on public.consumos_internos for select
  using (public.has_any_role('{admin,produccion,cocina,finanzas}'::public.user_role[]));

create or replace function public.fn_registrar_consumo_interno(
  p_personal uuid, p_persona text, p_receta uuid, p_ingrediente uuid, p_cantidad numeric, p_notas text default null
)
returns uuid
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare v_id uuid; v_mov uuid; v_persona text; v_unidad text; v_costo numeric; v_que text; x record;
begin
  if not public.has_any_role('{admin,produccion,cocina}'::public.user_role[]) then
    raise exception 'Solo cocina registra los almuerzos.' using errcode = '42501';
  end if;
  if num_nonnulls(p_receta, p_ingrediente) <> 1 then raise exception 'Elige el plato o el producto.'; end if;
  if coalesce(p_cantidad, 0) <= 0 then raise exception 'Escribe la cantidad.'; end if;
  v_persona := coalesce((select nombre_completo from public.personal where id = p_personal), nullif(trim(p_persona), ''));
  if v_persona is null then raise exception 'Escribe para quién es.'; end if;

  if p_receta is not null then
    select nombre, 'porciones', public._fn_costo_porcion(id) * p_cantidad into v_que, v_unidad, v_costo from public.platos_catalogo where id = p_receta;
  else
    select nombre, unidad, coalesce(costo_por_unidad, 0) * p_cantidad into v_que, v_unidad, v_costo from public.ingredientes_catalogo where id = p_ingrediente;
  end if;
  if v_que is null then raise exception 'No se encontró lo que se consumió.'; end if;

  insert into public.inventario_movimientos (tipo, fecha, estado, notas)
  values ('consumo_interno', (now() at time zone 'America/Bogota')::date, 'confirmado', 'Consumo interno: ' || v_persona || ' · ' || v_que)
  returning id into v_mov;
  if p_receta is not null then
    for x in select ingrediente_id, cantidad from public.fn_explotar_plato(p_receta, p_cantidad) loop
      perform public._fn_descontar_stock(v_mov, x.ingrediente_id, x.cantidad);
    end loop;
  else
    perform public._fn_descontar_stock(v_mov, p_ingrediente, p_cantidad);
  end if;
  if not exists (select 1 from public.inventario_mov_items where movimiento_id = v_mov) then
    delete from public.inventario_movimientos where id = v_mov; v_mov := null;
  end if;

  insert into public.consumos_internos (personal_id, persona, receta_id, ingrediente_id, cantidad, unidad, costo, movimiento_id, notas)
  values (p_personal, v_persona, p_receta, p_ingrediente, p_cantidad, v_unidad, round(v_costo), v_mov, nullif(trim(p_notas), ''))
  returning id into v_id;
  return v_id;
end;
$$;
revoke execute on function public.fn_registrar_consumo_interno(uuid, text, uuid, uuid, numeric, text) from public, anon;
grant execute on function public.fn_registrar_consumo_interno(uuid, text, uuid, uuid, numeric, text) to authenticated;

-- Deshacer una merma o un consumo equivocado (de hoy o de ayer; un consumo ya descontado no).
create or replace function public.fn_eliminar_registro_cocina(p_tipo text, p_id uuid)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare v_mov uuid; v_creado timestamptz; v_estado text;
begin
  if not public.has_any_role('{admin,produccion,cocina,bodega_alimentos}'::public.user_role[]) then
    raise exception 'Sin permiso.' using errcode = '42501';
  end if;
  if p_tipo = 'merma' then
    select movimiento_id, created_at into v_mov, v_creado from public.mermas where id = p_id;
  elsif p_tipo = 'consumo' then
    select movimiento_id, created_at, estado into v_mov, v_creado, v_estado from public.consumos_internos where id = p_id;
    if v_estado = 'descontado' then raise exception 'Ya se descontó de nómina: no se puede borrar.'; end if;
  else
    raise exception 'Tipo desconocido.';
  end if;
  if v_creado is null then raise exception 'No existe ese registro.'; end if;
  if v_creado::date < (now() at time zone 'America/Bogota')::date - 1 then raise exception 'Solo se borra un registro de hoy o de ayer.'; end if;
  perform public._fn_revertir_movimiento(v_mov, 1);
  if p_tipo = 'merma' then delete from public.mermas where id = p_id; else delete from public.consumos_internos where id = p_id; end if;
end;
$$;
revoke execute on function public.fn_eliminar_registro_cocina(text, uuid) from public, anon;
grant execute on function public.fn_eliminar_registro_cocina(text, uuid) to authenticated;

-- Lo registrado en cocina en un rango: mermas y consumos internos, juntos.
create or replace function public.fn_registros_cocina(p_desde date, p_hasta date)
returns table (tipo text, id uuid, fecha date, created_at timestamptz, que text, cantidad numeric, unidad text, costo numeric,
               detalle text, persona text, estado text, sin_stock boolean)
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select 'merma', m.id, m.fecha, m.created_at, coalesce(i.nombre, p.nombre), m.cantidad, m.unidad, m.costo,
         m.motivo, null::text, null::text, m.ingrediente_id is not null and m.descontado < m.cantidad
  from public.mermas m left join public.ingredientes_catalogo i on i.id = m.ingrediente_id left join public.platos_catalogo p on p.id = m.receta_id
  where m.fecha between p_desde and p_hasta
    and public.has_any_role('{admin,produccion,cocina,compras,finanzas,bodega_alimentos}'::public.user_role[])
  union all
  select 'consumo', c.id, c.fecha, c.created_at, coalesce(p.nombre, i.nombre), c.cantidad, c.unidad, c.costo,
         c.notas, c.persona, c.estado, false
  from public.consumos_internos c left join public.platos_catalogo p on p.id = c.receta_id left join public.ingredientes_catalogo i on i.id = c.ingrediente_id
  where c.fecha between p_desde and p_hasta
    and public.has_any_role('{admin,produccion,cocina,finanzas}'::public.user_role[])
  order by 4 desc;
$$;
revoke execute on function public.fn_registros_cocina(date, date) from public, anon;
grant execute on function public.fn_registros_cocina(date, date) to authenticated;

-- Para nómina: lo consumido por persona en el rango.
create or replace function public.fn_consumos_por_persona(p_desde date, p_hasta date)
returns table (persona text, personal_id uuid, consumos bigint, costo numeric, por_descontar numeric)
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select c.persona, max(c.personal_id::text)::uuid, count(*), sum(c.costo), coalesce(sum(c.costo) filter (where c.estado = 'por_descontar'), 0)
  from public.consumos_internos c
  where c.fecha between p_desde and p_hasta
    and public.has_any_role('{admin,produccion,cocina,finanzas}'::public.user_role[])
  group by c.persona
  order by 5 desc, 1;
$$;
revoke execute on function public.fn_consumos_por_persona(date, date) from public, anon;
grant execute on function public.fn_consumos_por_persona(date, date) to authenticated;

create or replace function public.fn_marcar_consumos_descontados(p_persona text, p_desde date, p_hasta date)
returns integer
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare v_n int;
begin
  if not public.has_any_role('{admin,finanzas}'::public.user_role[]) then
    raise exception 'Solo finanzas marca lo descontado de nómina.' using errcode = '42501';
  end if;
  update public.consumos_internos set estado = 'descontado', descontado_at = now(), descontado_por = auth.uid()
  where persona = p_persona and fecha between p_desde and p_hasta and estado = 'por_descontar';
  get diagnostics v_n = row_count;
  return v_n;
end;
$$;
revoke execute on function public.fn_marcar_consumos_descontados(text, date, date) from public, anon;
grant execute on function public.fn_marcar_consumos_descontados(text, date, date) to authenticated;

-- ── Datos: las preparaciones que ya tienen receta con el mismo nombre ────────
-- Rinde estimado el 2026-12-06 (suma de ingredientes y pérdida típica); cocina lo corrige al pesar.
-- "Mostaza Antigua" no se enlaza: el insumo es la mostaza comprada y la receta la usa.
update public.ingredientes_catalogo i set receta_id = p.id, rinde_receta = x.rinde
from (values ('Chimichurri', 8000), ('Mantequilla Avellanada', 400), ('Pollo Crispy', 200), ('Tabulé', 4500)) x(nombre, rinde)
join public.platos_catalogo p on lower(p.nombre) = lower(x.nombre)
where lower(i.nombre) = lower(x.nombre) and i.receta_id is null;
select public.fn_recalcular_preparaciones();

-- El costo de las preparaciones sigue al de sus ingredientes: se recalcula cada mañana.
do $$
begin
  if exists (select 1 from cron.job where jobname = 'recalcular-preparaciones') then
    perform cron.unschedule('recalcular-preparaciones');
  end if;
  perform cron.schedule('recalcular-preparaciones', '20 12 * * *', 'select public.fn_recalcular_preparaciones()');
end $$;

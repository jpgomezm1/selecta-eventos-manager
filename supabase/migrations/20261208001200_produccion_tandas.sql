-- Recorrido R6 · producción por tandas (rediseño de JP, 2026-12-08).
-- Una tanda agrupa varios platos que se preparan juntos. El inventario se descuenta AL EMPEZAR con lo de la receta
-- (no en proporción a lo producido, #51); al terminar se tacha cada plato con lo que rindió. Si una tanda se daña,
-- se repite en pocos toques: sale otra vez del inventario y queda como merma. La merma es opcional y queda en
-- "Mermas y almuerzos" (#52). Minutos: solo se guardan medidos; con varios platos en la tanda se guarda el tiempo de
-- la tanda y no se reparte entre platos (sería una estimación).

create table if not exists public.produccion_tandas (
  id uuid primary key default gen_random_uuid(),
  personas integer not null default 1 check (personas >= 1),
  iniciada_at timestamptz not null default now(),
  terminada_at timestamptz,
  minutos numeric,
  iniciada_por uuid default auth.uid(),
  notas text
);
alter table public.produccion_tandas enable row level security;
drop policy if exists tandas_lee on public.produccion_tandas;
create policy tandas_lee on public.produccion_tandas for select to authenticated
  using (public.has_any_role_ver('{admin,produccion,cocina,compras,bodega_alimentos,finanzas}'::public.user_role[]));

alter table public.producciones add column if not exists tanda_id uuid references public.produccion_tandas(id) on delete set null;
alter table public.producciones add column if not exists terminada boolean not null default true;
alter table public.producciones add column if not exists terminada_at timestamptz;
create index if not exists producciones_tanda_idx on public.producciones (tanda_id) where tanda_id is not null;
alter table public.mermas add column if not exists produccion_id uuid references public.producciones(id) on delete set null;
alter table public.mermas drop constraint if exists mermas_motivo_check;
alter table public.mermas add constraint mermas_motivo_check
  check (motivo = any (array['vencido','danado','quemado','se_cayo','sobrante_evento','produccion','otro']));

-- ── Empezar una tanda ──────────────────────────────────────────────────────────────────────────────────────────────
-- p_items: [{receta_id, fecha, unidad, cantidad, eventos: [uuid], insumos: [{ingrediente_id, cantidad}]}]
create or replace function public.fn_empezar_tanda(p_items jsonb, p_personas integer default 1)
returns uuid language plpgsql security definer set search_path = public, pg_temp as $$
declare v_tanda uuid; it jsonb; v_prod uuid;
begin
  if not public.has_any_role('{admin,produccion,cocina}'::public.user_role[]) then
    raise exception 'Solo cocina registra la producción.' using errcode = '42501';
  end if;
  if jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) = 0 then raise exception 'Elige al menos un plato.'; end if;
  insert into public.produccion_tandas (personas) values (greatest(coalesce(p_personas, 1), 1)) returning id into v_tanda;
  for it in select * from jsonb_array_elements(p_items) loop
    if coalesce((it->>'cantidad')::numeric, 0) <= 0 then continue; end if;
    if not exists (select 1 from public.platos_catalogo where id = (it->>'receta_id')::uuid) then raise exception 'Receta no encontrada.'; end if;
    insert into public.producciones (receta_id, fecha, cantidad_planeada, cantidad_producida, unidad, eventos, tanda_id, terminada)
    values ((it->>'receta_id')::uuid, coalesce((it->>'fecha')::date, (now() at time zone 'America/Bogota')::date),
            (it->>'cantidad')::numeric, 0, coalesce(nullif(it->>'unidad', ''), 'porciones'),
            coalesce((select array_agg(x::uuid) from jsonb_array_elements_text(coalesce(it->'eventos', '[]'::jsonb)) x), '{}'),
            v_tanda, false)
    returning id into v_prod;
    insert into public.produccion_insumos (produccion_id, ingrediente_id, cantidad_teorica, cantidad_usada)
    select v_prod, (x->>'ingrediente_id')::uuid, (x->>'cantidad')::numeric, (x->>'cantidad')::numeric
    from jsonb_array_elements(coalesce(it->'insumos', '[]'::jsonb)) x
    where coalesce((x->>'cantidad')::numeric, 0) > 0;
    perform public.fn_aplicar_consumo_produccion(v_prod);
    delete from public.produccion_en_curso c where c.receta_id = (it->>'receta_id')::uuid
      and c.fecha = coalesce((it->>'fecha')::date, c.fecha) and c.unidad = coalesce(nullif(it->>'unidad', ''), 'porciones');
  end loop;
  if not exists (select 1 from public.producciones where tanda_id = v_tanda) then raise exception 'Escribe cuánto se va a producir.'; end if;
  return v_tanda;
end $$;
revoke execute on function public.fn_empezar_tanda(jsonb, integer) from public, anon;
grant execute on function public.fn_empezar_tanda(jsonb, integer) to authenticated;

-- ── Tachar un plato como terminado ─────────────────────────────────────────────────────────────────────────────────
create or replace function public.fn_terminar_produccion(p_id uuid, p_producida numeric, p_merma numeric default 0, p_notas text default null)
returns void language plpgsql security definer set search_path = public, pg_temp as $$
declare pr record; t record; v_solo boolean; v_min numeric; v_costo numeric;
begin
  if not public.has_any_role('{admin,produccion,cocina}'::public.user_role[]) then
    raise exception 'Solo cocina registra la producción.' using errcode = '42501';
  end if;
  select * into pr from public.producciones where id = p_id for update;
  if not found or pr.terminada then raise exception 'Ese plato ya está terminado.'; end if;
  if coalesce(p_producida, -1) < 0 then raise exception 'Escribe cuánto salió.'; end if;
  select * into t from public.produccion_tandas where id = pr.tanda_id;
  v_solo := (select count(*) from public.producciones where tanda_id = pr.tanda_id) = 1;
  v_min := round(extract(epoch from now() - t.iniciada_at) / 60);
  update public.producciones set cantidad_producida = p_producida, merma = coalesce(p_merma, 0), terminada = true, terminada_at = now(),
    notas = coalesce(nullif(trim(p_notas), ''), notas),
    minutos = case when v_solo and v_min >= 1 then v_min end,
    personas = case when v_solo and v_min >= 1 then t.personas end
  where id = p_id;
  perform public._fn_entrada_preparacion(p_id);
  perform public._fn_aprender_rinde(p_id);
  perform public.fn_aprender_porciones(p_id);
  if coalesce(p_merma, 0) > 0 then
    select coalesce(sum(pi.cantidad_usada * coalesce(ic.costo_por_unidad, 0)), 0) / nullif(pr.cantidad_planeada, 0) * p_merma into v_costo
    from public.produccion_insumos pi join public.ingredientes_catalogo ic on ic.id = pi.ingrediente_id where pi.produccion_id = p_id;
    insert into public.mermas (receta_id, cantidad, unidad, motivo, costo, descontado, evento_id, produccion_id, notas)
    values (pr.receta_id, p_merma, pr.unidad, 'produccion', round(coalesce(v_costo, 0)), 0,
            case when cardinality(pr.eventos) = 1 then pr.eventos[1] end, p_id, 'Merma al producir');
  end if;
  if not exists (select 1 from public.producciones where tanda_id = pr.tanda_id and not terminada) then
    update public.produccion_tandas set terminada_at = now(), minutos = greatest(round(extract(epoch from now() - iniciada_at) / 60), 1) where id = pr.tanda_id;
  end if;
end $$;
revoke execute on function public.fn_terminar_produccion(uuid, numeric, numeric, text) from public, anon;
grant execute on function public.fn_terminar_produccion(uuid, numeric, numeric, text) to authenticated;

-- ── Se dañó: repetir ───────────────────────────────────────────────────────────────────────────────────────────────
-- Saca del inventario otra vez la receta (entera o una fracción) y deja la merma del plato con su costo.
create or replace function public.fn_repetir_produccion(p_id uuid, p_fraccion numeric default 1, p_motivo text default 'danado', p_notas text default null)
returns uuid language plpgsql security definer set search_path = public, pg_temp as $$
declare pr record; it record; v_mov uuid; v_desc numeric; v_costo numeric := 0; v_id uuid; v_nombre text;
begin
  if not public.has_any_role('{admin,produccion,cocina}'::public.user_role[]) then
    raise exception 'Solo cocina registra la producción.' using errcode = '42501';
  end if;
  if coalesce(p_fraccion, 0) <= 0 or p_fraccion > 1 then raise exception 'Elige cuánto se dañó.'; end if;
  select * into pr from public.producciones where id = p_id;
  if not found then raise exception 'Producción no encontrada.'; end if;
  select nombre into v_nombre from public.platos_catalogo where id = pr.receta_id;
  insert into public.inventario_movimientos (tipo, fecha, estado, evento_id, notas)
  values ('merma', (now() at time zone 'America/Bogota')::date, 'confirmado', case when cardinality(pr.eventos) = 1 then pr.eventos[1] end,
          'Se repitió: ' || v_nombre)
  returning id into v_mov;
  for it in select pi.ingrediente_id, pi.cantidad_usada, coalesce(ic.costo_por_unidad, 0) costo
            from public.produccion_insumos pi join public.ingredientes_catalogo ic on ic.id = pi.ingrediente_id
            where pi.produccion_id = p_id and pi.cantidad_usada > 0 loop
    v_desc := public._fn_descontar_stock(v_mov, it.ingrediente_id, round(it.cantidad_usada * p_fraccion, 3));
    v_costo := v_costo + it.cantidad_usada * p_fraccion * it.costo;
  end loop;
  if not exists (select 1 from public.inventario_mov_items where movimiento_id = v_mov) then
    delete from public.inventario_movimientos where id = v_mov; v_mov := null;
  end if;
  insert into public.mermas (receta_id, cantidad, unidad, motivo, costo, descontado, evento_id, movimiento_id, produccion_id, notas)
  values (pr.receta_id, round(pr.cantidad_planeada * p_fraccion, 2), pr.unidad,
          case when p_motivo = any (array['danado','quemado','se_cayo','otro']) then p_motivo else 'danado' end,
          round(v_costo), round(pr.cantidad_planeada * p_fraccion, 2), case when cardinality(pr.eventos) = 1 then pr.eventos[1] end,
          v_mov, p_id, coalesce(nullif(trim(p_notas), ''), 'Se repitió la tanda'))
  returning id into v_id;
  return v_id;
end $$;
revoke execute on function public.fn_repetir_produccion(uuid, numeric, text, text) from public, anon;
grant execute on function public.fn_repetir_produccion(uuid, numeric, text, text) to authenticated;

-- ── Plan: lo producido cuenta solo lo terminado; lo que está en una tanda sale "en curso" ─────────────────────────
drop function if exists public.fn_plan_produccion(date, date);
create function public.fn_plan_produccion(p_desde date, p_hasta date)
 returns table(fecha_produccion date, tipo text, receta_id uuid, nombre text, cantidad numeric, unidad text, nivel integer, eventos jsonb,
               producido numeric, base numeric, en_nevera numeric, iniciado_at timestamptz, personas integer,
               en_curso numeric, produccion_id uuid, tanda_id uuid)
 language sql stable security definer set search_path to 'public', 'pg_temp'
as $function$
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
  ), g as (
    select a.fecha_prod, a.receta_id, a.unidad,
           case when bool_and(a.nivel = 0) then 'plato' when bool_and(a.nivel > 0) then 'subreceta' else 'ambos' end as tipo,
           round(sum(a.cant), 2) as cant, min(a.nivel) as nivel, max(a.nivel) as nivel_max, max(a.base) as base,
           jsonb_agg(distinct jsonb_build_object('evento_id', a.evento_id, 'evento', a.nombre_evento, 'fecha', a.fecha_evento)) as eventos
    from arbol a group by a.fecha_prod, a.receta_id, a.unidad
  )
  select g.fecha_prod, g.tipo, g.receta_id, pc.nombre, g.cant, g.unidad, g.nivel, g.eventos,
         coalesce((select sum(pr.cantidad_producida) from public.producciones pr
                   where pr.receta_id = g.receta_id and pr.fecha = g.fecha_prod and pr.unidad = g.unidad and pr.terminada), 0),
         g.base,
         (select ic.stock_actual from public.ingredientes_catalogo ic where ic.receta_id = g.receta_id and ic.unidad = g.unidad),
         coalesce(cur.iniciada_at, (select c.iniciado_at from public.produccion_en_curso c where c.receta_id = g.receta_id and c.fecha = g.fecha_prod and c.unidad = g.unidad)),
         coalesce(cur.personas, (select c.personas from public.produccion_en_curso c where c.receta_id = g.receta_id and c.fecha = g.fecha_prod and c.unidad = g.unidad)),
         coalesce(cur.en_curso, 0), cur.produccion_id, cur.tanda_id
  from g join public.platos_catalogo pc on pc.id = g.receta_id
  left join lateral (
    select sum(pr.cantidad_planeada) en_curso, min(pr.id::text)::uuid produccion_id, min(t.id::text)::uuid tanda_id,
           min(t.iniciada_at) iniciada_at, max(t.personas) personas
    from public.producciones pr join public.produccion_tandas t on t.id = pr.tanda_id
    where pr.receta_id = g.receta_id and pr.fecha = g.fecha_prod and pr.unidad = g.unidad and not pr.terminada
  ) cur on cur.en_curso is not null
  where public.has_any_role_ver('{admin,produccion,compras,cocina,comercial,operaciones,bodega_alimentos,finanzas}'::public.user_role[])
  order by g.fecha_prod, g.nivel_max desc, pc.nombre;
$function$;
revoke execute on function public.fn_plan_produccion(date, date) from public, anon;
grant execute on function public.fn_plan_produccion(date, date) to authenticated;

-- ── Tandas en curso (para la tableta) ──────────────────────────────────────────────────────────────────────────────
create or replace function public.fn_tandas_en_curso()
returns jsonb language sql stable security definer set search_path = public, pg_temp as $$
  select coalesce(jsonb_agg(jsonb_build_object(
    'id', t.id, 'personas', t.personas, 'iniciada_at', t.iniciada_at,
    'platos', (select jsonb_agg(jsonb_build_object(
                 'produccion_id', pr.id, 'receta_id', pr.receta_id, 'nombre', pc.nombre, 'cantidad', pr.cantidad_planeada,
                 'producida', pr.cantidad_producida, 'unidad', pr.unidad, 'terminada', pr.terminada, 'fecha', pr.fecha,
                 'repeticiones', (select count(*) from public.mermas m where m.produccion_id = pr.id and m.motivo <> 'produccion'),
                 'sin_stock', exists (select 1 from public.produccion_insumos pi where pi.produccion_id = pr.id and pi.descontado < pi.cantidad_usada - 0.001))
               order by pr.terminada, pc.nombre)
               from public.producciones pr join public.platos_catalogo pc on pc.id = pr.receta_id where pr.tanda_id = t.id)
  ) order by t.iniciada_at), '[]'::jsonb)
  from public.produccion_tandas t
  where t.terminada_at is null and exists (select 1 from public.producciones x where x.tanda_id = t.id)
    and public.has_any_role_ver('{admin,produccion,cocina,compras,bodega_alimentos}'::public.user_role[]);
$$;
revoke execute on function public.fn_tandas_en_curso() from public, anon;
grant execute on function public.fn_tandas_en_curso() to authenticated;

-- ── Ajustes a lo que ya existía ────────────────────────────────────────────────────────────────────────────────────
do $$
declare d text; n text;
begin
  -- El rendimiento solo aprende de platos terminados.
  d := pg_get_functiondef('public.fn_rendimiento_receta'::regproc);
  n := replace(d, $a$where p.receta_id = p_receta_id and p.unidad = 'porciones' and auth.uid() is not null;$a$,
                  $b$where p.receta_id = p_receta_id and p.unidad = 'porciones' and p.terminada and auth.uid() is not null;$b$);
  if n = d then raise exception 'fn_rendimiento_receta: el reemplazo no aplicó'; end if;
  execute n;
  -- Borrar una producción devuelve al inventario lo que salió de verdad (incluye el sustituto) y sus mermas de tanda.
  d := pg_get_functiondef('public.fn_eliminar_produccion'::regproc);
  n := replace(d, $a$  for it in select * from public.produccion_insumos where produccion_id = p_id and descontado > 0 loop
    update public.ingredientes_catalogo set stock_actual = coalesce(stock_actual, 0) + it.descontado where id = it.ingrediente_id;
  end loop;$a$, $b$  for it in select ingrediente_id, sum(cantidad) as descontado from public.inventario_mov_items
            where movimiento_id = pr.movimiento_id group by ingrediente_id loop
    update public.ingredientes_catalogo set stock_actual = coalesce(stock_actual, 0) + it.descontado where id = it.ingrediente_id;
  end loop;
  delete from public.mermas where produccion_id = p_id and motivo = 'produccion';$b$);
  if n = d then raise exception 'fn_eliminar_produccion: el reemplazo no aplicó'; end if;
  execute n;
end $$;

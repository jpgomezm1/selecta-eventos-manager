-- QA3 Bloque 3 · #13 dónde se hace cada plato, por evento (decisión de JP 2026-12-09) y #12 despacho de la 10A.
-- lugar: 'cocina' (se hace en la 10A) | 'evento' (viaja crudo y se termina allá; sus preparaciones sí se hacen en la 10A)
--        | 'bodega' (sale directo de la bodega de alimentos, sin cocina: bebidas, cocteles).
-- Producción marca por evento; el recetario aprende de lo marcado y sugiere.

create table if not exists public.evento_plato_lugar (
  evento_id uuid not null references public.eventos(id) on delete cascade,
  plato_id uuid not null references public.platos_catalogo(id) on delete cascade,
  lugar text not null check (lugar in ('cocina', 'evento', 'bodega')),
  definido_por uuid default auth.uid(),
  updated_at timestamptz not null default now(),
  primary key (evento_id, plato_id)
);
alter table public.evento_plato_lugar enable row level security;
drop policy if exists leer on public.evento_plato_lugar;
create policy leer on public.evento_plato_lugar for select to authenticated
  using (public.has_any_role_ver('{admin,produccion,cocina,bodega_alimentos,compras}'::public.user_role[]));

-- Sugerencia: lo que producción marcó en los últimos 5 eventos con ese plato; si no hay, bebidas a bodega,
-- termina_en_sitio al evento, el resto en la 10A.
create or replace function public._fn_lugar_sugerido(p_plato uuid)
returns text language sql stable security definer set search_path to 'public', 'pg_temp' as $$
  select coalesce(
    (select x.lugar from (select l.lugar from public.evento_plato_lugar l where l.plato_id = p_plato order by l.updated_at desc limit 5) x
     group by x.lugar order by count(*) desc limit 1),
    (select case when pc.categoria ~* '^(bebida|cocteles|vinos)' then 'bodega'
                 when coalesce(pc.termina_en_sitio, false) then 'evento' else 'cocina' end
     from public.platos_catalogo pc where pc.id = p_plato),
    'cocina');
$$;
revoke execute on function public._fn_lugar_sugerido(uuid) from public, anon, authenticated;

create or replace function public._fn_lugar_plato(p_evento uuid, p_plato uuid)
returns text language sql stable security definer set search_path to 'public', 'pg_temp' as $$
  select coalesce((select lugar from public.evento_plato_lugar where evento_id = p_evento and plato_id = p_plato), public._fn_lugar_sugerido(p_plato));
$$;
revoke execute on function public._fn_lugar_plato(uuid, uuid) from public, anon, authenticated;

create or replace function public.fn_lugares_evento(p_evento uuid)
returns table (plato_id uuid, nombre text, categoria text, cantidad numeric, lugar text, sugerido text, confirmado boolean)
language plpgsql stable security definer set search_path to 'public', 'pg_temp' as $$
begin
  if not public.has_any_role_ver('{admin,produccion,cocina,bodega_alimentos}'::public.user_role[]) then
    raise exception 'Sin permiso.' using errcode = '42501';
  end if;
  return query
  select rp.plato_id, pc.nombre, pc.categoria, sum(rp.cantidad)::numeric,
         coalesce(max(l.lugar), public._fn_lugar_sugerido(rp.plato_id)), public._fn_lugar_sugerido(rp.plato_id), max(l.lugar) is not null
  from public.evento_requerimiento_platos rp join public.platos_catalogo pc on pc.id = rp.plato_id
  left join public.evento_plato_lugar l on l.evento_id = rp.evento_id and l.plato_id = rp.plato_id
  where rp.evento_id = p_evento
  group by rp.plato_id, pc.nombre, pc.categoria
  order by pc.nombre;
end;
$$;
revoke execute on function public.fn_lugares_evento(uuid) from public, anon;

create or replace function public.fn_marcar_lugar_plato(p_evento uuid, p_plato uuid, p_lugar text)
returns void language plpgsql security definer set search_path to 'public', 'pg_temp' as $$
begin
  if not public.has_any_role('{admin,produccion}'::public.user_role[]) then
    raise exception 'Solo el director de producción decide dónde se hace cada plato.' using errcode = '42501';
  end if;
  if p_lugar not in ('cocina', 'evento', 'bodega') then raise exception 'Lugar desconocido.'; end if;
  if not exists (select 1 from public.evento_requerimiento_platos where evento_id = p_evento and plato_id = p_plato) then
    raise exception 'Ese plato no está en el menú del evento.';
  end if;
  insert into public.evento_plato_lugar (evento_id, plato_id, lugar) values (p_evento, p_plato, p_lugar)
  on conflict (evento_id, plato_id) do update set lugar = excluded.lugar, definido_por = auth.uid(), updated_at = now();
end;
$$;
revoke execute on function public.fn_marcar_lugar_plato(uuid, uuid, text) from public, anon;

create or replace function public.fn_plan_produccion(p_desde date, p_hasta date)
returns table (fecha_produccion date, tipo text, receta_id uuid, nombre text, cantidad numeric, unidad text, nivel integer,
               eventos jsonb, producido numeric, base numeric, en_nevera numeric, iniciado_at timestamptz, personas integer,
               en_curso numeric, produccion_id uuid, tanda_id uuid)
language sql stable security definer set search_path to 'public', 'pg_temp' as $$
  with recursive raiz as (
    -- eventos: la regla automática (días antes según invitados)
    select 'evento'::text as origen, e.id as origen_id, e.nombre_evento as origen_nombre, e.fecha_evento as origen_fecha,
           e.fecha_evento - public.fn_dias_produccion(e.numero_invitados) as fecha_def,
           rp.plato_id as receta_id, sum(rp.cantidad)::numeric as cant, 0 as nivel,
           coalesce(nullif(max(pc.porciones_receta), 0), 1)::numeric as base, 'porciones'::text as unidad,
           public._fn_lugar_plato(e.id, rp.plato_id) as lugar
    from public.eventos e join public.evento_requerimiento_platos rp on rp.evento_id = e.id
    join public.platos_catalogo pc on pc.id = rp.plato_id
    where e.estado in ('confirmado', 'congelado', 'en_ejecucion') and e.fecha_evento between p_desde and p_hasta + 30
    group by e.id, e.nombre_evento, e.fecha_evento, e.numero_invitados, rp.plato_id
    union all
    -- pruebas de menú programadas: se cocinan el día de la prueba
    select 'prueba', pm.id, 'Prueba de menú (' || pm.personas || ' pers.)', pm.fecha, pm.fecha,
           pp.plato_id, sum(pp.porciones)::numeric, 0, coalesce(nullif(max(pc.porciones_receta), 0), 1)::numeric, 'porciones', 'cocina'
    from public.pruebas_menu pm join public.prueba_menu_platos pp on pp.prueba_id = pm.id
    join public.platos_catalogo pc on pc.id = pp.plato_id
    where pm.estado = 'programada' and pp.plato_id is not null and pm.fecha between p_desde and p_hasta + 30
    group by pm.id, pm.personas, pm.fecha, pp.plato_id
    union all
    -- producción para nevera
    select 'stock', m.id, 'Para nevera', m.fecha, m.fecha, m.receta_id, m.cantidad, 0,
           case when m.unidad = 'porciones' then coalesce(nullif(pc.porciones_receta, 0), 1)::numeric
                else coalesce((select ic.rinde_receta from public.ingredientes_catalogo ic where ic.receta_id = m.receta_id), 1) end,
           m.unidad, 'cocina'
    from public.produccion_manual m join public.platos_catalogo pc on pc.id = m.receta_id
    where m.fecha between p_desde and p_hasta
  ), hijos as (
    select s.plato_id as padre, s.subreceta_id as hijo, s.cantidad::numeric as cant,
           coalesce(nullif(p.porciones_receta, 0), 1)::numeric as base, coalesce(p.rendimiento_unidad, 'porciones') as unidad
    from public.plato_subrecetas s join public.platos_catalogo p on p.id = s.subreceta_id
    union all
    select pi.plato_id, ic.receta_id, pi.cantidad::numeric, ic.rinde_receta, ic.unidad
    from public.plato_ingredientes pi join public.ingredientes_catalogo ic on ic.id = pi.ingrediente_id
    where ic.receta_id is not null and ic.rinde_receta > 0 and ic.receta_id <> pi.plato_id
  ), arbol as (
    select * from raiz
    union all
    select a.origen, a.origen_id, a.origen_nombre, a.origen_fecha, a.fecha_def, h.hijo, a.cant / a.base * h.cant, a.nivel + 1, h.base, h.unidad, 'cocina'::text
    from arbol a join hijos h on h.padre = a.receta_id
    where a.nivel < 10
  ), fechado as (
    select a.*, coalesce(r.fecha, a.fecha_def) as fecha_prod, r.fecha is not null as movido
    from arbol a left join public.produccion_reprogramada r
      on r.origen = a.origen and r.origen_id = a.origen_id and r.receta_id = a.receta_id and r.unidad = a.unidad
    -- lo que se termina en el evento o sale directo de bodega no se produce en la 10A (sus preparaciones sí)
    where not (a.nivel = 0 and a.lugar <> 'cocina')
  ), g as (
    select a.fecha_prod, a.receta_id, a.unidad,
           case when bool_and(a.nivel = 0) then 'plato' when bool_and(a.nivel > 0) then 'subreceta' else 'ambos' end as tipo,
           round(sum(a.cant), 2) as cant, min(a.nivel) as nivel, max(a.nivel) as nivel_max, max(a.base) as base,
           jsonb_agg(distinct jsonb_build_object(
             'evento_id', case when a.origen = 'evento' then a.origen_id end, 'evento', a.origen_nombre, 'fecha', a.origen_fecha,
             'origen', a.origen, 'origen_id', a.origen_id, 'fecha_auto', a.fecha_def, 'movido', a.movido)) as eventos
    from fechado a
    where a.fecha_prod between p_desde and p_hasta
    group by a.fecha_prod, a.receta_id, a.unidad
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
$$;

-- #12 · lo que sale de la 10A para un evento.
create table if not exists public.evento_despachos (
  id uuid primary key default gen_random_uuid(),
  evento_id uuid not null references public.eventos(id) on delete cascade,
  grupo text not null check (grupo in ('plato', 'preparacion', 'crudo', 'bodega')),
  item_id uuid not null,
  cantidad numeric not null check (cantidad > 0),
  movimiento_id uuid references public.inventario_movimientos(id) on delete set null,
  despachado_por uuid default auth.uid(),
  created_at timestamptz not null default now()
);
alter table public.evento_despachos enable row level security;
drop policy if exists leer on public.evento_despachos;
create policy leer on public.evento_despachos for select to authenticated
  using (public.has_any_role_ver('{admin,produccion,cocina,bodega_alimentos,compras}'::public.user_role[]));

-- plato: terminado en la 10A (porciones) · preparacion / crudo: para lo que se termina en el evento · bodega: bebidas y lo que no pasa por cocina
create or replace function public.fn_despacho_evento(p_evento uuid)
returns table (grupo text, item_id uuid, nombre text, cantidad numeric, unidad text, despachado numeric, ultimo_at timestamptz, quien text, stock numeric)
language plpgsql stable security definer set search_path to 'public', 'pg_temp' as $$
begin
  if not public.has_any_role_ver('{admin,produccion,cocina,bodega_alimentos}'::public.user_role[]) then
    raise exception 'Sin permiso.' using errcode = '42501';
  end if;
  return query
  with menu as (
    select rp.plato_id, sum(rp.cantidad)::numeric cant, public._fn_lugar_plato(p_evento, rp.plato_id) lugar
    from public.evento_requerimiento_platos rp where rp.evento_id = p_evento group by rp.plato_id
  ), lineas as (
    select 'plato'::text g, m.plato_id id, m.cant c from menu m where m.lugar = 'cocina'
    union all
    select case when m.lugar = 'bodega' then 'bodega' when ic.receta_id is not null then 'preparacion' else 'crudo' end, x.ingrediente_id, x.cantidad
    from menu m cross join lateral public.fn_explotar_plato(m.plato_id, m.cant, false) x
    join public.ingredientes_catalogo ic on ic.id = x.ingrediente_id
    where m.lugar <> 'cocina'
  ), agg as (select l.g, l.id, round(sum(l.c), 2) c from lineas l group by l.g, l.id)
  select a.g, a.id, coalesce(pc.nombre, ic.nombre), a.c, case when a.g = 'plato' then 'porciones' else ic.unidad end,
         coalesce(d.cant, 0), d.ultimo, d.quien, case when a.g = 'plato' then null else ic.stock_actual end
  from agg a
  left join public.platos_catalogo pc on a.g = 'plato' and pc.id = a.id
  left join public.ingredientes_catalogo ic on a.g <> 'plato' and ic.id = a.id
  left join lateral (
    select sum(ed.cantidad) cant, max(ed.created_at) ultimo,
           (select pf.nombre from public.evento_despachos e2 left join public.perfiles pf on pf.user_id = e2.despachado_por
            where e2.evento_id = p_evento and e2.grupo = a.g and e2.item_id = a.id order by e2.created_at desc limit 1) quien
    from public.evento_despachos ed where ed.evento_id = p_evento and ed.grupo = a.g and ed.item_id = a.id
  ) d on true
  order by array_position(array['plato','preparacion','crudo','bodega'], a.g), 3;
end;
$$;
revoke execute on function public.fn_despacho_evento(uuid) from public, anon;

-- Marca lo que salió. Lo que no es plato terminado descuenta del inventario de la 10A (los platos ya descontaron al producirse).
create or replace function public.fn_despachar(p_evento uuid, p_items jsonb)
returns integer language plpgsql security definer set search_path to 'public', 'pg_temp' as $$
declare x jsonb; v_mov uuid; v_n int := 0; v_nombre text; v_cant numeric;
begin
  if not public.has_any_role('{admin,bodega_alimentos,produccion}'::public.user_role[]) then
    raise exception 'Solo la bodega de alimentos despacha.' using errcode = '42501';
  end if;
  select nombre_evento into v_nombre from public.eventos where id = p_evento;
  if v_nombre is null then raise exception 'Evento no encontrado.'; end if;
  for x in select * from jsonb_array_elements(coalesce(p_items, '[]'::jsonb)) loop
    v_cant := (x->>'cantidad')::numeric;
    if coalesce(v_cant, 0) <= 0 then continue; end if;
    if x->>'grupo' not in ('plato', 'preparacion', 'crudo', 'bodega') then raise exception 'Grupo desconocido.'; end if;
    v_mov := null;
    if x->>'grupo' <> 'plato' then
      insert into public.inventario_movimientos (tipo, fecha, estado, evento_id, notas)
      values ('uso', (now() at time zone 'America/Bogota')::date, 'confirmado', p_evento, 'Despacho a evento: ' || v_nombre)
      returning id into v_mov;
      perform public._fn_descontar_stock(v_mov, (x->>'item_id')::uuid, v_cant);
    end if;
    insert into public.evento_despachos (evento_id, grupo, item_id, cantidad, movimiento_id)
    values (p_evento, x->>'grupo', (x->>'item_id')::uuid, v_cant, v_mov);
    v_n := v_n + 1;
  end loop;
  return v_n;
end;
$$;
revoke execute on function public.fn_despachar(uuid, jsonb) from public, anon;

-- Deshacer lo despachado de un renglón (devuelve el inventario).
create or replace function public.fn_deshacer_despacho(p_evento uuid, p_grupo text, p_item uuid)
returns void language plpgsql security definer set search_path to 'public', 'pg_temp' as $$
declare r record;
begin
  if not public.has_any_role('{admin,bodega_alimentos,produccion}'::public.user_role[]) then
    raise exception 'Solo la bodega de alimentos despacha.' using errcode = '42501';
  end if;
  for r in select id, movimiento_id from public.evento_despachos where evento_id = p_evento and grupo = p_grupo and item_id = p_item loop
    perform public._fn_revertir_movimiento(r.movimiento_id, 1);
    delete from public.evento_despachos where id = r.id;
  end loop;
end;
$$;
revoke execute on function public.fn_deshacer_despacho(uuid, text, uuid) from public, anon;

-- Lo despachado crudo para terminar en el evento también es alimento consumido por el evento.
do $$ declare d text; n text; begin
  select pg_get_functiondef('public._fn_cocina_evento(uuid)'::regprocedure) into d;
  n := replace(d,
    $r$'consumido', coalesce((select round(sum(i.cantidad * i.costo_unitario * pr.parte)) from pr join public.inventario_mov_items i on i.movimiento_id = pr.movimiento_id), 0)$r$,
    $r$'consumido', coalesce((select round(sum(i.cantidad * i.costo_unitario * pr.parte)) from pr join public.inventario_mov_items i on i.movimiento_id = pr.movimiento_id), 0)
      + coalesce((select round(sum(i.cantidad * i.costo_unitario)) from public.evento_despachos ed join public.inventario_mov_items i on i.movimiento_id = ed.movimiento_id
                  where ed.evento_id = p_evento and ed.grupo <> 'plato'), 0)$r$);
  if n = d then raise exception '_fn_cocina_evento: no se encontró el texto a reemplazar'; end if;
  execute n;
end $$;

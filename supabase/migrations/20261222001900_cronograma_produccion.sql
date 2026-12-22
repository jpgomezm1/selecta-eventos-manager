-- Cronograma de producción (pedido de JP, 22-dic): el director de producción arma su cronograma.
-- 1. Mover cualquier renglón (plato o preparación de un evento o de una prueba de menú) a otro día.
-- 2. Las pruebas de menú programadas entran al plan el día de la prueba.
-- 3. Producción para nevera: una preparación o plato en un día, sin evento.
-- Las compras no cambian: se calculan por la fecha del evento (fn_necesidades_evento).

create table if not exists public.produccion_reprogramada (
  origen text not null check (origen in ('evento', 'prueba')),
  origen_id uuid not null,
  receta_id uuid not null references public.platos_catalogo(id) on delete cascade,
  unidad text not null,
  fecha date not null,
  movido_por uuid default auth.uid(),
  updated_at timestamptz not null default now(),
  primary key (origen, origen_id, receta_id, unidad)
);
alter table public.produccion_reprogramada enable row level security;
drop policy if exists leer on public.produccion_reprogramada;
create policy leer on public.produccion_reprogramada for select to authenticated
  using (public.has_any_role_ver('{admin,produccion,cocina,compras,bodega_alimentos}'::public.user_role[]));

create table if not exists public.produccion_manual (
  id uuid primary key default gen_random_uuid(),
  receta_id uuid not null references public.platos_catalogo(id) on delete cascade,
  unidad text not null,
  cantidad numeric not null check (cantidad > 0),
  fecha date not null,
  notas text,
  creado_por uuid default auth.uid(),
  created_at timestamptz not null default now()
);
alter table public.produccion_manual enable row level security;
drop policy if exists leer on public.produccion_manual;
create policy leer on public.produccion_manual for select to authenticated
  using (public.has_any_role_ver('{admin,produccion,cocina,compras,bodega_alimentos}'::public.user_role[]));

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
           coalesce(nullif(max(pc.porciones_receta), 0), 1)::numeric as base, 'porciones'::text as unidad
    from public.eventos e join public.evento_requerimiento_platos rp on rp.evento_id = e.id
    join public.platos_catalogo pc on pc.id = rp.plato_id
    where e.estado in ('confirmado', 'congelado', 'en_ejecucion') and e.fecha_evento between p_desde and p_hasta + 30
    group by e.id, e.nombre_evento, e.fecha_evento, e.numero_invitados, rp.plato_id
    union all
    -- pruebas de menú programadas: se cocinan el día de la prueba
    select 'prueba', pm.id, 'Prueba de menú (' || pm.personas || ' pers.)', pm.fecha, pm.fecha,
           pp.plato_id, sum(pp.porciones)::numeric, 0, coalesce(nullif(max(pc.porciones_receta), 0), 1)::numeric, 'porciones'
    from public.pruebas_menu pm join public.prueba_menu_platos pp on pp.prueba_id = pm.id
    join public.platos_catalogo pc on pc.id = pp.plato_id
    where pm.estado = 'programada' and pp.plato_id is not null and pm.fecha between p_desde and p_hasta + 30
    group by pm.id, pm.personas, pm.fecha, pp.plato_id
    union all
    -- producción para nevera
    select 'stock', m.id, 'Para nevera', m.fecha, m.fecha, m.receta_id, m.cantidad, 0,
           case when m.unidad = 'porciones' then coalesce(nullif(pc.porciones_receta, 0), 1)::numeric
                else coalesce((select ic.rinde_receta from public.ingredientes_catalogo ic where ic.receta_id = m.receta_id), 1) end,
           m.unidad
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
    select a.origen, a.origen_id, a.origen_nombre, a.origen_fecha, a.fecha_def, h.hijo, a.cant / a.base * h.cant, a.nivel + 1, h.base, h.unidad
    from arbol a join hijos h on h.padre = a.receta_id
    where a.nivel < 10
  ), fechado as (
    select a.*, coalesce(r.fecha, a.fecha_def) as fecha_prod, r.fecha is not null as movido
    from arbol a left join public.produccion_reprogramada r
      on r.origen = a.origen and r.origen_id = a.origen_id and r.receta_id = a.receta_id and r.unidad = a.unidad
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

-- Mover un renglón del plan (todos sus orígenes) a otro día.
create or replace function public.fn_mover_produccion(p_receta uuid, p_unidad text, p_fecha_actual date, p_origenes jsonb, p_fecha_nueva date)
returns void language plpgsql security definer set search_path to 'public', 'pg_temp' as $$
declare o jsonb; v_hoy date := (now() at time zone 'America/Bogota')::date; v_tope date; v_def date; v_nombre text;
begin
  if not public.has_any_role('{admin,produccion}'::public.user_role[]) then
    raise exception 'Solo el director de producción arma el cronograma.' using errcode = '42501';
  end if;
  if p_fecha_nueva is null or p_fecha_nueva < v_hoy then raise exception 'Solo se puede mover a hoy o a un día que viene.'; end if;
  if p_fecha_nueva = p_fecha_actual then return; end if;
  if exists (select 1 from public.producciones pr where pr.receta_id = p_receta and pr.unidad = p_unidad and pr.fecha = p_fecha_actual) then
    raise exception 'Eso ya se empezó a producir ese día: termina o saca la tanda antes de moverlo.';
  end if;
  for o in select * from jsonb_array_elements(coalesce(p_origenes, '[]'::jsonb)) loop
    if o->>'origen' = 'stock' then
      update public.produccion_manual set fecha = p_fecha_nueva where id = (o->>'origen_id')::uuid and receta_id = p_receta;
      continue;
    end if;
    if o->>'origen' = 'evento' then
      select fecha_evento, fecha_evento - public.fn_dias_produccion(numero_invitados), nombre_evento into v_tope, v_def, v_nombre
      from public.eventos where id = (o->>'origen_id')::uuid;
    elsif o->>'origen' = 'prueba' then
      select fecha, fecha, 'la prueba de menú' into v_tope, v_def, v_nombre from public.pruebas_menu where id = (o->>'origen_id')::uuid;
    else
      raise exception 'Origen desconocido.';
    end if;
    if v_tope is null then raise exception 'No existe el evento o la prueba.'; end if;
    if p_fecha_nueva > v_tope then raise exception 'No se puede producir después de % (%).', v_nombre, to_char(v_tope, 'DD/MM'); end if;
    if p_fecha_nueva = v_def then
      delete from public.produccion_reprogramada where origen = o->>'origen' and origen_id = (o->>'origen_id')::uuid and receta_id = p_receta and unidad = p_unidad;
    else
      insert into public.produccion_reprogramada (origen, origen_id, receta_id, unidad, fecha)
      values (o->>'origen', (o->>'origen_id')::uuid, p_receta, p_unidad, p_fecha_nueva)
      on conflict (origen, origen_id, receta_id, unidad) do update set fecha = excluded.fecha, movido_por = auth.uid(), updated_at = now();
    end if;
  end loop;
end;
$$;
revoke execute on function public.fn_mover_produccion(uuid, text, date, jsonb, date) from public, anon;

-- Producción para nevera.
create or replace function public.fn_agregar_produccion_manual(p_receta uuid, p_cantidad numeric, p_fecha date, p_notas text default null)
returns uuid language plpgsql security definer set search_path to 'public', 'pg_temp' as $$
declare v_unidad text; v_id uuid;
begin
  if not public.has_any_role('{admin,produccion}'::public.user_role[]) then
    raise exception 'Solo el director de producción arma el cronograma.' using errcode = '42501';
  end if;
  if coalesce(p_cantidad, 0) <= 0 then raise exception 'Escribe cuánto se va a producir.'; end if;
  if p_fecha < (now() at time zone 'America/Bogota')::date then raise exception 'Solo hoy o un día que viene.'; end if;
  select ic.unidad into v_unidad from public.ingredientes_catalogo ic where ic.receta_id = p_receta;
  if v_unidad is null then
    if not exists (select 1 from public.platos_catalogo where id = p_receta) then raise exception 'Receta no encontrada.'; end if;
    v_unidad := 'porciones';
  end if;
  insert into public.produccion_manual (receta_id, unidad, cantidad, fecha, notas) values (p_receta, v_unidad, p_cantidad, p_fecha, nullif(trim(p_notas), ''))
  returning id into v_id;
  return v_id;
end;
$$;
revoke execute on function public.fn_agregar_produccion_manual(uuid, numeric, date, text) from public, anon;

create or replace function public.fn_quitar_produccion_manual(p_id uuid)
returns void language plpgsql security definer set search_path to 'public', 'pg_temp' as $$
begin
  if not public.has_any_role('{admin,produccion}'::public.user_role[]) then
    raise exception 'Solo el director de producción arma el cronograma.' using errcode = '42501';
  end if;
  delete from public.produccion_manual where id = p_id;
end;
$$;
revoke execute on function public.fn_quitar_produccion_manual(uuid) from public, anon;

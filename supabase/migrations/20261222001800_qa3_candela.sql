-- QA3 Bloque 2 "Candela" (22-dic).

-- #22 · borrar: una merma o un almuerzo lo borra quien lo registró el mismo día, o admin.
create or replace function public.fn_eliminar_registro_cocina(p_tipo text, p_id uuid)
returns void language plpgsql security definer set search_path to 'public', 'pg_temp' as $$
declare v_mov uuid; v_creado timestamptz; v_estado text; v_autor uuid;
begin
  if not public.has_any_role('{admin,produccion,cocina,bodega_alimentos}'::public.user_role[]) then
    raise exception 'Sin permiso.' using errcode = '42501';
  end if;
  if p_tipo = 'merma' then
    select movimiento_id, created_at, registrado_por into v_mov, v_creado, v_autor from public.mermas where id = p_id;
  elsif p_tipo = 'consumo' then
    select movimiento_id, created_at, estado, registrado_por into v_mov, v_creado, v_estado, v_autor from public.consumos_internos where id = p_id;
    if v_estado = 'descontado' then raise exception 'Ya se descontó de nómina: no se puede borrar.'; end if;
  else
    raise exception 'Tipo desconocido.';
  end if;
  if v_creado is null then raise exception 'No existe ese registro.'; end if;
  if not public.has_any_role('{admin}'::public.user_role[]) then
    if v_autor is distinct from auth.uid() then raise exception 'Solo quien lo registró (o administración) puede borrarlo.' using errcode = '42501'; end if;
    if (v_creado at time zone 'America/Bogota')::date <> (now() at time zone 'America/Bogota')::date then
      raise exception 'Solo se borra el mismo día. Pídeselo a administración.';
    end if;
  end if;
  perform public._fn_revertir_movimiento(v_mov, 1);
  if p_tipo = 'merma' then delete from public.mermas where id = p_id; else delete from public.consumos_internos where id = p_id; end if;
end;
$$;
revoke execute on function public.fn_eliminar_registro_cocina(text, uuid) from public, anon;

-- #22 · los movimientos de inventario los borra solo admin o compras.
drop policy if exists borrar on public.inventario_movimientos;
create policy borrar on public.inventario_movimientos for delete to authenticated
  using (public.has_any_role('{admin,compras}'::public.user_role[]));

-- #21 #22 · la lista de hoy dice evento, nota, hora, quién y si se puede borrar.
drop function if exists public.fn_registros_cocina(date, date);
create function public.fn_registros_cocina(p_desde date, p_hasta date)
returns table (tipo text, id uuid, fecha date, created_at timestamptz, que text, cantidad numeric, unidad text, costo numeric,
               detalle text, persona text, estado text, sin_stock boolean, evento text, notas text, quien text, puede_borrar boolean)
language sql stable security definer set search_path to 'public', 'pg_temp' as $$
  select 'merma', m.id, m.fecha, m.created_at, coalesce(i.nombre, p.nombre), m.cantidad, m.unidad, m.costo,
         m.motivo, null::text, null::text, m.ingrediente_id is not null and m.descontado < m.cantidad,
         ev.nombre_evento, m.notas, pf.nombre,
         public.has_any_role('{admin}'::public.user_role[])
           or (m.registrado_por = auth.uid() and (m.created_at at time zone 'America/Bogota')::date = (now() at time zone 'America/Bogota')::date)
  from public.mermas m left join public.ingredientes_catalogo i on i.id = m.ingrediente_id left join public.platos_catalogo p on p.id = m.receta_id
  left join public.eventos ev on ev.id = m.evento_id left join public.perfiles pf on pf.user_id = m.registrado_por
  where m.fecha between p_desde and p_hasta
    and public.has_any_role_ver('{admin,produccion,cocina,compras,finanzas,bodega_alimentos}'::public.user_role[])
  union all
  select 'consumo', c.id, c.fecha, c.created_at, coalesce(p.nombre, i.nombre), c.cantidad, c.unidad, c.costo,
         c.notas, c.persona, c.estado, false, null::text, c.notas, pf.nombre,
         c.estado <> 'descontado' and (public.has_any_role('{admin}'::public.user_role[])
           or (c.registrado_por = auth.uid() and (c.created_at at time zone 'America/Bogota')::date = (now() at time zone 'America/Bogota')::date))
  from public.consumos_internos c left join public.platos_catalogo p on p.id = c.receta_id left join public.ingredientes_catalogo i on i.id = c.ingrediente_id
  left join public.perfiles pf on pf.user_id = c.registrado_por
  where c.fecha between p_desde and p_hasta
    and public.has_any_role_ver('{admin,produccion,cocina,finanzas}'::public.user_role[])
  order by 4 desc;
$$;
revoke execute on function public.fn_registros_cocina(date, date) from public, anon;

-- #9 · cocina no lee la tabla personal (tarifas, cédulas): solo nombre e id, y primero quien trabaja hoy.
create or replace function public.fn_personal_para_consumo()
returns table (id uuid, nombre text, hoy boolean)
language plpgsql stable security definer set search_path to 'public', 'pg_temp' as $$
begin
  if not public.has_any_role('{admin,produccion,cocina}'::public.user_role[]) then
    raise exception 'Sin permiso.' using errcode = '42501';
  end if;
  return query
  select p.id, p.nombre_completo,
         exists (select 1 from public.evento_personal ep join public.eventos e on e.id = ep.evento_id
                 where ep.personal_id = p.id and not coalesce(ep.ausente, false) and e.estado <> 'cancelado'
                   and e.fecha_evento between (now() at time zone 'America/Bogota')::date - 1 and (now() at time zone 'America/Bogota')::date + 1)
  from public.personal p
  order by 3 desc, 2;
end;
$$;
revoke execute on function public.fn_personal_para_consumo() from public, anon;

-- #20 · lo producido: qué, cuánto, a qué hora, quién y para qué evento.
create or replace function public.fn_producido(p_desde date, p_hasta date)
returns table (id uuid, receta_id uuid, nombre text, cantidad numeric, unidad text, merma numeric, pesado boolean,
               terminada_at timestamptz, quien text, eventos text)
language plpgsql stable security definer set search_path to 'public', 'pg_temp' as $$
begin
  if not public.has_any_role_ver('{admin,produccion,cocina,bodega_alimentos}'::public.user_role[]) then
    raise exception 'Sin permiso.' using errcode = '42501';
  end if;
  return query
  select pr.id, pr.receta_id, pc.nombre, pr.cantidad_producida, pr.unidad, pr.merma, coalesce(pr.pesado, false),
         coalesce(pr.terminada_at, pr.created_at), pf.nombre,
         (select string_agg(e.nombre_evento, ' · ' order by e.fecha_evento) from public.eventos e where e.id = any(pr.eventos))
  from public.producciones pr join public.platos_catalogo pc on pc.id = pr.receta_id
  left join public.perfiles pf on pf.user_id = pr.registrado_por
  where coalesce(pr.terminada, true) and pr.cantidad_producida is not null
    and (coalesce(pr.terminada_at, pr.created_at) at time zone 'America/Bogota')::date between p_desde and p_hasta
  order by coalesce(pr.terminada_at, pr.created_at) desc;
end;
$$;
revoke execute on function public.fn_producido(date, date) from public, anon;

-- Tanda olvidada · minutos típicos de las tandas pasadas de cada receta (mediana de las últimas 10).
create or replace function public.fn_minutos_tipicos(p_recetas uuid[])
returns table (receta_id uuid, minutos numeric)
language plpgsql stable security definer set search_path to 'public', 'pg_temp' as $$
begin
  if not public.has_any_role_ver('{admin,produccion,cocina}'::public.user_role[]) then
    raise exception 'Sin permiso.' using errcode = '42501';
  end if;
  return query
  select x.receta_id, percentile_cont(0.5) within group (order by x.m)::numeric
  from (select pr.receta_id, t.minutos m, row_number() over (partition by pr.receta_id order by t.terminada_at desc) n
        from public.producciones pr join public.produccion_tandas t on t.id = pr.tanda_id
        where pr.receta_id = any(p_recetas) and t.terminada_at is not null and t.minutos > 0) x
  where x.n <= 10 group by x.receta_id;
end;
$$;
revoke execute on function public.fn_minutos_tipicos(uuid[]) from public, anon;

-- QA3 #14 · las notas de las recetas sin jerga interna ("recorrido #112", "R11").
update public.platos_catalogo
set notas = regexp_replace(notas, '\s*\((recorrido|R[0-9]+|QA[0-9])[^)]*\)', '', 'gi')
where notas ~* '\((recorrido|R[0-9]+|QA[0-9])[^)]*\)';

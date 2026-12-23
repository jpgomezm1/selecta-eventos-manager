-- QA4 cocina (2026-12-23)
-- #18 El despacho suelta lo reservado para el evento (y deshacer lo devuelve).
-- #19 El despacho no pide insumos sin inventario (agua de la llave).
-- #11 "Falta pedir" descuenta lo libre y redondea hacia arriba lo que va por unidad.
-- #23 La bodega de alimentos lee los renglones de los movimientos.
-- #1  Deshacer una producción no deja la tanda vacía (sus minutos ensuciaban la mano de obra).

alter table public.evento_despachos add column if not exists reserva_liberada numeric not null default 0;

-- #18 fn_despachar: después de descontar el stock, baja la reserva del evento.
do $$
declare d text;
begin
  d := pg_get_functiondef('public.fn_despachar(uuid, jsonb)'::regprocedure);
  if position('reserva_liberada' in d) = 0 then
    d := replace(d, 'declare x jsonb; v_mov uuid; v_n int := 0; v_nombre text; v_cant numeric;',
                    'declare x jsonb; v_mov uuid; v_n int := 0; v_nombre text; v_cant numeric; v_lib numeric;');
    d := replace(d, $r$    v_mov := null;
    if x->>'grupo' <> 'plato' then$r$, $r$    v_mov := null; v_lib := 0;
    if x->>'grupo' <> 'plato' then
      select r.cantidad into v_lib from public.insumo_reservas r
      where r.evento_id = p_evento and r.ingrediente_id = (x->>'item_id')::uuid for update;
      v_lib := least(coalesce(v_lib, 0), v_cant);
      if v_lib > 0 then
        update public.insumo_reservas set cantidad = cantidad - v_lib, updated_at = now()
        where evento_id = p_evento and ingrediente_id = (x->>'item_id')::uuid;
        delete from public.insumo_reservas where evento_id = p_evento and ingrediente_id = (x->>'item_id')::uuid and cantidad <= 0;
      end if;$r$);
    d := replace(d, $r$    insert into public.evento_despachos (evento_id, grupo, item_id, cantidad, movimiento_id)
    values (p_evento, x->>'grupo', (x->>'item_id')::uuid, v_cant, v_mov);$r$,
                    $r$    insert into public.evento_despachos (evento_id, grupo, item_id, cantidad, movimiento_id, reserva_liberada)
    values (p_evento, x->>'grupo', (x->>'item_id')::uuid, v_cant, v_mov, v_lib);$r$);
    if position('reserva_liberada)' in d) = 0 or position('v_lib numeric' in d) = 0 or position('v_lib := least' in d) = 0 then
      raise exception 'fn_despachar no tiene la forma esperada';
    end if;
    execute d;
  end if;
end $$;

-- #18 fn_deshacer_despacho: devuelve la reserva que soltó el despacho.
do $$
declare d text;
begin
  d := pg_get_functiondef('public.fn_deshacer_despacho(uuid, text, uuid)'::regprocedure);
  if position('reserva_liberada' in d) = 0 then
    d := replace(d, $r$  for r in select id, movimiento_id from public.evento_despachos where evento_id = p_evento and grupo = p_grupo and item_id = p_item loop
    perform public._fn_revertir_movimiento(r.movimiento_id, 1);$r$,
                    $r$  for r in select id, movimiento_id, reserva_liberada from public.evento_despachos where evento_id = p_evento and grupo = p_grupo and item_id = p_item loop
    perform public._fn_revertir_movimiento(r.movimiento_id, 1);
    if coalesce(r.reserva_liberada, 0) > 0 and exists (select 1 from public.eventos where id = p_evento and estado <> 'cancelado') then
      insert into public.insumo_reservas (evento_id, ingrediente_id, cantidad)
      values (p_evento, p_item, r.reserva_liberada)
      on conflict (evento_id, ingrediente_id) do update set cantidad = public.insumo_reservas.cantidad + excluded.cantidad, updated_at = now();
    end if;$r$);
    if position('reserva_liberada' in d) = 0 then raise exception 'fn_deshacer_despacho no tiene la forma esperada'; end if;
    execute d;
  end if;
end $$;

-- #19 fn_despacho_evento: sin insumos que no se inventarían.
do $$
declare d text;
begin
  d := pg_get_functiondef('public.fn_despacho_evento(uuid)'::regprocedure);
  if position('sin_inventario' in d) = 0 then
    d := replace(d, $r$    where m.lugar <> 'cocina'
  ), agg$r$, $r$    where m.lugar <> 'cocina' and not coalesce(ic.sin_inventario, false)
  ), agg$r$);
    if position('sin_inventario' in d) = 0 then raise exception 'fn_despacho_evento no tiene la forma esperada'; end if;
    execute d;
  end if;
end $$;

-- #1 fn_eliminar_produccion: borra la tanda si quedó vacía.
do $$
declare d text;
begin
  d := pg_get_functiondef('public.fn_eliminar_produccion(uuid)'::regprocedure);
  if position('produccion_tandas' in d) = 0 then
    d := replace(d, $r$  delete from public.producciones where id = p_id;
end;$r$, $r$  delete from public.producciones where id = p_id;
  if pr.tanda_id is not null then
    delete from public.produccion_tandas t where t.id = pr.tanda_id
      and not exists (select 1 from public.producciones p where p.tanda_id = t.id);
  end if;
end;$r$);
    if position('produccion_tandas' in d) = 0 then raise exception 'fn_eliminar_produccion no tiene la forma esperada'; end if;
    execute d;
  end if;
end $$;

-- #11 fn_stock_insumos: lo que falta pedir, descontando lo libre; por unidad, hacia arriba.
create or replace function public.fn_stock_insumos()
returns table(ingrediente_id uuid, stock numeric, comprometido numeric, libre numeric, reservas jsonb, por_comprar numeric, sin_inventario boolean)
language sql stable security definer set search_path to 'public', 'pg_temp' as $function$
  with pc as (
    select it.ingrediente_id, sum(it.cantidad) as cant
    from public.solicitud_compra_items it
    join public.solicitudes_compra s on s.id = it.solicitud_id
    left join public.eventos e on e.id = s.evento_id
    where s.estado in ('pendiente', 'en_compra') and it.pedido_id is null
      and coalesce(e.fecha_evento, s.fecha_requerida, current_date) >= current_date
    group by it.ingrediente_id
  ), base as (
    select i.id, coalesce(i.stock_actual, 0) st, coalesce(sum(r.cantidad), 0) comp,
           coalesce(jsonb_agg(jsonb_build_object('evento_id', e.id, 'evento', e.nombre_evento, 'fecha', e.fecha_evento, 'cantidad', r.cantidad)
                              order by e.fecha_evento) filter (where r.evento_id is not null), '[]'::jsonb) res,
           coalesce(max(pc.cant), 0) pend, i.sin_inventario sin, i.unidad
    from public.ingredientes_catalogo i
    left join public.insumo_reservas r on r.ingrediente_id = i.id
    left join public.eventos e on e.id = r.evento_id
    left join pc on pc.ingrediente_id = i.id
    where auth.uid() is not null
    group by i.id, i.stock_actual, i.sin_inventario, i.unidad
  )
  select b.id, b.st, b.comp, b.st - b.comp, b.res,
         case when b.sin then 0
              when lower(coalesce(b.unidad, '')) in ('und', 'unidad', 'unidades', 'u')
                then greatest(0, ceil(b.pend - greatest(b.st - b.comp, 0) - 0.001))
              else round(greatest(0, b.pend - greatest(b.st - b.comp, 0)), 2) end,
         b.sin
  from base b;
$function$;
revoke execute on function public.fn_stock_insumos() from public, anon;
grant execute on function public.fn_stock_insumos() to authenticated;

-- #23 la bodega de alimentos lee los renglones de los movimientos (ya lee los movimientos).
drop policy if exists leer on public.inventario_mov_items;
create policy leer on public.inventario_mov_items for select
  using (public.has_any_role('{admin,compras,produccion,bodega_alimentos}'::public.user_role[]));

-- QA3 cocina, bloque 1 · núcleo (decisiones de JP del 22-dic):
--  #1  lo usado sin stock se descuenta igual: el inventario queda en negativo (en rojo) y se compensa al producir o recibir.
--  #6  los movimientos de producción llevan la fecha en que se hicieron, no la del plan.
--  #7  el rinde y las porciones solo aprenden de lo que se pesó (producciones.pesado), promedio de las últimas 3 pesadas;
--      si el rinde cambia más de 20 % no se aplica solo: fn_terminar_produccion lo devuelve y producción confirma (fn_aplicar_rinde).
--  #8  no se acepta que salga más de 10 veces lo planeado.
--  #15 sacar un plato de la tanda devuelve también lo reservado para el evento (produccion_insumos.reservas_liberadas).

alter table public.producciones add column if not exists pesado boolean not null default false;
alter table public.produccion_insumos add column if not exists reservas_liberadas jsonb not null default '[]'::jsonb;

-- #1 · descontar todo, aunque no alcance
create or replace function public._fn_descontar_stock(p_mov uuid, p_ingrediente uuid, p_cantidad numeric)
returns numeric language plpgsql security definer set search_path to 'public', 'pg_temp' as $$
declare v_stock numeric; v_costo numeric;
begin
  if coalesce(p_cantidad, 0) <= 0 then return 0; end if;
  select coalesce(stock_actual, 0), coalesce(costo_por_unidad, 0) into v_stock, v_costo
  from public.ingredientes_catalogo where id = p_ingrediente for update;
  if not found then return 0; end if;
  update public.ingredientes_catalogo set stock_actual = v_stock - p_cantidad where id = p_ingrediente;
  insert into public.inventario_mov_items (movimiento_id, ingrediente_id, cantidad, costo_unitario)
  values (p_mov, p_ingrediente, p_cantidad, v_costo);
  return p_cantidad;
end;
$$;
revoke execute on function public._fn_descontar_stock(uuid, uuid, numeric) from public, anon, authenticated;

do $$
declare v text; n text;
begin
  -- revertir y deshacer factura: sin piso en 0 (el stock negativo es una deuda real)
  v := pg_get_functiondef('public._fn_revertir_movimiento(uuid, integer)'::regprocedure);
  n := replace(v, 'set stock_actual = greatest(coalesce(stock_actual, 0) + p_signo * it.cantidad, 0) where', 'set stock_actual = coalesce(stock_actual, 0) + p_signo * it.cantidad where');
  if n = v then raise exception '_fn_revertir_movimiento: no aplicó'; end if;
  execute n;

  v := pg_get_functiondef('public._fn_deshacer_factura_al_inventario(uuid)'::regprocedure);
  n := replace(v, 'set stock_actual = greatest(coalesce(stock_actual, 0) - x.cant, 0) where', 'set stock_actual = coalesce(stock_actual, 0) - x.cant where');
  if n = v then raise exception '_fn_deshacer_factura_al_inventario: no aplicó'; end if;
  execute n;

  -- entrada de la preparación: fecha real
  v := pg_get_functiondef('public._fn_entrada_preparacion(uuid)'::regprocedure);
  n := replace(v, 'values (''produccion'', pr.fecha, ''confirmado''', 'values (''produccion'', (now() at time zone ''America/Bogota'')::date, ''confirmado''');
  if n = v then raise exception '_fn_entrada_preparacion: no aplicó'; end if;
  execute n;

  -- porciones: solo de lo pesado
  v := pg_get_functiondef('public.fn_aprender_porciones(uuid)'::regprocedure);
  n := replace(v, 'or pr.cantidad_producida <= 0 then return null; end if;', 'or pr.cantidad_producida <= 0 or not pr.pesado then return null; end if;');
  if n = v then raise exception 'fn_aprender_porciones: no aplicó'; end if;
  execute n;
end $$;

-- #1 #6 #15 · consumo de la producción
create or replace function public.fn_aplicar_consumo_produccion(p_produccion_id uuid)
returns void language plpgsql security definer set search_path to 'public', 'pg_temp' as $$
declare pr record; it record; v_stock numeric; v_disp numeric; v_mov uuid; r record; v_pend numeric; k numeric;
        v_falta numeric; su record; v_ss numeric; v_lib jsonb; v_costo numeric;
begin
  select * into pr from public.producciones where id = p_produccion_id;
  if not found or pr.movimiento_id is not null then return; end if;

  insert into public.inventario_movimientos (tipo, fecha, estado, evento_id, notas)
  values ('uso', (now() at time zone 'America/Bogota')::date, 'confirmado', case when array_length(pr.eventos, 1) = 1 then pr.eventos[1] end,
          'Producción: ' || (select nombre from public.platos_catalogo where id = pr.receta_id))
  returning id into v_mov;

  for it in select * from public.produccion_insumos where produccion_id = pr.id and cantidad_usada > 0 loop
    v_lib := '[]'::jsonb;
    select coalesce(stock_actual, 0), coalesce(costo_por_unidad, 0) into v_stock, v_costo
    from public.ingredientes_catalogo where id = it.ingrediente_id for update;
    v_disp := least(it.cantidad_usada, greatest(v_stock, 0));
    v_falta := it.cantidad_usada - v_disp;

    -- Sustituto recibido para estos eventos: cubre lo que falta del original antes de dejarlo en negativo.
    for su in
      select ir.evento_id, ir.ingrediente_id, ir.cantidad from public.insumo_reservas ir join public.eventos e on e.id = ir.evento_id
      where ir.evento_id = any(pr.eventos)
        and ir.ingrediente_id in (select rci.ingrediente_id from public.recepcion_compra_items rci
                                  join public.compra_costo_eventos cce on cce.recepcion_item_id = rci.id and cce.evento_id = ir.evento_id
                                  where rci.sustituye_ingrediente_id = it.ingrediente_id)
      order by e.fecha_evento
    loop
      exit when v_falta <= 0.0005;
      select coalesce(stock_actual, 0) into v_ss from public.ingredientes_catalogo where id = su.ingrediente_id for update;
      k := least(v_falta, su.cantidad, greatest(v_ss, 0));
      continue when k <= 0;
      update public.ingredientes_catalogo set stock_actual = v_ss - k where id = su.ingrediente_id;
      insert into public.inventario_mov_items (movimiento_id, ingrediente_id, cantidad, costo_unitario)
      values (v_mov, su.ingrediente_id, k, coalesce((select costo_por_unidad from public.ingredientes_catalogo where id = su.ingrediente_id), 0));
      if su.cantidad - k <= 0.0005 then
        delete from public.insumo_reservas where evento_id = su.evento_id and ingrediente_id = su.ingrediente_id;
      else
        update public.insumo_reservas set cantidad = cantidad - k, updated_at = now() where evento_id = su.evento_id and ingrediente_id = su.ingrediente_id;
      end if;
      v_lib := v_lib || jsonb_build_object('e', su.evento_id, 'i', su.ingrediente_id, 'c', k);
      v_falta := v_falta - k;
    end loop;

    -- El original se descuenta completo menos lo que cubrió el sustituto (puede quedar en negativo).
    k := v_disp + v_falta;
    if k > 0 then
      update public.ingredientes_catalogo set stock_actual = v_stock - k where id = it.ingrediente_id;
      insert into public.inventario_mov_items (movimiento_id, ingrediente_id, cantidad, costo_unitario)
      values (v_mov, it.ingrediente_id, k, v_costo);
    end if;

    v_pend := it.cantidad_usada;
    for r in
      select ir.evento_id, ir.cantidad from public.insumo_reservas ir join public.eventos e on e.id = ir.evento_id
      where ir.ingrediente_id = it.ingrediente_id and ir.evento_id = any(pr.eventos) order by e.fecha_evento
    loop
      exit when v_pend <= 0;
      k := least(r.cantidad, v_pend);
      if r.cantidad - k <= 0.0005 then
        delete from public.insumo_reservas where evento_id = r.evento_id and ingrediente_id = it.ingrediente_id;
      else
        update public.insumo_reservas set cantidad = cantidad - k, updated_at = now() where evento_id = r.evento_id and ingrediente_id = it.ingrediente_id;
      end if;
      v_lib := v_lib || jsonb_build_object('e', r.evento_id, 'i', it.ingrediente_id, 'c', k);
      v_pend := v_pend - k;
    end loop;

    update public.produccion_insumos
    set descontado = v_disp + v_falta, reservas_liberadas = v_lib
    where id = it.id;
  end loop;

  if not exists (select 1 from public.inventario_mov_items where movimiento_id = v_mov) then
    delete from public.inventario_movimientos where id = v_mov;
    v_mov := null;
  end if;
  update public.producciones set movimiento_id = coalesce(v_mov, '00000000-0000-0000-0000-000000000000'::uuid) where id = pr.id;
end;
$$;

-- #15 · deshacer devuelve también la reserva del evento
create or replace function public.fn_eliminar_produccion(p_id uuid)
returns void language plpgsql security definer set search_path to 'public', 'pg_temp' as $$
declare pr record; it record; x jsonb;
begin
  if not public.has_any_role('{admin,produccion,cocina}'::public.user_role[]) then
    raise exception 'Solo cocina corrige la producción.' using errcode = '42501';
  end if;
  select * into pr from public.producciones where id = p_id and created_at::date >= (now() at time zone 'America/Bogota')::date - 1;
  if not found then raise exception 'Solo se borra un registro de hoy o de ayer.'; end if;
  for it in select ingrediente_id, sum(cantidad) as descontado from public.inventario_mov_items
            where movimiento_id = pr.movimiento_id group by ingrediente_id loop
    update public.ingredientes_catalogo set stock_actual = coalesce(stock_actual, 0) + it.descontado where id = it.ingrediente_id;
  end loop;
  for x in select jsonb_array_elements(reservas_liberadas) from public.produccion_insumos where produccion_id = p_id loop
    continue when coalesce((x->>'c')::numeric, 0) <= 0;
    continue when not exists (select 1 from public.eventos where id = (x->>'e')::uuid and estado <> 'cancelado');
    insert into public.insumo_reservas (evento_id, ingrediente_id, cantidad)
    values ((x->>'e')::uuid, (x->>'i')::uuid, (x->>'c')::numeric)
    on conflict (evento_id, ingrediente_id) do update set cantidad = public.insumo_reservas.cantidad + excluded.cantidad, updated_at = now();
  end loop;
  delete from public.mermas where produccion_id = p_id and motivo = 'produccion';
  if pr.movimiento_id is not null then
    delete from public.inventario_mov_items where movimiento_id = pr.movimiento_id;
    delete from public.inventario_movimientos where id = pr.movimiento_id;
  end if;
  perform public._fn_revertir_movimiento(pr.entrada_mov_id, -1);
  delete from public.producciones where id = p_id;
end;
$$;

-- #7 · rinde solo de lo pesado, promedio de las últimas 3; si cambia más de 20 % espera confirmación
drop function if exists public._fn_aprender_rinde(uuid);
create or replace function public._fn_aprender_rinde(p_produccion uuid, p_forzar boolean default false)
returns numeric language plpgsql security definer set search_path to 'public', 'pg_temp' as $$
declare pr record; ic record; v_rinde numeric;
begin
  select * into pr from public.producciones where id = p_produccion;
  if not found or not pr.pesado then return null; end if;
  select * into ic from public.ingredientes_catalogo where receta_id = pr.receta_id and unidad = pr.unidad;
  if not found then return null; end if;
  select avg(m.rinde) into v_rinde from (
    select x.cantidad_producida / (
             select percentile_cont(0.5) within group (order by pi.cantidad_usada / i.cantidad)
             from public.produccion_insumos pi
             join public.plato_ingredientes i on i.plato_id = x.receta_id and i.ingrediente_id = pi.ingrediente_id
             where pi.produccion_id = x.id and pi.cantidad_usada > 0 and i.cantidad > 0
           ) as rinde
    from public.producciones x
    where x.receta_id = pr.receta_id and x.unidad = pr.unidad and x.cantidad_producida > 0 and x.pesado
    order by x.created_at desc limit 3
  ) m where m.rinde > 0;
  if v_rinde is null or v_rinde <= 0 then return null; end if;
  v_rinde := round(v_rinde, 1);
  if not p_forzar and coalesce(ic.rinde_receta, 0) > 0 and abs(v_rinde / ic.rinde_receta - 1) > 0.2 then
    return v_rinde;  -- no se aplica: producción decide
  end if;
  update public.ingredientes_catalogo set rinde_receta = v_rinde, rinde_aprendido = true where id = ic.id;
  update public.ingredientes_catalogo set costo_por_unidad = coalesce(public._fn_costo_preparacion(id), costo_por_unidad) where id = ic.id;
  return v_rinde;
end;
$$;
revoke execute on function public._fn_aprender_rinde(uuid, boolean) from public, anon, authenticated;

-- #7 #8 · terminar: "pesado" decide si enseña; devuelve el rinde para que producción confirme un cambio grande
drop function if exists public.fn_terminar_produccion(uuid, numeric, numeric, text);
create or replace function public.fn_terminar_produccion(p_id uuid, p_producida numeric, p_merma numeric, p_notas text, p_pesado boolean default false)
returns jsonb language plpgsql security definer set search_path to 'public', 'pg_temp' as $$
declare pr record; t record; v_solo boolean; v_min numeric; v_costo numeric; ic record; v_antes numeric; v_nuevo numeric; v_despues numeric;
begin
  if not public.has_any_role('{admin,produccion,cocina}'::public.user_role[]) then
    raise exception 'Solo cocina registra la producción.' using errcode = '42501';
  end if;
  select * into pr from public.producciones where id = p_id for update;
  if not found or pr.terminada then raise exception 'Ese plato ya está terminado.'; end if;
  if coalesce(p_producida, -1) < 0 then raise exception 'Escribe cuánto salió.'; end if;
  if p_producida > greatest(pr.cantidad_planeada, 1) * 10 then
    raise exception 'Salió % % y se planearon %: revisa el número (¿gramos en vez de kilos?).',
      regexp_replace(round(p_producida, 1)::text, '\.0$', ''), pr.unidad, regexp_replace(round(pr.cantidad_planeada, 1)::text, '\.0$', '') using errcode = '22023';
  end if;
  if coalesce(p_merma, 0) < 0 or coalesce(p_merma, 0) > greatest(pr.cantidad_planeada, p_producida, 1) * 2 then
    raise exception 'Revisa la merma: % %.', p_merma, pr.unidad using errcode = '22023';
  end if;
  select * into t from public.produccion_tandas where id = pr.tanda_id;
  v_solo := (select count(*) from public.producciones where tanda_id = pr.tanda_id) = 1;
  v_min := round(extract(epoch from now() - t.iniciada_at) / 60);
  update public.producciones set cantidad_producida = p_producida, merma = coalesce(p_merma, 0), terminada = true, terminada_at = now(),
    notas = coalesce(nullif(trim(p_notas), ''), notas), pesado = coalesce(p_pesado, false),
    minutos = case when v_solo and v_min >= 1 then v_min end,
    personas = case when v_solo and v_min >= 1 then t.personas end
  where id = p_id;
  perform public._fn_entrada_preparacion(p_id);
  select * into ic from public.ingredientes_catalogo where receta_id = pr.receta_id and unidad = pr.unidad;
  v_antes := ic.rinde_receta;
  v_nuevo := public._fn_aprender_rinde(p_id);
  v_despues := (select rinde_receta from public.ingredientes_catalogo where id = ic.id);
  perform public.fn_aprender_porciones(p_id);
  if coalesce(p_merma, 0) > 0 then
    select coalesce(sum(pi.cantidad_usada * coalesce(ic2.costo_por_unidad, 0)), 0) / nullif(pr.cantidad_planeada, 0) * p_merma into v_costo
    from public.produccion_insumos pi join public.ingredientes_catalogo ic2 on ic2.id = pi.ingrediente_id where pi.produccion_id = p_id;
    insert into public.mermas (receta_id, cantidad, unidad, motivo, costo, descontado, evento_id, produccion_id, notas)
    values (pr.receta_id, p_merma, pr.unidad, 'produccion', round(coalesce(v_costo, 0)), 0,
            case when cardinality(pr.eventos) = 1 then pr.eventos[1] end, p_id, 'Merma al producir');
  end if;
  if not exists (select 1 from public.producciones where tanda_id = pr.tanda_id and not terminada) then
    update public.produccion_tandas set terminada_at = now(), minutos = greatest(round(extract(epoch from now() - iniciada_at) / 60), 1) where id = pr.tanda_id;
  end if;
  return jsonb_build_object(
    'preparacion', ic.nombre, 'unidad', pr.unidad,
    'rinde_antes', v_antes, 'rinde_nuevo', v_nuevo,
    'pendiente', v_nuevo is not null and v_despues is distinct from v_nuevo);
end;
$$;
revoke execute on function public.fn_terminar_produccion(uuid, numeric, numeric, text, boolean) from public, anon;

create or replace function public.fn_aplicar_rinde(p_produccion uuid)
returns numeric language plpgsql security definer set search_path to 'public', 'pg_temp' as $$
begin
  if not public.has_any_role('{admin,produccion,cocina}'::public.user_role[]) then
    raise exception 'Solo cocina cambia el rinde.' using errcode = '42501';
  end if;
  return public._fn_aprender_rinde(p_produccion, true);
end;
$$;
revoke execute on function public.fn_aplicar_rinde(uuid) from public, anon;

-- formato del número en el aviso (aplicado aparte el mismo día)

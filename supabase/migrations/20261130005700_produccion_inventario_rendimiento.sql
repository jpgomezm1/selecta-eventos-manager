-- F2.3.6 · Consumo de inventario al producir · F2.3.5 · rendimiento y merma aprendidos.
-- Registrar una tanda descuenta del stock lo usado (sin dejarlo negativo: lo que no había
-- queda como "consumo sin stock" para revisar), libera la reserva de los eventos de la tanda
-- y, si la receta no tiene porciones, las aprende de esta producción. Borrar un registro
-- devuelve lo descontado.

alter table public.produccion_insumos add column if not exists descontado numeric not null default 0;
alter table public.producciones add column if not exists movimiento_id uuid;
alter table public.platos_catalogo add column if not exists porciones_aprendidas boolean not null default false;

insert into public.parametros (clave, valor, alcance, area, descripcion, unidad, valor_por_defecto)
select 'produccion_desviacion_pct', '15'::jsonb, 'global', 'Eventos',
       'Alerta cuando una tanda rinde más o menos que lo planeado por encima de este porcentaje', '%', '15'::jsonb
where not exists (select 1 from public.parametros where clave = 'produccion_desviacion_pct' and alcance = 'global');

create or replace function public.fn_aplicar_consumo_produccion(p_produccion_id uuid)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare pr record; it record; v_stock numeric; v_desc numeric; v_mov uuid; v_res numeric; r record; v_pend numeric; k numeric;
begin
  select * into pr from public.producciones where id = p_produccion_id;
  if not found or pr.movimiento_id is not null then return; end if;

  insert into public.inventario_movimientos (tipo, fecha, estado, evento_id, notas)
  values ('uso', pr.fecha, 'confirmado', case when array_length(pr.eventos, 1) = 1 then pr.eventos[1] end,
          'Producción: ' || (select nombre from public.platos_catalogo where id = pr.receta_id))
  returning id into v_mov;

  for it in select * from public.produccion_insumos where produccion_id = pr.id and cantidad_usada > 0 loop
    select coalesce(stock_actual, 0) into v_stock from public.ingredientes_catalogo where id = it.ingrediente_id for update;
    v_desc := least(it.cantidad_usada, greatest(v_stock, 0));
    if v_desc > 0 then
      update public.ingredientes_catalogo set stock_actual = v_stock - v_desc where id = it.ingrediente_id;
      insert into public.inventario_mov_items (movimiento_id, ingrediente_id, cantidad, costo_unitario)
      values (v_mov, it.ingrediente_id, v_desc, coalesce((select costo_por_unidad from public.ingredientes_catalogo where id = it.ingrediente_id), 0));
    end if;
    update public.produccion_insumos set descontado = v_desc where id = it.id;

    -- Liberar la reserva de los eventos de la tanda (hasta lo usado, en el orden de sus fechas).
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
      v_pend := v_pend - k;
    end loop;
  end loop;

  if not exists (select 1 from public.inventario_mov_items where movimiento_id = v_mov) then
    delete from public.inventario_movimientos where id = v_mov;
    v_mov := null;
  end if;
  update public.producciones set movimiento_id = coalesce(v_mov, '00000000-0000-0000-0000-000000000000'::uuid) where id = pr.id;
end;
$$;
revoke execute on function public.fn_aplicar_consumo_produccion(uuid) from public, anon, authenticated;

-- Porciones aprendidas: si la receta no tiene porciones, con cuántas "recetas base" se hizo
-- la tanda (insumo usado ÷ cantidad de la receta) se deduce cuánto rinde una receta.
create or replace function public.fn_aprender_porciones(p_produccion_id uuid)
returns numeric
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare pr record; v_veces numeric; v_porciones numeric;
begin
  select p.*, pc.porciones_receta into pr from public.producciones p join public.platos_catalogo pc on pc.id = p.receta_id where p.id = p_produccion_id;
  if not found or (pr.porciones_receta is not null and pr.porciones_receta > 0) or pr.cantidad_producida <= 0 then return null; end if;
  select percentile_cont(0.5) within group (order by pi.cantidad_usada / i.cantidad) into v_veces
  from public.produccion_insumos pi
  join public.plato_ingredientes i on i.plato_id = pr.receta_id and i.ingrediente_id = pi.ingrediente_id
  where pi.produccion_id = pr.id and pi.cantidad_usada > 0 and i.cantidad > 0;
  if v_veces is null or v_veces <= 0 then return null; end if;
  v_porciones := round(pr.cantidad_producida / v_veces, 2);
  if v_porciones <= 0 then return null; end if;
  update public.platos_catalogo set porciones_receta = v_porciones, porciones_aprendidas = true where id = pr.receta_id;
  return v_porciones;
end;
$$;
revoke execute on function public.fn_aprender_porciones(uuid) from public, anon, authenticated;

-- Registrar: ahora descuenta inventario y aprende porciones. Misma firma.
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
  perform public.fn_aplicar_consumo_produccion(v_id);
  perform public.fn_aprender_porciones(v_id);
  return v_id;
end;
$$;

-- Borrar devuelve al inventario lo descontado.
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
  delete from public.producciones where id = p_id;
end;
$$;

-- Rendimiento aprendido de una receta.
create or replace function public.fn_rendimiento_receta(p_receta_id uuid)
returns table (producciones bigint, rendimiento_pct numeric, merma_pct numeric, minutos_prom numeric,
               ultima date, porciones_aprendidas boolean, consumo_sin_stock bigint)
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
          where x.receta_id = p_receta_id and pi.descontado < pi.cantidad_usada)
  from public.producciones p
  where p.receta_id = p_receta_id and auth.uid() is not null;
$$;
revoke execute on function public.fn_rendimiento_receta(uuid) from public, anon;
grant execute on function public.fn_rendimiento_receta(uuid) to authenticated;

-- B3 · Compras reales al circuito de costo.
--   1. La factura del correo entra sola al inventario (desde `compras_pagadas_hasta`): cada línea asociada a un
--      insumo es una recepción sin pedido. Su costo se reparte solo entre los eventos que la necesitan (regla de JP:
--      nunca a mano), en proporción a lo que le falta a cada uno según la orden del evento (receta × invitados),
--      eventos que caen entre el día anterior a la factura y `compras_ventana_evento_dias` después. Lo que sobra
--      queda en inventario. Si después bodega recibe un pedido con esa misma factura, la entrada automática se
--      deshace para no contarla dos veces.
--   2. Sustitutos: en la recepción de un pedido, un renglón puede llegar como otro insumo. El stock entra al
--      sustituto; el pedido da el renglón por cubierto y el costo del evento queda en el insumo que necesitaba.
--   3. Cerrar un pedido con faltantes puede devolver lo que falta a la bandeja de compras.
--   4. El proveedor que vende cada insumo (aprendido de las facturas) llega a la bandeja: `ingrediente_proveedores`.

insert into public.parametros (clave, valor, alcance, area, unidad, valor_por_defecto, descripcion)
select 'compras_ventana_evento_dias', '7'::jsonb, 'global', 'Compras', 'días', '7'::jsonb,
       'Una compra que llega por factura se reparte entre los eventos de los días siguientes (hasta este número de días)'
where not exists (select 1 from public.parametros where clave = 'compras_ventana_evento_dias');

alter table public.recepciones_compra alter column pedido_id drop not null;
alter table public.recepciones_compra add column if not exists factura_compra_id uuid references public.facturas_compra(id) on delete cascade;
create unique index if not exists recepciones_compra_factura_uq on public.recepciones_compra (factura_compra_id) where factura_compra_id is not null;
alter table public.recepcion_compra_items alter column pedido_item_id drop not null;
alter table public.recepcion_compra_items add column if not exists factura_item_id uuid references public.facturas_compra_items(id) on delete set null;
alter table public.recepcion_compra_items add column if not exists sustituye_ingrediente_id uuid references public.ingredientes_catalogo(id);
create unique index if not exists recepcion_compra_items_factura_item_uq on public.recepcion_compra_items (factura_item_id) where factura_item_id is not null;
alter table public.inventario_movimientos add column if not exists recepcion_id uuid references public.recepciones_compra(id) on delete set null;

-- Reparte una línea recibida entre los eventos cercanos que la necesitan (lo que le falta a cada uno).
create or replace function public._fn_repartir_compra_eventos(p_ri uuid, p_fecha date)
returns numeric language plpgsql security definer set search_path = public, pg_temp as $$
declare ri record; v_dias int := coalesce((public.get_parametro('compras_ventana_evento_dias') #>> '{}')::int, 7);
        v_total numeric; v_asignable numeric; v_q numeric; v_hecho numeric := 0; s record;
begin
  select * into ri from public.recepcion_compra_items where id = p_ri;
  if not found or ri.cantidad <= 0 then return 0; end if;
  create temp table if not exists _falta_evento (evento_id uuid, falta numeric) on commit drop;
  delete from _falta_evento;
  insert into _falta_evento
  select e.id, greatest(n.cantidad - coalesce((select sum(c.cantidad) from public.compra_costo_eventos c
                                               where c.evento_id = e.id and c.ingrediente_id = ri.ingrediente_id), 0), 0)
  from public.eventos e
  cross join lateral public.fn_necesidades_evento(e.id) n
  where e.estado in ('confirmado', 'congelado', 'en_ejecucion')
    and e.fecha_evento between p_fecha - 1 and p_fecha + v_dias
    and n.ingrediente_id = ri.ingrediente_id;
  select coalesce(sum(falta), 0) into v_total from _falta_evento;
  if v_total <= 0 then return 0; end if;
  v_asignable := least(ri.cantidad, v_total);
  for s in select * from _falta_evento where falta > 0 loop
    v_q := round(v_asignable * s.falta / v_total, 3);
    if v_q <= 0 then continue; end if;
    insert into public.compra_costo_eventos (recepcion_item_id, evento_id, ingrediente_id, cantidad, costo)
    values (p_ri, s.evento_id, ri.ingrediente_id, v_q, round(ri.costo_total * v_q / ri.cantidad));
    insert into public.insumo_reservas (evento_id, ingrediente_id, cantidad)
    values (s.evento_id, ri.ingrediente_id, v_q)
    on conflict (evento_id, ingrediente_id) do update set cantidad = insumo_reservas.cantidad + excluded.cantidad, updated_at = now();
    v_hecho := v_hecho + v_q;
  end loop;
  return v_hecho;
end $$;

-- La factura del correo al inventario: solo las líneas asociadas que no hayan entrado. Devuelve cuántas entraron.
create or replace function public._fn_factura_al_inventario(p_factura uuid)
returns int language plpgsql security definer set search_path = public, pg_temp as $$
declare f record; v_corte date := nullif(public.get_parametro('compras_pagadas_hasta') #>> '{}', '')::date;
        v_rec uuid; v_mov uuid; it record; v_cant numeric; v_costo numeric; v_ri uuid; n int := 0;
begin
  select * into f from public.facturas_compra where id = p_factura;
  if not found or f.tipo <> 'factura' or f.fecha is null or (v_corte is not null and f.fecha < v_corte) then return 0; end if;
  -- Ya la recibió bodega contra un pedido: no entra dos veces.
  if exists (select 1 from public.cuentas_por_pagar c where c.id = f.cuenta_por_pagar_id and (c.recepcion_id is not null or c.origen = 'recepcion'))
     or exists (select 1 from public.recepciones_compra r join public.pedidos_compra pc on pc.id = r.pedido_id
                where pc.proveedor_id = f.proveedor_id and public.fn_mismo_numero_factura(r.numero_factura, f.numero)) then
    return 0;
  end if;
  select id into v_rec from public.recepciones_compra where factura_compra_id = f.id;
  for it in
    select i.* from public.facturas_compra_items i
    where i.factura_id = f.id and i.ingrediente_id is not null and coalesce(i.factor, 0) > 0 and coalesce(i.cantidad, 0) > 0
      and not exists (select 1 from public.recepcion_compra_items ri where ri.factura_item_id = i.id)
    order by i.linea
  loop
    if v_rec is null then
      insert into public.recepciones_compra (pedido_id, fecha, numero_factura, total_factura, factura_path, notas, factura_compra_id)
      values (null, f.fecha, f.numero, f.total, coalesce(f.pdf_path, f.xml_path), 'Entró sola desde la factura del correo', f.id)
      returning id into v_rec;
    end if;
    if v_mov is null then
      insert into public.inventario_movimientos (tipo, fecha, estado, proveedor_id, notas, factura_url, recepcion_id)
      values ('compra', f.fecha, 'borrador', f.proveedor_id, 'Factura ' || coalesce(f.numero, 's/n') || ' (llegó por correo)',
              coalesce(f.pdf_path, f.xml_path), v_rec)
      returning id into v_mov;
    end if;
    v_cant := round(it.cantidad * it.factor, 3);
    v_costo := round(greatest(coalesce(it.subtotal, it.cantidad * it.precio_unitario, 0), 0));
    if v_cant <= 0 then continue; end if;
    insert into public.recepcion_compra_items (recepcion_id, pedido_item_id, ingrediente_id, cantidad, costo_total, factura_item_id)
    values (v_rec, null, it.ingrediente_id, v_cant, v_costo, it.id) returning id into v_ri;
    insert into public.inventario_mov_items (movimiento_id, ingrediente_id, cantidad, costo_unitario)
    values (v_mov, it.ingrediente_id, v_cant, round(v_costo / v_cant, 4));
    perform public._fn_repartir_compra_eventos(v_ri, f.fecha);
    n := n + 1;
  end loop;
  if v_mov is not null then perform public.fn_inventario_movimiento_confirmar(v_mov); end if;
  return n;
end $$;

-- Deshace la entrada automática de una factura (bodega la recibió con el pedido).
create or replace function public._fn_deshacer_factura_al_inventario(p_factura uuid)
returns void language plpgsql security definer set search_path = public, pg_temp as $$
declare v_rec uuid; x record;
begin
  select id into v_rec from public.recepciones_compra where factura_compra_id = p_factura;
  if v_rec is null then return; end if;
  for x in select c.evento_id, c.ingrediente_id, sum(c.cantidad) cant from public.compra_costo_eventos c
           join public.recepcion_compra_items ri on ri.id = c.recepcion_item_id where ri.recepcion_id = v_rec group by 1, 2 loop
    delete from public.insumo_reservas where evento_id = x.evento_id and ingrediente_id = x.ingrediente_id and cantidad <= x.cant + 0.0005;
    update public.insumo_reservas set cantidad = cantidad - x.cant, updated_at = now()
    where evento_id = x.evento_id and ingrediente_id = x.ingrediente_id;
  end loop;
  for x in select ingrediente_id, sum(cantidad) cant from public.recepcion_compra_items where recepcion_id = v_rec group by 1 loop
    update public.ingredientes_catalogo set stock_actual = greatest(coalesce(stock_actual, 0) - x.cant, 0) where id = x.ingrediente_id;
  end loop;
  update public.inventario_movimientos set estado = 'cancelado', notas = concat_ws(' · ', notas, 'Reemplazada por la recepción del pedido')
  where recepcion_id = v_rec;
  delete from public.recepciones_compra where id = v_rec;
end $$;

-- El proveedor que vende un insumo (según sus facturas) queda en la bandeja, con el precio de su última compra.
create or replace function public._fn_aprender_proveedor_insumo(p_ing uuid, p_prov uuid)
returns void language plpgsql security definer set search_path = public, pg_temp as $$
declare x record; v_unidad text; v_unit numeric; v_nombre text;
begin
  if p_ing is null or p_prov is null then return; end if;
  select i.cantidad, i.factor, coalesce(i.subtotal, i.cantidad * i.precio_unitario) as subtotal into x
  from public.facturas_compra_items i join public.facturas_compra f on f.id = i.factura_id
  where i.ingrediente_id = p_ing and f.proveedor_id = p_prov and coalesce(i.factor, 0) > 0 and coalesce(i.cantidad, 0) > 0 and f.tipo = 'factura'
  order by f.fecha desc nulls last, i.linea limit 1;
  if not found or coalesce(x.subtotal, 0) <= 0 then return; end if;
  select unidad into v_unidad from public.ingredientes_catalogo where id = p_ing;
  select nombre into v_nombre from public.proveedores where id = p_prov;
  v_unit := round(x.subtotal / (x.cantidad * x.factor), 4);
  -- Si compras ya definió la presentación con ese proveedor, solo se actualiza el precio.
  update public.ingrediente_proveedores ip
  set costo_por_unidad_base = v_unit,
      precio_presentacion = round(v_unit * ip.presentacion_cantidad * public.fn_factor_unidad(ip.presentacion_unidad, v_unidad))
  where ip.ingrediente_id = p_ing and ip.proveedor_id = p_prov;
  if not found then
    insert into public.ingrediente_proveedores (ingrediente_id, proveedor, presentacion_cantidad, presentacion_unidad, precio_presentacion,
                                                costo_por_unidad_base, es_principal, proveedor_id)
    values (p_ing, v_nombre, x.factor, coalesce(v_unidad, 'und'), round(x.subtotal / x.cantidad), v_unit,
            not exists (select 1 from public.ingrediente_proveedores where ingrediente_id = p_ing and es_principal), p_prov);
  end if;
  -- Lo que está en la bandeja sin proveedor se le asigna.
  update public.solicitud_compra_items it set proveedor_id = p_prov
  from public.solicitudes_compra s
  where s.id = it.solicitud_id and it.ingrediente_id = p_ing and it.proveedor_id is null and it.pedido_id is null
    and s.estado in ('pendiente', 'en_compra');
end $$;

create or replace function public._tg_item_compra_aprende_proveedor()
returns trigger language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if new.ingrediente_id is not null and coalesce(new.factor, 0) > 0 then
    perform public._fn_aprender_proveedor_insumo(new.ingrediente_id, (select proveedor_id from public.facturas_compra where id = new.factura_id));
  end if;
  return null;
end $$;
drop trigger if exists tg_item_compra_aprende_proveedor on public.facturas_compra_items;
create trigger tg_item_compra_aprende_proveedor after insert or update of ingrediente_id, factor on public.facturas_compra_items
for each row execute function public._tg_item_compra_aprende_proveedor();

-- Lo aprendido hasta hoy: el proveedor que más le ha vendido cada insumo entra primero (queda como principal).
do $$
declare r record;
begin
  for r in
    select i.ingrediente_id, f.proveedor_id from public.facturas_compra_items i join public.facturas_compra f on f.id = i.factura_id
    where i.ingrediente_id is not null and coalesce(i.factor, 0) > 0 and f.proveedor_id is not null and f.tipo = 'factura'
    group by 1, 2 order by 1, count(*) desc, max(f.fecha) desc
  loop
    perform public._fn_aprender_proveedor_insumo(r.ingrediente_id, r.proveedor_id);
  end loop;
end $$;

-- Cerrar un pedido con faltantes; con p_repedir, lo que falta vuelve a la bandeja (para los mismos eventos).
drop function if exists public.fn_cerrar_pedido_parcial(uuid);
create or replace function public.fn_cerrar_pedido_parcial(p_id uuid, p_repedir boolean default false)
returns int language plpgsql security definer set search_path = public, pg_temp as $$
declare fl record; v_n int := 0;
begin
  if not public.has_any_role('{admin,compras}'::public.user_role[]) then
    raise exception 'Solo compras cierra pedidos.' using errcode = '42501';
  end if;
  update public.pedidos_compra set estado = 'recibido',
         notas = concat_ws(' · ', notas, case when p_repedir then 'Cerrado: lo que faltó volvió a la bandeja' else 'Cerrado con faltantes' end),
         updated_at = now()
  where id = p_id and estado = 'recibido_parcial';
  if not found then raise exception 'Solo se cierra un pedido recibido en parte.'; end if;
  if p_repedir then
    for fl in
      select sci.*, t.total, greatest(t.total - coalesce(pi.cantidad_recibida, 0), 0) as falta
      from public.solicitud_compra_items sci
      join (select ingrediente_id, sum(cantidad) total from public.solicitud_compra_items where pedido_id = p_id group by 1) t
        on t.ingrediente_id = sci.ingrediente_id
      join public.pedido_compra_items pi on pi.pedido_id = p_id and pi.ingrediente_id = sci.ingrediente_id
      where sci.pedido_id = p_id
    loop
      if fl.falta <= 0 or fl.total <= 0 then continue; end if;
      -- Un renglón por insumo en cada solicitud: el renglón queda con lo que falta y sin pedido (vuelve a la bandeja).
      -- Lo ya recibido conserva su costo repartido al evento.
      update public.solicitud_compra_items set cantidad = round(fl.cantidad * fl.falta / fl.total, 3), pedido_id = null where id = fl.id;
      update public.solicitudes_compra set estado = 'en_compra', updated_at = now() where id = fl.solicitud_id and estado = 'atendida';
      v_n := v_n + 1;
    end loop;
  end if;
  update public.solicitudes_compra so set estado = 'atendida', updated_at = now()
  where so.estado = 'en_compra'
    and not exists (select 1 from public.solicitud_compra_items x
                    left join public.pedidos_compra pc on pc.id = x.pedido_id
                    where x.solicitud_id = so.id and (pc.id is null or pc.estado <> 'recibido'));
  return v_n;
end $$;

do $$
declare f text;
begin
  foreach f in array array['_fn_repartir_compra_eventos(uuid, date)', '_fn_factura_al_inventario(uuid)', '_fn_deshacer_factura_al_inventario(uuid)',
                           '_fn_aprender_proveedor_insumo(uuid, uuid)', '_tg_item_compra_aprende_proveedor()'] loop
    execute format('revoke execute on function public.%s from public, anon, authenticated', f);
  end loop;
  revoke execute on function public.fn_cerrar_pedido_parcial(uuid, boolean) from public, anon;
  grant execute on function public.fn_cerrar_pedido_parcial(uuid, boolean) to authenticated;
end $$;

-- Ganchos en las funciones existentes.
do $$
declare d text; n text;
begin
  -- 1. Cada factura que llega entra al inventario.
  d := pg_get_functiondef('public.fn_ingresar_factura_compra'::regproc);
  n := replace(d, $q$  -- La factura enseña la condición del proveedor: crédito con los días que trae.$q$,
                  $q$  -- La compra entra al inventario y al costo de los eventos que la necesitan.
  if v_tipo = 'factura' then perform public._fn_factura_al_inventario(v_fact); end if;

  -- La factura enseña la condición del proveedor: crédito con los días que trae.$q$);
  if n = d then raise exception 'No se aplicó el cambio en fn_ingresar_factura_compra'; end if;
  execute n;

  -- 2. Al asociar un producto a su insumo, las facturas recientes que lo traen entran al inventario.
  d := pg_get_functiondef('public.fn_asociar_item_compra'::regproc);
  n := replace(d, $q$  get diagnostics v_n = row_count;$q$,
                  $q$  get diagnostics v_n = row_count;
  if not p_ignorar then
    perform public._fn_factura_al_inventario(x.factura_id)
    from (select distinct i.factura_id from public.facturas_compra_items i join public.facturas_compra f on f.id = i.factura_id
          where i.ingrediente_id = p_ingrediente and f.proveedor_id is not distinct from it.proveedor_id
            and not exists (select 1 from public.recepcion_compra_items ri where ri.factura_item_id = i.id)) x;
  end if;$q$);
  if n = d then raise exception 'No se aplicó el cambio en fn_asociar_item_compra'; end if;
  execute n;

  -- 3. Recepción del pedido: sustitutos y reemplazo de la entrada automática de la misma factura.
  d := pg_get_functiondef('public.fn_registrar_recepcion'::regproc);
  n := replace(d, $q$  v_total_sol numeric; s record;$q$,
                  $q$  v_total_sol numeric; s record; v_ing uuid; v_sust boolean; v_cubre numeric; v_eq numeric;$q$);
  n := replace(n, $q$  returning id into v_rec;
$q$, $q$  returning id into v_rec;
  -- Si la factura del correo ya había entrado sola al inventario, esta recepción la reemplaza.
  if nullif(trim(p_numero_factura), '') is not null then
    perform public._fn_deshacer_factura_al_inventario(f.id) from public.facturas_compra f
    where f.proveedor_id = p.proveedor_id and public.fn_mismo_numero_factura(f.numero, p_numero_factura)
      and exists (select 1 from public.recepciones_compra r where r.factura_compra_id = f.id);
  end if;
$q$);
  n := replace(n, $q$    insert into public.recepcion_compra_items (recepcion_id, pedido_item_id, ingrediente_id, cantidad, costo_total)
    values (v_rec, pi.id, pi.ingrediente_id, v_cant, v_costo) returning id into v_ri;
    insert into public.inventario_mov_items (movimiento_id, ingrediente_id, cantidad, costo_unitario)
    values (v_mov, pi.ingrediente_id, v_cant, round(v_costo / v_cant, 4));

    update public.pedido_compra_items set
      cantidad_recibida = coalesce(cantidad_recibida, 0) + v_cant,
      precio_real = round((coalesce(precio_real, 0) * coalesce(cantidad_recibida, 0) + v_costo) / (coalesce(cantidad_recibida, 0) + v_cant), 4)
    where id = pi.id;

    if p_actualizar_costos and public.has_any_role('{admin,compras}'::public.user_role[]) then
      update public.ingredientes_catalogo set costo_por_unidad = round(v_costo / v_cant, 4) where id = pi.ingrediente_id;
    end if;$q$,
  $q$    -- Sustituto: llegó otro insumo en lugar del pedido; cubre lo que faltaba del renglón.
    v_ing := coalesce(nullif(it->>'ingrediente_id', '')::uuid, pi.ingrediente_id);
    v_sust := v_ing <> pi.ingrediente_id;
    v_cubre := greatest(pi.cantidad_pedida - coalesce(pi.cantidad_recibida, 0), 0);
    v_eq := case when v_sust then v_cubre else v_cant end;
    insert into public.recepcion_compra_items (recepcion_id, pedido_item_id, ingrediente_id, cantidad, costo_total, sustituye_ingrediente_id)
    values (v_rec, pi.id, v_ing, v_cant, v_costo, case when v_sust then pi.ingrediente_id end) returning id into v_ri;
    insert into public.inventario_mov_items (movimiento_id, ingrediente_id, cantidad, costo_unitario)
    values (v_mov, v_ing, v_cant, round(v_costo / v_cant, 4));

    if v_sust then
      update public.pedido_compra_items set cantidad_recibida = coalesce(cantidad_recibida, 0) + v_cubre where id = pi.id;
    else
      update public.pedido_compra_items set
        cantidad_recibida = coalesce(cantidad_recibida, 0) + v_cant,
        precio_real = round((coalesce(precio_real, 0) * coalesce(cantidad_recibida, 0) + v_costo) / (coalesce(cantidad_recibida, 0) + v_cant), 4)
      where id = pi.id;
    end if;

    if p_actualizar_costos and public.has_any_role('{admin,compras}'::public.user_role[]) then
      update public.ingredientes_catalogo set costo_por_unidad = round(v_costo / v_cant, 4) where id = v_ing;
    end if;$q$);
  n := replace(n, $q$values (v_ri, s.evento_id, pi.ingrediente_id, round(v_cant * s.cant / v_total_sol, 3), round(v_costo * s.cant / v_total_sol));$q$,
                  $q$values (v_ri, s.evento_id, pi.ingrediente_id, round(v_eq * s.cant / v_total_sol, 3), round(v_costo * s.cant / v_total_sol));$q$);
  n := replace(n, $q$values (s.evento_id, pi.ingrediente_id, round(least(v_cant * s.cant / v_total_sol, s.cant), 3))$q$,
                  $q$values (s.evento_id, v_ing, round(case when v_sust then v_cant * s.cant / v_total_sol else least(v_cant * s.cant / v_total_sol, s.cant) end, 3))$q$);
  if n !~ 'v_eq \* s\.cant' or n !~ '_fn_deshacer_factura_al_inventario' or n !~ 'sustituye_ingrediente_id'
     or n !~ 'when v_sust then v_cant \* s\.cant' or n !~ 'v_cubre numeric' then
    raise exception 'No se aplicó el cambio en fn_registrar_recepcion';
  end if;
  execute n;

  -- 4. La ficha del evento muestra el proveedor también de las compras que entraron por factura.
  d := pg_get_functiondef('public.fn_ficha_evento_gerencia'::regproc);
  n := replace(d, $q$left join public.proveedores pr on pr.id = pc.proveedor_id$q$,
                  $q$left join public.facturas_compra fcx on fcx.id = rc.factura_compra_id
               left join public.proveedores pr on pr.id = coalesce(pc.proveedor_id, fcx.proveedor_id)$q$);
  if n = d then raise exception 'No se aplicó el cambio en fn_ficha_evento_gerencia'; end if;
  execute n;
end $$;

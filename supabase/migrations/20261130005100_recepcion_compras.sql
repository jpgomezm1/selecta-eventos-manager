-- F2.2.6 · Recepción contra el pedido con precio real. Por insumo: cantidad recibida (en la
-- unidad del insumo) y costo total real. Se puede recibir por partes. Al recibir:
--  · entra al inventario (movimiento "compra" confirmado);
--  · el pedido pasa a recibido / recibido en parte;
--  · lo recibido queda reservado para los eventos que lo pidieron (no se lo lleva otro);
--  · el costo real se reparte entre esos eventos (para la rentabilidad, F2.2.8);
--  · opcional: actualizar el costo por unidad del catálogo con el real.
-- La factura (foto, PDF o XML DIAN) se guarda en el bucket privado facturas-compra.

create table if not exists public.recepciones_compra (
  id uuid primary key default gen_random_uuid(),
  pedido_id uuid not null references public.pedidos_compra(id) on delete restrict,
  fecha date not null default (now() at time zone 'America/Bogota')::date,
  numero_factura text,
  total_factura numeric,
  factura_path text,
  movimiento_id uuid,            -- inventario_movimientos (sin FK: evita puentes ambiguos)
  notas text,
  recibido_por uuid default auth.uid(),
  created_at timestamptz not null default now()
);
create index if not exists recepciones_compra_pedido_idx on public.recepciones_compra (pedido_id);
alter table public.recepciones_compra enable row level security;
create policy leer on public.recepciones_compra for select
  using (public.has_any_role('{admin,compras,produccion,finanzas}'::public.user_role[]));

create table if not exists public.recepcion_compra_items (
  id uuid primary key default gen_random_uuid(),
  recepcion_id uuid not null references public.recepciones_compra(id) on delete cascade,
  pedido_item_id uuid not null references public.pedido_compra_items(id) on delete restrict,
  ingrediente_id uuid not null,
  cantidad numeric not null check (cantidad > 0),
  costo_total numeric not null check (costo_total >= 0),
  costo_unitario numeric generated always as (round(costo_total / cantidad, 4)) stored
);
alter table public.recepcion_compra_items enable row level security;
create policy leer on public.recepcion_compra_items for select
  using (public.has_any_role('{admin,compras,produccion,finanzas}'::public.user_role[]));

-- Costo real asignado a cada evento de origen (F2.2.8 lo usa en la rentabilidad).
create table if not exists public.compra_costo_eventos (
  id uuid primary key default gen_random_uuid(),
  recepcion_item_id uuid not null references public.recepcion_compra_items(id) on delete cascade,
  evento_id uuid not null,
  ingrediente_id uuid not null,
  cantidad numeric not null,
  costo numeric not null
);
create index if not exists compra_costo_eventos_evento_idx on public.compra_costo_eventos (evento_id);
alter table public.compra_costo_eventos enable row level security;
create policy leer on public.compra_costo_eventos for select
  using (public.has_any_role('{admin,compras,produccion,finanzas,comercial}'::public.user_role[]));

-- Bucket privado para las facturas.
insert into storage.buckets (id, name, public) values ('facturas-compra', 'facturas-compra', false)
on conflict (id) do nothing;
drop policy if exists "facturas-compra leer" on storage.objects;
create policy "facturas-compra leer" on storage.objects for select
  using (bucket_id = 'facturas-compra' and public.has_any_role('{admin,compras,produccion,finanzas}'::public.user_role[]));
drop policy if exists "facturas-compra subir" on storage.objects;
create policy "facturas-compra subir" on storage.objects for insert
  with check (bucket_id = 'facturas-compra' and public.has_any_role('{admin,compras}'::public.user_role[]));

-- p_items: [{ pedido_item_id, cantidad (unidad del insumo), costo_total }]
create or replace function public.fn_registrar_recepcion(
  p_pedido_id uuid, p_fecha date, p_numero_factura text, p_total_factura numeric, p_factura_path text,
  p_items jsonb, p_actualizar_costos boolean, p_notas text
)
returns uuid
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  p record; pr record; v_rec uuid; v_mov uuid; it jsonb; pi record; v_ri uuid; v_cant numeric; v_costo numeric;
  v_total_sol numeric; s record;
begin
  if not public.has_any_role('{admin,compras}'::public.user_role[]) then
    raise exception 'Solo compras registra recepciones.' using errcode = '42501';
  end if;
  select * into p from public.pedidos_compra where id = p_pedido_id for update;
  if not found then raise exception 'Pedido no encontrado.'; end if;
  if p.estado not in ('enviado', 'recibido_parcial', 'borrador') then
    raise exception 'El pedido está %: no se puede recibir.', p.estado;
  end if;
  if jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) = 0 then
    raise exception 'Registra al menos un insumo recibido.';
  end if;
  select * into pr from public.proveedores where id = p.proveedor_id;

  insert into public.recepciones_compra (pedido_id, fecha, numero_factura, total_factura, factura_path, notas)
  values (p_pedido_id, coalesce(p_fecha, (now() at time zone 'America/Bogota')::date), nullif(trim(p_numero_factura), ''),
          p_total_factura, nullif(p_factura_path, ''), nullif(trim(p_notas), ''))
  returning id into v_rec;

  -- Movimiento de inventario (compra) con lo recibido.
  insert into public.inventario_movimientos (tipo, fecha, estado, proveedor_id, notas, factura_url)
  values ('compra', coalesce(p_fecha, (now() at time zone 'America/Bogota')::date), 'borrador', p.proveedor_id,
          'Recepción del pedido ' || p.numero || coalesce(' · factura ' || nullif(trim(p_numero_factura), ''), ''), nullif(p_factura_path, ''))
  returning id into v_mov;

  for it in select * from jsonb_array_elements(p_items) loop
    v_cant := (it->>'cantidad')::numeric;
    v_costo := coalesce((it->>'costo_total')::numeric, 0);
    if coalesce(v_cant, 0) <= 0 then continue; end if;
    select * into pi from public.pedido_compra_items where id = (it->>'pedido_item_id')::uuid and pedido_id = p_pedido_id;
    if not found then raise exception 'Un insumo no pertenece a este pedido.'; end if;

    insert into public.recepcion_compra_items (recepcion_id, pedido_item_id, ingrediente_id, cantidad, costo_total)
    values (v_rec, pi.id, pi.ingrediente_id, v_cant, v_costo) returning id into v_ri;
    insert into public.inventario_mov_items (movimiento_id, ingrediente_id, cantidad, costo_unitario)
    values (v_mov, pi.ingrediente_id, v_cant, round(v_costo / v_cant, 4));

    update public.pedido_compra_items set
      cantidad_recibida = coalesce(cantidad_recibida, 0) + v_cant,
      precio_real = round((coalesce(precio_real, 0) * coalesce(cantidad_recibida, 0) + v_costo) / (coalesce(cantidad_recibida, 0) + v_cant), 4)
    where id = pi.id;

    if p_actualizar_costos then
      update public.ingredientes_catalogo set costo_por_unidad = round(v_costo / v_cant, 4) where id = pi.ingrediente_id;
    end if;

    -- Repartir entre los eventos que lo pidieron (proporcional a lo pedido por cada uno), reservar y asignar costo.
    select coalesce(sum(sci.cantidad), 0) into v_total_sol
    from public.solicitud_compra_items sci where sci.pedido_id = p_pedido_id and sci.ingrediente_id = pi.ingrediente_id;
    if v_total_sol > 0 then
      for s in
        select so.evento_id, sum(sci.cantidad) as cant
        from public.solicitud_compra_items sci join public.solicitudes_compra so on so.id = sci.solicitud_id
        where sci.pedido_id = p_pedido_id and sci.ingrediente_id = pi.ingrediente_id
        group by so.evento_id
      loop
        insert into public.compra_costo_eventos (recepcion_item_id, evento_id, ingrediente_id, cantidad, costo)
        values (v_ri, s.evento_id, pi.ingrediente_id, round(v_cant * s.cant / v_total_sol, 3), round(v_costo * s.cant / v_total_sol));
        if exists (select 1 from public.eventos where id = s.evento_id and estado in ('confirmado', 'congelado', 'en_ejecucion')) then
          insert into public.insumo_reservas (evento_id, ingrediente_id, cantidad)
          values (s.evento_id, pi.ingrediente_id, round(least(v_cant * s.cant / v_total_sol, s.cant), 3))
          on conflict (evento_id, ingrediente_id) do update set cantidad = insumo_reservas.cantidad + excluded.cantidad, updated_at = now();
        end if;
      end loop;
    end if;
  end loop;

  if not exists (select 1 from public.inventario_mov_items where movimiento_id = v_mov) then
    raise exception 'Registra al menos un insumo con cantidad mayor que cero.';
  end if;
  perform public.fn_inventario_movimiento_confirmar(v_mov);
  update public.recepciones_compra set movimiento_id = v_mov where id = v_rec;

  -- Estado del pedido: recibido si cada insumo llegó al menos al 98 % de lo pedido.
  update public.pedidos_compra set updated_at = now(),
    estado = case when not exists (select 1 from public.pedido_compra_items where pedido_id = p_pedido_id
                                   and coalesce(cantidad_recibida, 0) < cantidad_pedida * 0.98)
                  then 'recibido' else 'recibido_parcial' end,
    enviado_at = coalesce(enviado_at, now())
  where id = p_pedido_id;

  -- Solicitudes cuyos renglones ya están todos en pedidos recibidos → atendidas.
  update public.solicitudes_compra so set estado = 'atendida', updated_at = now()
  where so.estado = 'en_compra'
    and exists (select 1 from public.solicitud_compra_items x where x.solicitud_id = so.id)
    and not exists (select 1 from public.solicitud_compra_items x
                    left join public.pedidos_compra pc on pc.id = x.pedido_id
                    where x.solicitud_id = so.id and (pc.id is null or pc.estado <> 'recibido'));
  return v_rec;
end;
$$;
revoke execute on function public.fn_registrar_recepcion(uuid, date, text, numeric, text, jsonb, boolean, text) from public, anon;
grant execute on function public.fn_registrar_recepcion(uuid, date, text, numeric, text, jsonb, boolean, text) to authenticated;

-- Cerrar un pedido recibido en parte cuando lo que falta ya no va a llegar.
create or replace function public.fn_cerrar_pedido_parcial(p_id uuid)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if not public.has_any_role('{admin,compras}'::public.user_role[]) then
    raise exception 'Solo compras cierra pedidos.' using errcode = '42501';
  end if;
  update public.pedidos_compra set estado = 'recibido', notas = concat_ws(' · ', notas, 'Cerrado con faltantes'), updated_at = now()
  where id = p_id and estado = 'recibido_parcial';
  if not found then raise exception 'Solo se cierra un pedido recibido en parte.'; end if;
  -- lo que no llegó no se vuelve a pedir solo; las solicitudes del pedido quedan atendidas
  update public.solicitudes_compra so set estado = 'atendida', updated_at = now()
  where so.estado = 'en_compra'
    and not exists (select 1 from public.solicitud_compra_items x
                    left join public.pedidos_compra pc on pc.id = x.pedido_id
                    where x.solicitud_id = so.id and (pc.id is null or pc.estado <> 'recibido'));
end;
$$;
revoke execute on function public.fn_cerrar_pedido_parcial(uuid) from public, anon;
grant execute on function public.fn_cerrar_pedido_parcial(uuid) to authenticated;

-- Recepciones de un pedido (historial).
create or replace function public.fn_recepciones_pedido(p_pedido_id uuid)
returns table (id uuid, fecha date, numero_factura text, total_factura numeric, factura_path text, notas text, created_at timestamptz,
               items jsonb, total numeric)
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select r.id, r.fecha, r.numero_factura, r.total_factura, r.factura_path, r.notas, r.created_at,
         coalesce((select jsonb_agg(jsonb_build_object('insumo', i.nombre, 'unidad', i.unidad, 'cantidad', ri.cantidad, 'costo_total', ri.costo_total,
                                                       'costo_unitario', ri.costo_unitario) order by i.nombre)
                   from public.recepcion_compra_items ri join public.ingredientes_catalogo i on i.id = ri.ingrediente_id
                   where ri.recepcion_id = r.id), '[]'::jsonb),
         (select coalesce(sum(costo_total), 0) from public.recepcion_compra_items where recepcion_id = r.id)
  from public.recepciones_compra r
  where r.pedido_id = p_pedido_id and public.has_any_role('{admin,compras,produccion,finanzas}'::public.user_role[])
  order by r.created_at;
$$;
revoke execute on function public.fn_recepciones_pedido(uuid) from public, anon;
grant execute on function public.fn_recepciones_pedido(uuid) to authenticated;

-- El listado de pedidos trae lo recibido por insumo y el NIT del proveedor.
drop function if exists public.fn_listar_pedidos_compra(boolean);
create or replace function public.fn_listar_pedidos_compra(p_incluir_cerrados boolean)
returns table (id uuid, numero text, estado text, fecha_requerida date, enviado_at timestamptz, created_at timestamptz, notas text,
               proveedor_id uuid, proveedor text, contacto text, telefono text, correo text, canal_pedido text, dias_entrega int, nit text,
               items jsonb, total numeric, recibido numeric)
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select p.id, p.numero, p.estado, p.fecha_requerida, p.enviado_at, p.created_at, p.notas,
         pr.id, pr.nombre, pr.contacto, pr.telefono, pr.correo, pr.canal_pedido, pr.dias_entrega, pr.nit,
         coalesce((select jsonb_agg(jsonb_build_object('id', it.id, 'ingrediente_id', it.ingrediente_id, 'insumo', i.nombre, 'unidad', i.unidad,
                       'cantidad_necesaria', it.cantidad_necesaria, 'presentacion_cantidad', it.presentacion_cantidad, 'presentacion_unidad', it.presentacion_unidad,
                       'paquetes', it.paquetes, 'cantidad_pedida', it.cantidad_pedida, 'precio_presentacion', it.precio_presentacion,
                       'costo_estimado', it.costo_estimado, 'cantidad_recibida', it.cantidad_recibida, 'precio_real', it.precio_real) order by i.nombre)
                   from public.pedido_compra_items it join public.ingredientes_catalogo i on i.id = it.ingrediente_id where it.pedido_id = p.id), '[]'::jsonb),
         (select coalesce(sum(costo_estimado), 0) from public.pedido_compra_items where pedido_id = p.id),
         (select coalesce(sum(ri.costo_total), 0) from public.recepcion_compra_items ri join public.recepciones_compra r on r.id = ri.recepcion_id where r.pedido_id = p.id)
  from public.pedidos_compra p join public.proveedores pr on pr.id = p.proveedor_id
  where public.has_any_role('{admin,compras,produccion,finanzas}'::public.user_role[])
    and (p_incluir_cerrados or p.estado in ('borrador', 'enviado', 'recibido_parcial'))
  order by case p.estado when 'borrador' then 0 when 'enviado' then 1 when 'recibido_parcial' then 2 else 3 end, p.fecha_requerida nulls last, p.created_at desc;
$$;
revoke execute on function public.fn_listar_pedidos_compra(boolean) from public, anon;
grant execute on function public.fn_listar_pedidos_compra(boolean) to authenticated;

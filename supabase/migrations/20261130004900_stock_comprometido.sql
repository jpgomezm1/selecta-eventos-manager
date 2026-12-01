-- F2.2.3 · Stock comprometido y libre. Cada evento aparta (reserva) del stock libre lo que
-- necesita al generar su solicitud de compra; la solicitud pide solo lo que no alcanza.
-- libre = stock_actual − todo lo reservado. Dos eventos de la misma semana no cuentan con el
-- mismo inventario. El primero que reserva se queda con el stock (una solicitud en compra no
-- pierde su reserva). Las reservas se liberan al cerrar o cancelar el evento.

create table if not exists public.insumo_reservas (
  evento_id uuid not null references public.eventos(id) on delete cascade,
  ingrediente_id uuid not null references public.ingredientes_catalogo(id) on delete cascade,
  cantidad numeric not null check (cantidad > 0),
  updated_at timestamptz not null default now(),
  primary key (evento_id, ingrediente_id)
);
create index if not exists insumo_reservas_ing_idx on public.insumo_reservas (ingrediente_id);
alter table public.insumo_reservas enable row level security;
create policy leer on public.insumo_reservas for select
  using (public.has_any_role('{admin,compras,produccion,comercial,finanzas,operaciones}'::public.user_role[]));

-- Libre de un insumo sin contar lo que ya tiene reservado un evento (para recalcularlo).
create or replace function public.fn_stock_libre(p_ingrediente_id uuid, p_excluir_evento uuid default null)
returns numeric
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select greatest(coalesce((select stock_actual from public.ingredientes_catalogo where id = p_ingrediente_id), 0)
                  - coalesce((select sum(cantidad) from public.insumo_reservas
                              where ingrediente_id = p_ingrediente_id and evento_id is distinct from p_excluir_evento), 0), 0);
$$;
revoke execute on function public.fn_stock_libre(uuid, uuid) from public, anon, authenticated;

create or replace function public.fn_asegurar_solicitud_compra(p_evento_id uuid)
returns uuid
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  ev record; v_fecha date; v_dias int := coalesce((public.get_parametro('produccion_dias_antes', '{}'::jsonb))::int, 2);
  v_principal record; v_comp uuid; v_avisos text[] := '{}'; v_sin int; v_de_stock int;
begin
  select * into ev from public.eventos where id = p_evento_id;
  if not found or ev.estado = 'cancelado' then return null; end if;
  v_fecha := ev.fecha_evento - v_dias - 1;

  drop table if exists _nec;
  create temp table _nec on commit drop as select * from public.fn_necesidades_evento(p_evento_id);
  select coalesce(max(platos_sin_porciones), 0) into v_sin from _nec;
  if v_sin > 0 then
    v_avisos := array_append(v_avisos, format('%s plato(s) sin porciones por receta: se asume que la receta rinde 1', v_sin));
  end if;
  if not exists (select 1 from public.evento_requerimiento_platos where evento_id = p_evento_id) then
    v_avisos := array_append(v_avisos, 'El evento no tiene platos cargados'::text);
  end if;

  select * into v_principal from public.solicitudes_compra
  where evento_id = p_evento_id and tipo = 'evento' and estado <> 'cancelada' order by created_at limit 1;

  -- ── Crear o recalcular entera (todavía no se compra nada) ──────────────────
  if v_principal.id is null or (
       v_principal.estado = 'pendiente'
       and not exists (select 1 from public.solicitudes_compra where evento_id = p_evento_id and tipo = 'complemento' and estado <> 'cancelada')) then
    delete from public.insumo_reservas where evento_id = p_evento_id;
    drop table if exists _asig;
    create temp table _asig on commit drop as
    select n.*, least(n.cantidad, public.fn_stock_libre(n.ingrediente_id, p_evento_id)) as reservar from _nec n;
    insert into public.insumo_reservas (evento_id, ingrediente_id, cantidad)
    select p_evento_id, ingrediente_id, round(reservar, 3) from _asig where reservar > 0;
    select count(*) into v_de_stock from _asig where reservar > 0;
    if v_de_stock > 0 then
      v_avisos := array_append(v_avisos, format('%s insumo(s) salen total o parcialmente del inventario (reservados para este evento)', v_de_stock));
    end if;

    if v_principal.id is null then
      insert into public.solicitudes_compra (evento_id, tipo, fecha_requerida, avisos) values (p_evento_id, 'evento', v_fecha, v_avisos)
      returning * into v_principal;
    else
      delete from public.solicitud_compra_items where solicitud_id = v_principal.id;
      update public.solicitudes_compra set fecha_requerida = v_fecha, avisos = v_avisos, updated_at = now() where id = v_principal.id;
    end if;
    insert into public.solicitud_compra_items (solicitud_id, ingrediente_id, cantidad, unidad, costo_unitario, proveedor_id)
    select v_principal.id, ingrediente_id, round(cantidad - reservar, 3), unidad, costo_unitario, proveedor_id
    from _asig where round(cantidad - reservar, 3) > 0;
    return v_principal.id;
  end if;

  -- ── Ya se está comprando: ajustar reservas y pedir lo que falta en un complemento ──
  update public.solicitudes_compra set fecha_requerida = v_fecha, updated_at = now()
  where evento_id = p_evento_id and estado in ('pendiente', 'en_compra');
  select id into v_comp from public.solicitudes_compra
  where evento_id = p_evento_id and tipo = 'complemento' and estado = 'pendiente' order by created_at limit 1;

  -- si bajó lo que se necesita, se suelta lo reservado de más
  delete from public.insumo_reservas r where r.evento_id = p_evento_id and not exists (select 1 from _nec n where n.ingrediente_id = r.ingrediente_id);
  update public.insumo_reservas r set cantidad = n.cantidad, updated_at = now()
  from _nec n where r.evento_id = p_evento_id and r.ingrediente_id = n.ingrediente_id and r.cantidad > n.cantidad;

  drop table if exists _falta;
  create temp table _falta on commit drop as
  select n.ingrediente_id, n.unidad, n.costo_unitario, n.proveedor_id,
         n.cantidad
         - coalesce((select cantidad from public.insumo_reservas r where r.evento_id = p_evento_id and r.ingrediente_id = n.ingrediente_id), 0)
         - coalesce((select sum(it.cantidad) from public.solicitud_compra_items it
                     join public.solicitudes_compra s on s.id = it.solicitud_id
                     where s.evento_id = p_evento_id and s.estado <> 'cancelada' and s.id is distinct from v_comp
                       and it.ingrediente_id = n.ingrediente_id), 0) as falta,
         0::numeric as extra
  from _nec n;
  -- lo que falta, primero del stock libre
  update _falta f set extra = least(f.falta, public.fn_stock_libre(f.ingrediente_id)) where f.falta > 0;
  insert into public.insumo_reservas (evento_id, ingrediente_id, cantidad)
  select p_evento_id, ingrediente_id, round(extra, 3) from _falta where extra > 0
  on conflict (evento_id, ingrediente_id) do update set cantidad = insumo_reservas.cantidad + excluded.cantidad, updated_at = now();

  if exists (select 1 from _falta where round(falta - extra, 3) > 0) then
    if v_comp is null then
      insert into public.solicitudes_compra (evento_id, tipo, fecha_requerida, avisos, notas)
      values (p_evento_id, 'complemento', v_fecha, v_avisos, 'Lo que faltó por cambios después de empezar la compra')
      returning id into v_comp;
    else
      delete from public.solicitud_compra_items where solicitud_id = v_comp;
      update public.solicitudes_compra set avisos = v_avisos, updated_at = now() where id = v_comp;
    end if;
    insert into public.solicitud_compra_items (solicitud_id, ingrediente_id, cantidad, unidad, costo_unitario, proveedor_id)
    select v_comp, ingrediente_id, round(falta - extra, 3), unidad, costo_unitario, proveedor_id from _falta where round(falta - extra, 3) > 0;
  elsif v_comp is not null then
    update public.solicitudes_compra set estado = 'cancelada', notas = 'Ya no hace falta: lo cubre lo comprado o el inventario', updated_at = now() where id = v_comp;
  end if;
  return coalesce(v_comp, v_principal.id);
end;
$$;
revoke execute on function public.fn_asegurar_solicitud_compra(uuid) from public, anon, authenticated;

-- Liberar al cerrar o cancelar el evento.
create or replace function public.trg_evento_liberar_reservas()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if new.estado in ('cerrado_operativo', 'facturado', 'pagado', 'cancelado') and old.estado is distinct from new.estado then
    delete from public.insumo_reservas where evento_id = new.id;
  end if;
  return new;
end;
$$;
drop trigger if exists evento_liberar_reservas on public.eventos;
create trigger evento_liberar_reservas after update of estado on public.eventos
  for each row execute function public.trg_evento_liberar_reservas();

-- Stock con comprometido y libre, para Insumos.
create or replace function public.fn_stock_insumos()
returns table (ingrediente_id uuid, stock numeric, comprometido numeric, libre numeric, reservas jsonb)
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select i.id, coalesce(i.stock_actual, 0), coalesce(sum(r.cantidad), 0),
         coalesce(i.stock_actual, 0) - coalesce(sum(r.cantidad), 0),
         coalesce(jsonb_agg(jsonb_build_object('evento_id', e.id, 'evento', e.nombre_evento, 'fecha', e.fecha_evento, 'cantidad', r.cantidad)
                            order by e.fecha_evento) filter (where r.evento_id is not null), '[]'::jsonb)
  from public.ingredientes_catalogo i
  left join public.insumo_reservas r on r.ingrediente_id = i.id
  left join public.eventos e on e.id = r.evento_id
  where auth.uid() is not null
  group by i.id, i.stock_actual;
$$;
revoke execute on function public.fn_stock_insumos() from public, anon;
grant execute on function public.fn_stock_insumos() to authenticated;

-- Eventos con solicitud pendiente: recalcular para que reserven.
do $$ declare r record; begin
  for r in select distinct evento_id from public.solicitudes_compra where estado = 'pendiente' loop
    perform public.fn_asegurar_solicitud_compra(r.evento_id);
  end loop;
end $$;

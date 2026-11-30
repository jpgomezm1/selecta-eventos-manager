-- Integridad de dinero e inventario.
-- Backlog: F0.2.3 (abonos), F0.2.10 (compra idempotente), F0.2.11 (reserva sin sobreventa).
--
-- Las reglas viven en la base (triggers y RPC con bloqueo de fila) y no en la
-- pantalla: así cubren todos los caminos (abono manual, conciliación de
-- soportes, importaciones) y también dos personas actuando a la vez.

-- ── 1. Abonos: nunca más que el saldo, nunca sobre factura anulada ───────────
create or replace function public.trg_factura_abonos_validar()
returns trigger
language plpgsql
set search_path = public, pg_temp
as $$
declare
  v_valor numeric;
  v_anulada boolean;
  v_otros numeric;
  v_saldo numeric;
begin
  if new.monto is null or new.monto <= 0 then
    raise exception 'El monto del abono tiene que ser mayor que cero.' using errcode = '22023';
  end if;

  -- Bloquea la factura: dos abonos simultáneos se validan uno después del otro.
  select valor_total, anulada into v_valor, v_anulada
  from public.facturas_venta where id = new.factura_id
  for update;

  if not found then
    raise exception 'La factura no existe.' using errcode = '22023';
  end if;
  if v_anulada then
    raise exception 'La factura está anulada: no recibe abonos.' using errcode = '22023';
  end if;

  select coalesce(sum(monto), 0) into v_otros
  from public.factura_abonos
  where factura_id = new.factura_id
    and (tg_op = 'INSERT' or id <> new.id);

  v_saldo := v_valor - v_otros;
  -- Tolerancia de medio peso por redondeos.
  if new.monto > v_saldo + 0.5 then
    raise exception 'El abono ($%) supera el saldo de la factura ($%).',
      replace(to_char(new.monto, 'FM999,999,999,990'), ',', '.'),
      replace(to_char(greatest(v_saldo, 0), 'FM999,999,999,990'), ',', '.')
      using errcode = '22023';
  end if;
  return new;
end;
$$;

drop trigger if exists factura_abonos_validar on public.factura_abonos;
create trigger factura_abonos_validar
  before insert or update of monto, factura_id on public.factura_abonos
  for each row execute function public.trg_factura_abonos_validar();

revoke execute on function public.trg_factura_abonos_validar() from public, anon;

-- ── 2. Conciliación de soportes con bloqueo (doble clic no duplica) ─────────
create or replace function public.fn_conciliar_soporte_pago(
  p_soporte_id uuid,
  p_factura_id uuid,
  p_monto numeric,
  p_fecha date default null,
  p_metodo text default null,
  p_referencia text default null
)
returns uuid
language plpgsql
set search_path = public, pg_temp
as $function$
declare
  v_abono_id uuid;
  v_estado   text;
  v_url      text;
begin
  select estado, archivo_url into v_estado, v_url
  from public.soportes_pago where id = p_soporte_id
  for update;

  if v_estado is null then
    raise exception 'El soporte no existe' using errcode = '22023';
  end if;
  if v_estado = 'conciliado' then
    raise exception 'Este soporte ya fue conciliado' using errcode = '22023';
  end if;
  if not exists (select 1 from public.facturas_venta where id = p_factura_id and not anulada) then
    raise exception 'La factura no existe o esta anulada' using errcode = '22023';
  end if;
  if p_monto is null or p_monto <= 0 then
    raise exception 'El monto del abono tiene que ser mayor que cero' using errcode = '22023';
  end if;

  -- El trigger de factura_abonos valida que no supere el saldo.
  insert into public.factura_abonos (factura_id, fecha, monto, metodo, referencia, soporte_url, notas)
  values (
    p_factura_id,
    coalesce(p_fecha, current_date),
    p_monto,
    coalesce(p_metodo, 'Transferencia'),
    p_referencia,
    v_url,
    'Conciliado desde soporte recibido por correo'
  )
  returning id into v_abono_id;

  update public.soportes_pago
  set estado = 'conciliado',
      factura_id = p_factura_id,
      abono_id = v_abono_id,
      conciliado_por = auth.uid(),
      conciliado_at = now()
  where id = p_soporte_id;

  return v_abono_id;
end;
$function$;

revoke execute on function public.fn_conciliar_soporte_pago(uuid, uuid, numeric, date, text, text) from public, anon;
grant execute on function public.fn_conciliar_soporte_pago(uuid, uuid, numeric, date, text, text) to authenticated;

-- ── 3. Compra idempotente: un movimiento por orden, en la misma transacción ─
alter table public.inventario_movimientos
  add column if not exists orden_compra_id uuid references public.evento_orden_compra(id) on delete set null;

create unique index if not exists inventario_movimientos_una_compra_por_orden
  on public.inventario_movimientos (orden_compra_id)
  where orden_compra_id is not null;

create or replace function public.registrar_compra_en_inventario(p_orden_id uuid, p_evento_id uuid)
returns uuid
language plpgsql
set search_path = public, pg_temp
as $function$
declare
  v_mov_id uuid;
begin
  -- Idempotente: si la orden ya generó su movimiento, no suma otra vez.
  select id into v_mov_id from public.inventario_movimientos where orden_compra_id = p_orden_id;
  if v_mov_id is not null then
    return v_mov_id;
  end if;

  if not exists (
    select 1 from public.evento_orden_compra_items
    where orden_id = p_orden_id and cantidad_comprar > 0 and ingrediente_id is not null
  ) then
    return null;
  end if;

  insert into public.inventario_movimientos (tipo, estado, evento_id, fecha, notas, orden_compra_id)
  values ('compra', 'confirmado', p_evento_id, current_date, 'Compra desde orden de evento', p_orden_id)
  returning id into v_mov_id;

  insert into public.inventario_mov_items (movimiento_id, ingrediente_id, cantidad, costo_unitario)
  select v_mov_id, i.ingrediente_id, i.cantidad_comprar, i.costo_unitario
  from public.evento_orden_compra_items i
  where i.orden_id = p_orden_id and i.cantidad_comprar > 0 and i.ingrediente_id is not null;

  update public.ingredientes_catalogo c
  set stock_actual = coalesce(c.stock_actual, 0) + i.cantidad_comprar
  from public.evento_orden_compra_items i
  where i.orden_id = p_orden_id and i.cantidad_comprar > 0 and i.ingrediente_id = c.id;

  return v_mov_id;
end;
$function$;

create or replace function public.fn_marcar_orden_comprada(p_orden_id uuid)
returns uuid
language plpgsql
set search_path = public, pg_temp
as $function$
declare
  v_estado text;
  v_evento uuid;
begin
  select estado, evento_id into v_estado, v_evento
  from public.evento_orden_compra where id = p_orden_id
  for update;

  if not found then
    raise exception 'La orden de compra no existe.' using errcode = '22023';
  end if;
  if v_estado = 'comprada' then
    raise exception 'Esta orden ya fue marcada como comprada.' using errcode = '22023';
  end if;
  if v_estado <> 'aprobada' then
    raise exception 'La orden tiene que estar aprobada antes de marcarla como comprada.' using errcode = '22023';
  end if;

  update public.evento_orden_compra
  set estado = 'comprada', updated_at = now()
  where id = p_orden_id;

  return public.registrar_compra_en_inventario(p_orden_id, v_evento);
end;
$function$;

revoke execute on function public.registrar_compra_en_inventario(uuid, uuid) from public, anon;
revoke execute on function public.fn_marcar_orden_comprada(uuid) from public, anon;
grant execute on function public.registrar_compra_en_inventario(uuid, uuid) to authenticated;
grant execute on function public.fn_marcar_orden_comprada(uuid) to authenticated;

-- ── 4. Reserva de menaje sin sobreventa ─────────────────────────────────────
create or replace function public.trg_menaje_reserva_items_validar()
returns trigger
language plpgsql
set search_path = public, pg_temp
as $$
declare
  v_inicio date;
  v_fin date;
  v_estado text;
  v_stock int;
  v_nombre text;
  v_otros int;
begin
  if new.cantidad is null or new.cantidad <= 0 then
    raise exception 'La cantidad reservada tiene que ser mayor que cero.' using errcode = '22023';
  end if;

  select fecha_inicio, fecha_fin, estado into v_inicio, v_fin, v_estado
  from public.menaje_reservas where id = new.reserva_id;

  -- Solo las reservas vivas ocupan inventario (igual que fn_menaje_disponible).
  if v_estado not in ('borrador', 'confirmado') then
    return new;
  end if;

  -- Bloquea el ítem del catálogo: dos reservas simultáneas se validan en fila.
  select stock_total, nombre into v_stock, v_nombre
  from public.menaje_catalogo where id = new.menaje_id
  for update;

  select coalesce(sum(ri.cantidad), 0)::int into v_otros
  from public.menaje_reservas r
  join public.menaje_reserva_items ri on ri.reserva_id = r.id
  where ri.menaje_id = new.menaje_id
    and r.estado in ('borrador', 'confirmado')
    and daterange(r.fecha_inicio, r.fecha_fin, '[]') && daterange(v_inicio, v_fin, '[]')
    and (tg_op = 'INSERT' or ri.id <> new.id);

  if new.cantidad > v_stock - v_otros then
    raise exception 'Solo hay % disponibles de "%" para esas fechas (se pidieron %).',
      greatest(v_stock - v_otros, 0), v_nombre, new.cantidad
      using errcode = '22023';
  end if;
  return new;
end;
$$;

drop trigger if exists menaje_reserva_items_validar on public.menaje_reserva_items;
create trigger menaje_reserva_items_validar
  before insert or update of cantidad, menaje_id, reserva_id on public.menaje_reserva_items
  for each row execute function public.trg_menaje_reserva_items_validar();

revoke execute on function public.trg_menaje_reserva_items_validar() from public, anon;

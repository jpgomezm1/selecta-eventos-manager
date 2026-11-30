-- Alertas de cobro, bloqueo de despacho, cancelar y reprogramar (backlog F0.5.6, F0.5.7).

-- ── 1. Revisión diaria de cuotas (F0.5.6) ──────────────────────────────────
-- Marca vencidas y avisa: el día que vence y cuando faltan N días (saldo D-3).
create or replace function public.fn_revisar_cuotas()
returns int
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_dias int := coalesce((public.get_parametro('saldo_dias_antes'))::int, 3);
  n int := 0;
  q record;
begin
  for q in
    select c.id, c.tipo, c.monto, c.fecha_limite, e.id as evento_id, e.nombre_evento, cot.comercial_id,
           case when c.fecha_limite < current_date then 'vencida' else 'proxima' end as aviso
    from public.evento_cuotas c
    join public.eventos e on e.id = c.evento_id
    join public.cotizacion_versiones v on v.id = e.cotizacion_version_id
    join public.cotizaciones cot on cot.id = v.cotizacion_id
    where c.estado in ('pendiente', 'vencida')
      and e.estado <> 'cancelado'
      and (
        (c.estado = 'pendiente' and c.fecha_limite < current_date)   -- vence hoy
        or c.fecha_limite = current_date + v_dias                     -- faltan N días
      )
  loop
    if q.aviso = 'vencida' then
      update public.evento_cuotas set estado = 'vencida' where id = q.id;
    end if;
    insert into public.notificaciones (user_id, titulo, cuerpo, enlace)
    select distinct u.user_id,
      case q.aviso when 'vencida' then 'Pago vencido' else 'Pago próximo a vencer' end,
      format('%s · %s de %s, %s el %s', q.nombre_evento, initcap(q.tipo),
             '$' || replace(to_char(q.monto, 'FM999,999,999,990'), ',', '.'),
             case q.aviso when 'vencida' then 'venció' else 'vence' end, to_char(q.fecha_limite, 'DD/MM/YYYY')),
      '/eventos/' || q.evento_id || '?tab=financiero'
    from (
      select user_id from public.user_roles where role in ('finanzas', 'admin')
      union select q.comercial_id where q.comercial_id is not null
    ) u;
    n := n + 1;
  end loop;
  return n;
end;
$$;
revoke execute on function public.fn_revisar_cuotas() from public, anon, authenticated;

do $$ begin
  perform cron.unschedule('revisar-cuotas');
exception when others then null; end $$;
-- 11:00 UTC = 6:00 a. m. en Colombia.
select cron.schedule('revisar-cuotas', '0 11 * * *', 'select public.fn_revisar_cuotas()');

-- ── 2. Bloqueo de despacho (F0.5.6) ────────────────────────────────────────
-- Devuelve 'ok' o 'alerta'; si el cliente bloquea y debe, lanza el error
-- (salvo aprobación vigente para levantar el bloqueo).
create or replace function public.fn_validar_despacho(p_evento_id uuid)
returns text
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
declare
  v_control text;
  v_debe numeric;
begin
  select cl.control_despacho into v_control
  from public.eventos e
  join public.cotizacion_versiones v on v.id = e.cotizacion_version_id
  join public.cotizaciones c on c.id = v.cotizacion_id
  left join public.clientes cl on cl.id = c.cliente_id
  where e.id = p_evento_id;

  -- Lo que debía estar pagado antes del despacho (no cuenta el crédito).
  select coalesce(sum(q.monto - coalesce((select sum(a.monto) from public.factura_abonos a where a.cuota_id = q.id), 0)), 0)
    into v_debe
  from public.evento_cuotas q
  where q.evento_id = p_evento_id and q.tipo <> 'credito' and q.estado in ('pendiente', 'vencida');

  if v_debe <= 0.5 or coalesce(v_control, 'alerta') = 'ninguno' then
    return 'ok';
  end if;
  if v_control = 'bloqueo' and not public.fn_aprobacion_vigente('levantar_bloqueo_despacho', 'evento', p_evento_id) then
    raise exception 'Despacho bloqueado: el cliente debe $% de este evento. Se levanta con una aprobación de Catalina o Sandra.',
      replace(to_char(v_debe, 'FM999,999,999,990'), ',', '.') using errcode = '22023';
  end if;
  return 'alerta';
end;
$$;
revoke execute on function public.fn_validar_despacho(uuid) from public, anon;
grant execute on function public.fn_validar_despacho(uuid) to authenticated;

do $mig$
declare
  v_def text;
  v_ancla text := E'BEGIN\n  IF p_items IS NULL';
begin
  select pg_get_functiondef(p.oid) into v_def
  from pg_proc p join pg_namespace n on n.oid = p.pronamespace
  where n.nspname = 'public' and p.proname = 'despachar_menaje_desde_reserva';
  if position('F0.5.6' in v_def) > 0 then return; end if;
  if position(v_ancla in v_def) = 0 then
    raise exception 'No se encontró el punto de inserción en despachar_menaje_desde_reserva';
  end if;
  execute replace(v_def, v_ancla,
    E'BEGIN\n  -- F0.5.6 · cliente con saldo y bloqueo: no se despacha\n  PERFORM public.fn_validar_despacho(p_evento_id);\n\n  IF p_items IS NULL');
end
$mig$;

-- ── 3. Cancelar: efectos (F0.5.7) ──────────────────────────────────────────
-- Al pasar a "cancelado": se liberan las reservas de menaje, se cancelan las
-- órdenes de compra sin comprar y se anulan las cuotas sin pagos. Lo pagado
-- queda para aplicar la política de anticipo (devolución o abono a otro evento).
create or replace function public.trg_evento_al_cancelar()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if new.estado = 'cancelado' and old.estado <> 'cancelado' then
    update public.menaje_reservas set estado = 'cancelado', updated_at = now()
    where evento_id = new.id and estado in ('borrador', 'confirmado');
    update public.evento_orden_compra set estado = 'cancelada', updated_at = now()
    where evento_id = new.id and estado in ('borrador', 'aprobada');
    update public.evento_cuotas q set estado = 'anulada'
    where q.evento_id = new.id and q.estado in ('pendiente', 'vencida')
      and not exists (select 1 from public.factura_abonos a where a.cuota_id = q.id);
  end if;
  return null;
end;
$$;
revoke execute on function public.trg_evento_al_cancelar() from public, anon;
drop trigger if exists evento_al_cancelar on public.eventos;
create trigger evento_al_cancelar
  after update of estado on public.eventos
  for each row execute function public.trg_evento_al_cancelar();

-- ── 4. Reprogramar (F0.5.7) ────────────────────────────────────────────────
create or replace function public.fn_reprogramar_evento(p_evento_id uuid, p_nueva_fecha date, p_motivo text)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  e record;
  v_delta int;
  v_conflictos text;
begin
  if not public.has_any_role('{admin,comercial}'::public.user_role[]) then
    raise exception 'Solo comercial o administración reprograman eventos.' using errcode = '42501';
  end if;
  if coalesce(trim(p_motivo), '') = '' then
    raise exception 'Reprogramar exige un motivo.' using errcode = '22023';
  end if;
  select * into e from public.eventos where id = p_evento_id for update;
  if not found then
    raise exception 'El evento no existe.' using errcode = '22023';
  end if;
  if e.estado not in ('tentativo', 'confirmado', 'congelado') then
    raise exception 'Un evento en estado "%" no se reprograma.', e.estado using errcode = '22023';
  end if;
  if p_nueva_fecha < current_date then
    raise exception 'La nueva fecha ya pasó.' using errcode = '22023';
  end if;
  v_delta := p_nueva_fecha - e.fecha_evento;
  if v_delta = 0 then
    return;
  end if;

  -- ¿Alcanza el menaje reservado en la nueva fecha?
  select string_agg(format('%s (faltan %s)', mc.nombre, ri.cantidad - (mc.stock_total - coalesce(otros.cant, 0))), ', ')
    into v_conflictos
  from public.menaje_reservas r
  join public.menaje_reserva_items ri on ri.reserva_id = r.id
  join public.menaje_catalogo mc on mc.id = ri.menaje_id
  left join lateral (
    select sum(ri2.cantidad) as cant
    from public.menaje_reservas r2
    join public.menaje_reserva_items ri2 on ri2.reserva_id = r2.id
    where ri2.menaje_id = ri.menaje_id and r2.id <> r.id
      and r2.estado in ('borrador', 'confirmado')
      and daterange(r2.fecha_inicio, r2.fecha_fin, '[]') && daterange(r.fecha_inicio + v_delta, r.fecha_fin + v_delta, '[]')
  ) otros on true
  where r.evento_id = p_evento_id and r.estado in ('borrador', 'confirmado')
    and ri.cantidad > mc.stock_total - coalesce(otros.cant, 0);
  if v_conflictos is not null then
    raise exception 'En la nueva fecha no alcanza el menaje: %.', v_conflictos using errcode = '22023';
  end if;

  update public.menaje_reservas
  set fecha_inicio = fecha_inicio + v_delta, fecha_fin = fecha_fin + v_delta, updated_at = now()
  where evento_id = p_evento_id and estado in ('borrador', 'confirmado');
  update public.evento_cuotas
  set fecha_limite = fecha_limite + v_delta
  where evento_id = p_evento_id and estado in ('pendiente', 'vencida') and tipo <> 'anticipo';
  update public.eventos set fecha_evento = p_nueva_fecha, updated_at = now() where id = p_evento_id;

  insert into public.evento_estado_log (evento_id, de, a, motivo)
  values (p_evento_id, e.estado, e.estado,
          format('Reprogramado del %s al %s: %s', to_char(e.fecha_evento, 'DD/MM/YYYY'), to_char(p_nueva_fecha, 'DD/MM/YYYY'), p_motivo));
end;
$$;
revoke execute on function public.fn_reprogramar_evento(uuid, date, text) from public, anon;
grant execute on function public.fn_reprogramar_evento(uuid, date, text) to authenticated;

-- Condiciones de pago, plan de cuotas y abonos contra cuotas (backlog F0.5.3, F0.5.4, F0.5.5).

-- ── 1. Condiciones de pago del cliente (F0.5.3) ────────────────────────────
-- Vacío = usar el parámetro general (anticipo_pct, saldo_dias_antes…).
alter table public.clientes
  add column if not exists modalidad_pago text not null default 'anticipo',
  add column if not exists pct_anticipo numeric,
  add column if not exists dias_limite_anticipo int,
  add column if not exists dias_limite_saldo int,
  add column if not exists plazo_credito int,
  add column if not exists cupo_credito numeric,
  add column if not exists control_despacho text not null default 'alerta';
do $$ begin
  alter table public.clientes add constraint clientes_modalidad_pago_ok
    check (modalidad_pago in ('credito', 'anticipo', 'prepago', 'sin_pago_sin_evento'));
exception when duplicate_object then null; end $$;
do $$ begin
  alter table public.clientes add constraint clientes_control_despacho_ok
    check (control_despacho in ('ninguno', 'alerta', 'bloqueo'));
exception when duplicate_object then null; end $$;
do $$ begin
  alter table public.clientes add constraint clientes_pct_anticipo_ok
    check (pct_anticipo is null or (pct_anticipo > 0 and pct_anticipo <= 100));
exception when duplicate_object then null; end $$;

insert into public.parametros (clave, valor, valor_por_defecto, area, descripcion, unidad) values
  ('anticipo_dias_limite', '5',  '5',  'Cobro', 'Días después de aprobar para pagar el anticipo', 'días'),
  ('plazo_credito_dias',   '30', '30', 'Cobro', 'Plazo de pago para clientes a crédito, contado desde el evento', 'días')
on conflict do nothing;

-- ── 2. Plan de cuotas del evento (F0.5.4) ──────────────────────────────────
create table if not exists public.evento_cuotas (
  id uuid primary key default gen_random_uuid(),
  evento_id uuid not null references public.eventos(id) on delete cascade,
  tipo text not null check (tipo in ('anticipo', 'saldo', 'cuota', 'credito')),
  monto numeric not null check (monto > 0),
  fecha_limite date not null,
  estado text not null default 'pendiente' check (estado in ('pendiente', 'pagada', 'vencida', 'anulada')),
  factura_id uuid references public.facturas_venta(id) on delete set null,
  created_at timestamptz not null default now()
);
create index if not exists evento_cuotas_evento on public.evento_cuotas (evento_id);
create index if not exists evento_cuotas_pendientes on public.evento_cuotas (fecha_limite) where estado in ('pendiente', 'vencida');
alter table public.evento_cuotas enable row level security;
drop policy if exists leer on public.evento_cuotas;
create policy leer on public.evento_cuotas for select to authenticated using (auth.uid() is not null);
drop policy if exists "finanzas gestiona" on public.evento_cuotas;
create policy "finanzas gestiona" on public.evento_cuotas for all to authenticated
  using (public.has_any_role('{admin,finanzas}'::public.user_role[]))
  with check (public.has_any_role('{admin,finanzas}'::public.user_role[]));

-- Genera (o regenera) las cuotas según las condiciones del cliente. No toca
-- las cuotas que ya tienen abonos.
create or replace function public.fn_generar_cuotas_evento(p_evento_id uuid)
returns int
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  ev record;
  cl record;
  v_total numeric;
  v_pct numeric;
  v_anticipo numeric;
  v_f_anticipo date;
  v_f_saldo date;
  n int := 0;
begin
  select e.id, e.fecha_evento, c.total_cotizado, c.cliente_id
    into ev
  from public.eventos e
  join public.cotizacion_versiones v on v.id = e.cotizacion_version_id
  join public.cotizaciones c on c.id = v.cotizacion_id
  where e.id = p_evento_id;
  if not found then
    return 0;
  end if;
  v_total := coalesce(ev.total_cotizado, 0);
  if v_total <= 0 then
    return 0;
  end if;

  select * into cl from public.clientes where id = ev.cliente_id;

  delete from public.evento_cuotas q
  where q.evento_id = p_evento_id and q.estado in ('pendiente', 'vencida')
    and not exists (select 1 from public.factura_abonos a where a.cuota_id = q.id);
  if exists (select 1 from public.evento_cuotas where evento_id = p_evento_id and estado <> 'anulada') then
    return 0; -- ya hay cuotas con pagos: no se regenera
  end if;

  v_f_anticipo := least(current_date + coalesce(cl.dias_limite_anticipo, (public.get_parametro('anticipo_dias_limite'))::int, 5), ev.fecha_evento);
  v_f_saldo := greatest(ev.fecha_evento - coalesce(cl.dias_limite_saldo, (public.get_parametro('saldo_dias_antes'))::int, 3), current_date);

  case coalesce(cl.modalidad_pago, 'anticipo')
    when 'credito' then
      insert into public.evento_cuotas (evento_id, tipo, monto, fecha_limite)
      values (p_evento_id, 'credito', v_total,
              ev.fecha_evento + coalesce(cl.plazo_credito, (public.get_parametro('plazo_credito_dias'))::int, 30));
      n := 1;
    when 'prepago', 'sin_pago_sin_evento' then
      insert into public.evento_cuotas (evento_id, tipo, monto, fecha_limite)
      values (p_evento_id, 'anticipo', v_total, v_f_anticipo);
      n := 1;
    else
      v_pct := coalesce(cl.pct_anticipo, (public.get_parametro('anticipo_pct'))::numeric, 30);
      v_anticipo := round(v_total * v_pct / 100);
      insert into public.evento_cuotas (evento_id, tipo, monto, fecha_limite)
      values (p_evento_id, 'anticipo', v_anticipo, v_f_anticipo);
      if v_total - v_anticipo > 0 then
        insert into public.evento_cuotas (evento_id, tipo, monto, fecha_limite)
        values (p_evento_id, 'saldo', v_total - v_anticipo, v_f_saldo);
        n := 2;
      else
        n := 1;
      end if;
  end case;
  return n;
end;
$$;
revoke execute on function public.fn_generar_cuotas_evento(uuid) from public, anon;
grant execute on function public.fn_generar_cuotas_evento(uuid) to authenticated;

create or replace function public.trg_evento_generar_cuotas()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  perform public.fn_generar_cuotas_evento(new.id);
  return new;
end;
$$;
revoke execute on function public.trg_evento_generar_cuotas() from public, anon;
drop trigger if exists evento_generar_cuotas on public.eventos;
create trigger evento_generar_cuotas
  after insert on public.eventos
  for each row execute function public.trg_evento_generar_cuotas();

-- ── 3. Abonos contra cuotas (F0.5.5) ───────────────────────────────────────
alter table public.factura_abonos
  add column if not exists cuota_id uuid references public.evento_cuotas(id) on delete set null;
alter table public.factura_abonos alter column factura_id drop not null;
do $$ begin
  alter table public.factura_abonos add constraint factura_abonos_destino
    check (factura_id is not null or cuota_id is not null);
exception when duplicate_object then null; end $$;
create index if not exists factura_abonos_cuota on public.factura_abonos (cuota_id);

-- Validación del abono: contra la factura si la hay; si no, contra la cuota.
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
  v_estado_cuota text;
begin
  if new.monto is null or new.monto <= 0 then
    raise exception 'El monto del abono tiene que ser mayor que cero.' using errcode = '22023';
  end if;

  if new.factura_id is not null then
    select valor_total, anulada into v_valor, v_anulada
    from public.facturas_venta where id = new.factura_id for update;
    if not found then
      raise exception 'La factura no existe.' using errcode = '22023';
    end if;
    if v_anulada then
      raise exception 'La factura está anulada: no recibe abonos.' using errcode = '22023';
    end if;
    select coalesce(sum(monto), 0) into v_otros from public.factura_abonos
    where factura_id = new.factura_id and (tg_op = 'INSERT' or id <> new.id);
  else
    select monto, estado into v_valor, v_estado_cuota
    from public.evento_cuotas where id = new.cuota_id for update;
    if not found then
      raise exception 'La cuota no existe.' using errcode = '22023';
    end if;
    if v_estado_cuota = 'anulada' then
      raise exception 'La cuota está anulada: no recibe pagos.' using errcode = '22023';
    end if;
    select coalesce(sum(monto), 0) into v_otros from public.factura_abonos
    where cuota_id = new.cuota_id and (tg_op = 'INSERT' or id <> new.id);
  end if;

  v_saldo := v_valor - v_otros;
  if new.monto > v_saldo + 0.5 then
    raise exception 'El abono ($%) supera el saldo ($%).',
      replace(to_char(new.monto, 'FM999,999,999,990'), ',', '.'),
      replace(to_char(greatest(v_saldo, 0), 'FM999,999,999,990'), ',', '.')
      using errcode = '22023';
  end if;
  return new;
end;
$$;
drop trigger if exists factura_abonos_validar on public.factura_abonos;
create trigger factura_abonos_validar
  before insert or update of monto, factura_id, cuota_id on public.factura_abonos
  for each row execute function public.trg_factura_abonos_validar();

-- Estado de la cuota según lo abonado.
create or replace function public.trg_cuota_estado_por_abonos()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_cuota uuid := coalesce(new.cuota_id, old.cuota_id);
begin
  if v_cuota is null then
    return null;
  end if;
  update public.evento_cuotas q
  set estado = case
    when coalesce((select sum(monto) from public.factura_abonos a where a.cuota_id = q.id), 0) >= q.monto - 0.5 then 'pagada'
    when q.fecha_limite < current_date then 'vencida'
    else 'pendiente' end
  where q.id = v_cuota and q.estado <> 'anulada';
  return null;
end;
$$;
revoke execute on function public.trg_cuota_estado_por_abonos() from public, anon;
drop trigger if exists cuota_estado_por_abonos on public.factura_abonos;
create trigger cuota_estado_por_abonos
  after insert or update or delete on public.factura_abonos
  for each row execute function public.trg_cuota_estado_por_abonos();

-- Al emitir la factura del evento, los abonos hechos a sus cuotas pasan a ella.
create or replace function public.trg_factura_toma_abonos_de_cuotas()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if new.evento_id is not null and not new.anulada then
    update public.factura_abonos a
    set factura_id = new.id
    from public.evento_cuotas q
    where a.cuota_id = q.id and q.evento_id = new.evento_id and a.factura_id is null;
    update public.evento_cuotas set factura_id = new.id
    where evento_id = new.evento_id and factura_id is null and estado <> 'anulada';
  end if;
  return null;
end;
$$;
revoke execute on function public.trg_factura_toma_abonos_de_cuotas() from public, anon;
drop trigger if exists factura_toma_abonos_de_cuotas on public.facturas_venta;
create trigger factura_toma_abonos_de_cuotas
  after insert or update of evento_id on public.facturas_venta
  for each row execute function public.trg_factura_toma_abonos_de_cuotas();

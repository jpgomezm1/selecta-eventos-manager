-- Estados del evento (backlog F0.5.1, F0.5.2).
--
--   tentativo → confirmado → congelado → en_ejecucion → cerrado_operativo → facturado → pagado
--   (cancelado desde tentativo, confirmado o congelado)
--
-- El estado solo cambia por fn_cambiar_estado_evento, que valida la
-- transición, sus condiciones y quién la hace, y deja historial.

-- ── 1. Columnas (F0.5.1) ───────────────────────────────────────────────────
alter table public.eventos
  add column if not exists estado text not null default 'tentativo',
  add column if not exists hora_inicio time,
  add column if not exists hora_fin time,
  add column if not exists hora_montaje_inicio time,
  add column if not exists tipo_evento text,
  add column if not exists alcance text,
  add column if not exists empresa_emisora_id uuid references public.empresas_emisoras(id) on delete set null,
  add column if not exists lugar_pagado_por_cliente boolean not null default false;

do $$ begin
  alter table public.eventos add constraint eventos_estado_ok check (estado in
    ('tentativo', 'confirmado', 'congelado', 'en_ejecucion', 'cerrado_operativo', 'facturado', 'pagado', 'cancelado'));
exception when duplicate_object then null; end $$;
do $$ begin
  alter table public.eventos add constraint eventos_alcance_ok check (alcance is null or alcance in
    ('solo_alimentos', 'alimentos_personal', 'completo', 'con_lugar'));
exception when duplicate_object then null; end $$;

create index if not exists eventos_estado_idx on public.eventos (estado);

-- Al crear el evento, se copia lo que ya sabe la cotización.
create or replace function public.trg_evento_desde_cotizacion()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  select coalesce(new.hora_inicio, c.hora_inicio),
         coalesce(new.hora_fin, c.hora_fin),
         coalesce(new.hora_montaje_inicio, c.hora_montaje_inicio),
         coalesce(new.empresa_emisora_id, cl.empresa_emisora_id)
    into new.hora_inicio, new.hora_fin, new.hora_montaje_inicio, new.empresa_emisora_id
  from public.cotizacion_versiones v
  join public.cotizaciones c on c.id = v.cotizacion_id
  left join public.clientes cl on cl.id = c.cliente_id
  where v.id = new.cotizacion_version_id;
  return new;
end;
$$;
revoke execute on function public.trg_evento_desde_cotizacion() from public, anon;
drop trigger if exists evento_desde_cotizacion on public.eventos;
create trigger evento_desde_cotizacion
  before insert on public.eventos
  for each row execute function public.trg_evento_desde_cotizacion();

-- Eventos existentes: horas desde su cotización; los ya liquidados quedan
-- cerrados, los pasados en ejecución cerrada y los futuros confirmados.
update public.eventos e
set hora_inicio = c.hora_inicio, hora_fin = c.hora_fin, hora_montaje_inicio = c.hora_montaje_inicio,
    empresa_emisora_id = coalesce(e.empresa_emisora_id, cl.empresa_emisora_id)
from public.cotizacion_versiones v
join public.cotizaciones c on c.id = v.cotizacion_id
left join public.clientes cl on cl.id = c.cliente_id
where v.id = e.cotizacion_version_id;

update public.eventos
set estado = case
  when estado_liquidacion = 'liquidado' then 'cerrado_operativo'
  when fecha_evento < current_date then 'cerrado_operativo'
  else 'confirmado' end
where estado = 'tentativo';

-- ── 2. Historial y máquina de estados (F0.5.2) ─────────────────────────────
create table if not exists public.evento_estado_log (
  id bigserial primary key,
  evento_id uuid not null references public.eventos(id) on delete cascade,
  de text,
  a text not null,
  motivo text,
  cambiado_por uuid references auth.users(id) on delete set null default auth.uid(),
  cambiado_at timestamptz not null default now()
);
create index if not exists evento_estado_log_evento on public.evento_estado_log (evento_id, cambiado_at);
alter table public.evento_estado_log enable row level security;
drop policy if exists leer on public.evento_estado_log;
create policy leer on public.evento_estado_log for select to authenticated using (auth.uid() is not null);

-- El estado no se toca con un UPDATE directo: solo desde la RPC.
create or replace function public.trg_evento_estado_solo_por_rpc()
returns trigger
language plpgsql
set search_path = public, pg_temp
as $$
begin
  if new.estado is distinct from old.estado
     and coalesce(current_setting('selecta.cambio_estado', true), '') <> 'on' then
    raise exception 'El estado del evento se cambia con las acciones del evento, no editándolo.' using errcode = '42501';
  end if;
  return new;
end;
$$;
revoke execute on function public.trg_evento_estado_solo_por_rpc() from public, anon;
drop trigger if exists evento_estado_solo_por_rpc on public.eventos;
create trigger evento_estado_solo_por_rpc
  before update of estado on public.eventos
  for each row execute function public.trg_evento_estado_solo_por_rpc();

create or replace function public.fn_cambiar_estado_evento(p_evento_id uuid, p_nuevo text, p_motivo text default null)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  e record;
  permitidas text[];
  roles_ok public.user_role[];
begin
  select * into e from public.eventos where id = p_evento_id for update;
  if not found then
    raise exception 'El evento no existe.' using errcode = '22023';
  end if;
  if e.estado = p_nuevo then
    return;
  end if;

  permitidas := case e.estado
    when 'tentativo'         then array['confirmado', 'cancelado']
    when 'confirmado'        then array['congelado', 'tentativo', 'cancelado']
    when 'congelado'         then array['en_ejecucion', 'confirmado', 'cancelado']
    when 'en_ejecucion'      then array['cerrado_operativo']
    when 'cerrado_operativo' then array['facturado', 'en_ejecucion']
    when 'facturado'         then array['pagado', 'cerrado_operativo']
    else array[]::text[] end;
  if not p_nuevo = any(permitidas) then
    raise exception 'No se puede pasar de "%" a "%".', e.estado, p_nuevo using errcode = '22023';
  end if;

  -- Quién puede hacer cada paso.
  roles_ok := case p_nuevo
    when 'confirmado'        then '{admin,comercial,finanzas}'
    when 'tentativo'         then '{admin,comercial,finanzas}'
    when 'congelado'         then '{admin,comercial}'
    when 'en_ejecucion'      then '{admin,comercial,bodega,logistica,personal,produccion}'
    when 'cerrado_operativo' then '{admin,comercial,bodega,logistica,personal}'
    when 'facturado'         then '{admin,finanzas}'
    when 'pagado'            then '{admin,finanzas}'
    when 'cancelado'         then '{admin,comercial}'
  end::public.user_role[];
  if not public.has_any_role(roles_ok) and not (p_nuevo in ('en_ejecucion', 'cerrado_operativo') and e.encargado_id = auth.uid()) then
    raise exception 'Tu rol no puede pasar el evento a "%".', p_nuevo using errcode = '42501';
  end if;

  -- Condiciones de negocio.
  if p_nuevo = 'confirmado' and e.estado = 'tentativo' then
    -- Confirmar exige el anticipo pagado o una aprobación de condiciones de pago.
    -- (Las cuotas llegan con F0.5.4; mientras no existan, basta la aprobación o
    --  que el cliente sea de crédito.)
    if to_regclass('public.evento_cuotas') is not null then
      if exists (select 1 from public.evento_cuotas where evento_id = p_evento_id and tipo = 'anticipo' and estado <> 'pagada')
         and not public.fn_aprobacion_vigente('condiciones_pago', 'evento', p_evento_id) then
        raise exception 'Para confirmar falta el anticipo, o una aprobación de condiciones de pago.' using errcode = '22023';
      end if;
    end if;
  end if;
  if p_nuevo = 'facturado'
     and not exists (select 1 from public.facturas_venta where evento_id = p_evento_id and not anulada) then
    raise exception 'Para marcarlo facturado, primero registra la factura ligada al evento.' using errcode = '22023';
  end if;
  if p_nuevo = 'pagado' and exists (
       select 1 from public.facturas_venta f
       where f.evento_id = p_evento_id and not f.anulada
         and f.valor_total - coalesce((select sum(monto) from public.factura_abonos a where a.factura_id = f.id), 0) > 0.5) then
    raise exception 'El evento tiene saldo pendiente en sus facturas.' using errcode = '22023';
  end if;
  if p_nuevo = 'cancelado' and coalesce(trim(p_motivo), '') = '' then
    raise exception 'Cancelar un evento exige un motivo.' using errcode = '22023';
  end if;

  perform set_config('selecta.cambio_estado', 'on', true);
  update public.eventos set estado = p_nuevo, updated_at = now() where id = p_evento_id;
  perform set_config('selecta.cambio_estado', '', true);

  insert into public.evento_estado_log (evento_id, de, a, motivo) values (p_evento_id, e.estado, p_nuevo, p_motivo);
end;
$$;
revoke execute on function public.fn_cambiar_estado_evento(uuid, text, text) from public, anon;
grant execute on function public.fn_cambiar_estado_evento(uuid, text, text) to authenticated;

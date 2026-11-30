-- Cotización comercial, tanda 1 (backlog F1.1.1, F1.1.2, F1.1.8, F1.1.10).

-- ── 1. Columnas (F1.1.1, F1.1.2, F1.1.8) ───────────────────────────────────
alter table public.cotizaciones
  add column if not exists tipo_evento text,
  add column if not exists alcance text,
  add column if not exists lugar_pagado_por_cliente boolean not null default false,
  add column if not exists empresa_emisora_id uuid references public.empresas_emisoras(id) on delete set null,
  add column if not exists vence_at timestamptz;
do $$ begin
  alter table public.cotizaciones add constraint cotizaciones_alcance_ok check (alcance is null or alcance in
    ('solo_alimentos', 'alimentos_personal', 'completo', 'con_lugar'));
exception when duplicate_object then null; end $$;

-- La RPC de creación guarda los campos nuevos (inyección idempotente).
do $mig$
declare
  v_def text;
  a1 text := E'    cliente_id, contacto_id\n  )\n  values (';
  b1 text := E'    cliente_id, contacto_id,\n    tipo_evento, alcance, lugar_pagado_por_cliente, empresa_emisora_id\n  )\n  values (';
  a2 text := E'    nullif(v_cab->>''contacto_id'', '''')::uuid\n  )\n  returning id into v_cotizacion_id;';
  b2 text := E'    nullif(v_cab->>''contacto_id'', '''')::uuid,\n    nullif(v_cab->>''tipo_evento'', ''''),\n    nullif(v_cab->>''alcance'', ''''),\n    coalesce((v_cab->>''lugar_pagado_por_cliente'')::boolean, false),\n    nullif(v_cab->>''empresa_emisora_id'', '''')::uuid\n  )\n  returning id into v_cotizacion_id;';
begin
  select pg_get_functiondef(p.oid) into v_def
  from pg_proc p join pg_namespace n on n.oid = p.pronamespace
  where n.nspname = 'public' and p.proname = 'create_cotizacion_with_versions';
  if position('lugar_pagado_por_cliente' in v_def) > 0 then return; end if;
  if position(a1 in v_def) = 0 or position(a2 in v_def) = 0 then
    raise exception 'No se encontró el punto de inserción en create_cotizacion_with_versions';
  end if;
  execute replace(replace(v_def, a1, b1), a2, b2);
end
$mig$;

-- Empresa que factura sugerida (F1.1.2, 2b §8): la del cliente si la tiene;
-- si no, empresa → Selecta; persona natural → queda para elegir.
create or replace function public.trg_cotizacion_emisora_sugerida()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_cli record;
begin
  if new.empresa_emisora_id is null and new.cliente_id is not null then
    select empresa_emisora_id, tipo into v_cli from public.clientes where id = new.cliente_id;
    new.empresa_emisora_id := coalesce(
      v_cli.empresa_emisora_id,
      case when v_cli.tipo = 'empresa' then (select id from public.empresas_emisoras where nombre = 'Selecta' limit 1) end
    );
  end if;
  return new;
end;
$$;
revoke execute on function public.trg_cotizacion_emisora_sugerida() from public, anon;
drop trigger if exists cotizacion_emisora_sugerida on public.cotizaciones;
create trigger cotizacion_emisora_sugerida
  before insert or update of cliente_id on public.cotizaciones
  for each row execute function public.trg_cotizacion_emisora_sugerida();

-- El evento hereda tipo, alcance, lugar pagado y emisora de la cotización.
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
         coalesce(new.empresa_emisora_id, c.empresa_emisora_id, cl.empresa_emisora_id),
         coalesce(new.tipo_evento, c.tipo_evento),
         coalesce(new.alcance, c.alcance),
         new.lugar_pagado_por_cliente or coalesce(c.lugar_pagado_por_cliente, false)
    into new.hora_inicio, new.hora_fin, new.hora_montaje_inicio, new.empresa_emisora_id,
         new.tipo_evento, new.alcance, new.lugar_pagado_por_cliente
  from public.cotizacion_versiones v
  join public.cotizaciones c on c.id = v.cotizacion_id
  left join public.clientes cl on cl.id = c.cliente_id
  where v.id = new.cotizacion_version_id;
  return new;
end;
$$;

-- ── 2. Vigencia real (F1.1.8) ──────────────────────────────────────────────
-- Vence al enviarse (primer enlace) + parámetro, y nunca después del evento.
create or replace function public.trg_share_token_vence_cotizacion()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  update public.cotizaciones
  -- inicio del día del evento en hora de Colombia
  set vence_at = least(new.expires_at, coalesce(fecha_evento_estimada::timestamp at time zone 'America/Bogota', new.expires_at))
  where id = new.cotizacion_id and vence_at is null;
  return null;
end;
$$;
revoke execute on function public.trg_share_token_vence_cotizacion() from public, anon;
drop trigger if exists share_token_vence_cotizacion on public.cotizacion_share_tokens;
create trigger share_token_vence_cotizacion
  after insert on public.cotizacion_share_tokens
  for each row execute function public.trg_share_token_vence_cotizacion();

alter table public.aprobaciones drop constraint if exists aprobaciones_tipo_check;
alter table public.aprobaciones add constraint aprobaciones_tipo_check check (tipo in (
  'condiciones_pago', 'levantar_bloqueo_despacho', 'credito_sobre_cupo', 'descuento',
  'cambio_tardio', 'override_total', 'no_cobrar_faltante', 'pausar_cobranza', 'cambio_emisora',
  'aprobar_vencida'
));

-- Aprobar una cotización vencida exige recotizar o una aprobación.
do $mig$
declare
  v_def text;
  v_ancla text := E'  select e.id into v_evento_id';
  v_check text := E'  -- F1.1.8 · cotización vencida\n'
    || E'  if exists (select 1 from public.cotizaciones where id = p_cotizacion_id and vence_at < now())\n'
    || E'     and not public.fn_aprobacion_vigente(''aprobar_vencida'', ''cotizacion'', p_cotizacion_id) then\n'
    || E'    raise exception ''Esta cotización venció: actualiza los precios (nueva opción) o pide aprobación para aprobarla así.'' using errcode = ''22023'';\n'
    || E'  end if;\n\n  select e.id into v_evento_id';
begin
  select pg_get_functiondef(p.oid) into v_def
  from pg_proc p join pg_namespace n on n.oid = p.pronamespace
  where n.nspname = 'public' and p.proname = 'ensure_event_from_version';
  if position('F1.1.8' in v_def) > 0 then return; end if;
  if position(v_ancla in v_def) = 0 then
    raise exception 'No se encontró el punto de inserción en ensure_event_from_version';
  end if;
  execute replace(v_def, v_ancla, v_check);
end
$mig$;

-- ── 3. Condiciones comerciales (F1.1.10) ───────────────────────────────────
-- Se arman desde los parámetros (por emisora si hay valor propio).
create or replace function public.fn_condiciones_comerciales(p_cotizacion_id uuid)
returns text[]
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
declare
  c record;
  ctx jsonb;
  v_pct int; v_dias_ant int; v_saldo int; v_cong int;
begin
  select co.empresa_emisora_id, co.cliente_id, cl.modalidad_pago, cl.pct_anticipo, cl.dias_limite_anticipo, cl.dias_limite_saldo
    into c
  from public.cotizaciones co left join public.clientes cl on cl.id = co.cliente_id
  where co.id = p_cotizacion_id;
  ctx := jsonb_build_object('emisora_id', c.empresa_emisora_id, 'cliente_id', c.cliente_id);
  v_pct      := coalesce(c.pct_anticipo, (public.get_parametro('anticipo_pct', ctx))::numeric, 30);
  v_dias_ant := coalesce(c.dias_limite_anticipo, (public.get_parametro('anticipo_dias_limite', ctx))::int, 5);
  v_saldo    := coalesce(c.dias_limite_saldo, (public.get_parametro('saldo_dias_antes', ctx))::int, 3);
  v_cong     := coalesce((public.get_parametro('congelamiento_dias', ctx))::int, 8);
  return array[
    case coalesce(c.modalidad_pago, 'anticipo')
      when 'credito' then 'Pago a crédito según las condiciones acordadas con el cliente.'
      when 'anticipo' then format('Para confirmar la fecha: anticipo del %s%% dentro de los %s días siguientes a la aceptación; el saldo, a más tardar %s días antes del evento.', v_pct, v_dias_ant, v_saldo)
      else format('El evento se confirma con el pago total, dentro de los %s días siguientes a la aceptación.', v_dias_ant)
    end,
    format('Los cambios de invitados o menú se reciben hasta %s días antes del evento; después de esa fecha están sujetos a disponibilidad y pueden tener costo adicional.', v_cong),
    'El menaje faltante o dañado y las horas extra del personal se facturan al cliente al cierre del evento.',
    'Los precios no incluyen IVA, que se suma según la empresa que factura. Los ítems con impoconsumo lo tienen incluido.',
    'Envía los comprobantes de pago a info@selectaeventos.com indicando el nombre del evento.'
  ];
end;
$$;
revoke execute on function public.fn_condiciones_comerciales(uuid) from public, anon;
grant execute on function public.fn_condiciones_comerciales(uuid) to authenticated;

-- La propuesta pública incluye las condiciones.
do $mig$
declare
  v_def text;
  v_ancla text := E'    ''estado'', ''ok'',';
begin
  select pg_get_functiondef('public.fn_cotizacion_publica(text)'::regprocedure) into v_def;
  if position('fn_condiciones_comerciales' in v_def) > 0 then return; end if;
  if position(v_ancla in v_def) = 0 then
    raise exception 'No se encontró el punto de inserción en fn_cotizacion_publica';
  end if;
  execute replace(v_def, v_ancla, v_ancla || E'\n    ''condiciones'', to_jsonb(public.fn_condiciones_comerciales(v_cot_id)),');
end
$mig$;

-- Motor de parámetros y aprobaciones (backlog F0.4.1, F0.4.3, F0.4.4, F0.4.6 parcial, F0.4.7).
-- Patrón central (2b §5): "parámetros con valores por defecto + excepciones
-- aprobadas por Catalina o Sandra".

-- ── 1. Parámetros (F0.4.1) ─────────────────────────────────────────────────
create table if not exists public.parametros (
  id uuid primary key default gen_random_uuid(),
  clave text not null,
  valor jsonb not null,
  alcance text not null default 'global' check (alcance in ('global', 'emisora', 'cliente', 'tipo_evento')),
  alcance_id text,                         -- id de la emisora/cliente o nombre del tipo de evento
  area text not null,                      -- para agrupar en la pantalla
  descripcion text not null,
  unidad text,                             -- 'días', '%', 'horas'…
  valor_por_defecto jsonb not null,
  vigente_desde timestamptz not null default now(),
  actualizado_por uuid references auth.users(id) on delete set null,
  updated_at timestamptz not null default now(),
  constraint parametros_alcance_ok check ((alcance = 'global') = (alcance_id is null))
);
create unique index if not exists parametros_clave_alcance on public.parametros (clave, alcance, coalesce(alcance_id, ''));

create table if not exists public.parametros_historial (
  id bigserial primary key,
  parametro_id uuid not null references public.parametros(id) on delete cascade,
  valor_anterior jsonb,
  valor_nuevo jsonb not null,
  cambiado_por uuid references auth.users(id) on delete set null,
  cambiado_at timestamptz not null default now()
);

create or replace function public.trg_parametros_historial()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if tg_op = 'UPDATE' and new.valor is not distinct from old.valor then
    return new;
  end if;
  new.updated_at := now();
  new.actualizado_por := auth.uid();
  insert into public.parametros_historial (parametro_id, valor_anterior, valor_nuevo, cambiado_por)
  values (new.id, case when tg_op = 'UPDATE' then old.valor end, new.valor, auth.uid());
  return new;
end;
$$;
revoke execute on function public.trg_parametros_historial() from public, anon;
drop trigger if exists parametros_historial on public.parametros;
create trigger parametros_historial
  after insert on public.parametros
  for each row execute function public.trg_parametros_historial();
drop trigger if exists parametros_historial_upd on public.parametros;
create trigger parametros_historial_upd
  before update on public.parametros
  for each row execute function public.trg_parametros_historial();

-- El valor más específico gana: cliente > emisora > tipo_evento > global.
create or replace function public.get_parametro(p_clave text, p_contexto jsonb default '{}'::jsonb)
returns jsonb
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select p.valor
  from public.parametros p
  where p.clave = p_clave
    and (
      p.alcance = 'global'
      or (p.alcance = 'cliente'     and p.alcance_id = p_contexto->>'cliente_id')
      or (p.alcance = 'emisora'     and p.alcance_id = p_contexto->>'emisora_id')
      or (p.alcance = 'tipo_evento' and p.alcance_id = p_contexto->>'tipo_evento')
    )
  order by case p.alcance when 'cliente' then 1 when 'emisora' then 2 when 'tipo_evento' then 3 else 4 end
  limit 1;
$$;
revoke execute on function public.get_parametro(text, jsonb) from public, anon;
grant execute on function public.get_parametro(text, jsonb) to authenticated;

alter table public.parametros enable row level security;
alter table public.parametros_historial enable row level security;
drop policy if exists leer on public.parametros;
create policy leer on public.parametros for select to authenticated using (true);
drop policy if exists "admin y finanzas editan" on public.parametros;
create policy "admin y finanzas editan" on public.parametros for all to authenticated
  using (public.has_any_role('{admin,finanzas}'::public.user_role[]))
  with check (public.has_any_role('{admin,finanzas}'::public.user_role[]));
drop policy if exists leer on public.parametros_historial;
create policy leer on public.parametros_historial for select to authenticated
  using (public.has_any_role('{admin,finanzas}'::public.user_role[]));

-- Semilla (2b §5, §17, §18, §21). on conflict: no pisa lo que ya se haya editado.
insert into public.parametros (clave, valor, valor_por_defecto, area, descripcion, unidad) values
  ('congelamiento_dias',          '8',  '8',  'Eventos',    'Días antes del evento en que la cotización se congela; cambios después piden aprobación', 'días'),
  ('anticipo_pct',                '30', '30', 'Cobro',      'Anticipo para confirmar el evento', '%'),
  ('saldo_dias_antes',            '3',  '3',  'Cobro',      'Días antes del evento para pagar el saldo', 'días'),
  ('lavado_horas',                '24', '24', 'Bodega',     'Horas desde que el menaje vuelve a bodega hasta que está disponible', 'horas'),
  ('margen_alimentos_pct',        '43', '43', 'Precios',    'Margen objetivo de alimentos (precio = costo ÷ 0,57)', '%'),
  ('margen_menaje_pct',           '70', '70', 'Precios',    'Margen objetivo del alquiler de menaje', '%'),
  ('margen_personal_pct',         '40', '40', 'Precios',    'Margen objetivo del personal', '%'),
  ('cotizacion_vigencia_dias',    '30', '30', 'Comercial',  'Días que dura vigente el enlace de una propuesta', 'días')
on conflict do nothing;

-- Primer parámetro conectado: la vigencia del enlace de la propuesta.
alter table public.cotizacion_share_tokens alter column expires_at drop default;
create or replace function public.trg_share_token_vigencia()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if new.expires_at is null then
    new.expires_at := now() + make_interval(days => coalesce((public.get_parametro('cotizacion_vigencia_dias'))::int, 30));
  end if;
  return new;
end;
$$;
revoke execute on function public.trg_share_token_vigencia() from public, anon;
drop trigger if exists share_token_vigencia on public.cotizacion_share_tokens;
create trigger share_token_vigencia
  before insert on public.cotizacion_share_tokens
  for each row execute function public.trg_share_token_vigencia();

-- ── 2. Notificaciones en la app (F0.4.6, parte interna) ────────────────────
create table if not exists public.notificaciones (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  titulo text not null,
  cuerpo text,
  enlace text,
  leida_at timestamptz,
  created_at timestamptz not null default now()
);
create index if not exists notificaciones_user_pend on public.notificaciones (user_id) where leida_at is null;
alter table public.notificaciones enable row level security;
drop policy if exists "las propias" on public.notificaciones;
create policy "las propias" on public.notificaciones for select to authenticated using (user_id = auth.uid());
drop policy if exists "marcar las propias" on public.notificaciones;
create policy "marcar las propias" on public.notificaciones for update to authenticated
  using (user_id = auth.uid()) with check (user_id = auth.uid());

-- ── 3. Aprobaciones (F0.4.3, F0.4.4) ───────────────────────────────────────
create table if not exists public.aprobaciones (
  id uuid primary key default gen_random_uuid(),
  tipo text not null check (tipo in (
    'condiciones_pago', 'levantar_bloqueo_despacho', 'credito_sobre_cupo', 'descuento',
    'cambio_tardio', 'override_total', 'no_cobrar_faltante', 'pausar_cobranza', 'cambio_emisora'
  )),
  entidad text not null,                   -- 'cotizacion_version', 'evento', 'factura'…
  entidad_id uuid not null,
  payload jsonb not null default '{}'::jsonb,
  motivo text not null check (length(trim(motivo)) > 0),
  impacto jsonb not null default '{}'::jsonb,
  estado text not null default 'pendiente' check (estado in ('pendiente', 'aprobada', 'rechazada', 'vencida')),
  solicitado_por uuid references auth.users(id) on delete set null default auth.uid(),
  solicitado_at timestamptz not null default now(),
  resuelto_por uuid references auth.users(id) on delete set null,
  resuelto_at timestamptz,
  comentario text
);
create index if not exists aprobaciones_pendientes on public.aprobaciones (estado, solicitado_at) where estado = 'pendiente';
create index if not exists aprobaciones_entidad on public.aprobaciones (entidad, entidad_id);
-- Una sola solicitud pendiente por (tipo, entidad).
create unique index if not exists aprobaciones_una_pendiente on public.aprobaciones (tipo, entidad, entidad_id) where estado = 'pendiente';

alter table public.aprobaciones enable row level security;
drop policy if exists leer on public.aprobaciones;
create policy leer on public.aprobaciones for select to authenticated
  using (solicitado_por = auth.uid() or public.has_permiso('aprobador') or public.has_role('admin'));
-- Se crean y resuelven solo por las RPC.

create or replace function public.fn_solicitar_aprobacion(
  p_tipo text, p_entidad text, p_entidad_id uuid, p_motivo text,
  p_payload jsonb default '{}'::jsonb, p_impacto jsonb default '{}'::jsonb
)
returns uuid
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_id uuid;
begin
  if auth.uid() is null then
    raise exception 'Hay que iniciar sesión.' using errcode = '42501';
  end if;
  if exists (select 1 from public.aprobaciones
             where tipo = p_tipo and entidad = p_entidad and entidad_id = p_entidad_id and estado = 'pendiente') then
    raise exception 'Ya hay una solicitud pendiente de este tipo para este registro.' using errcode = '22023';
  end if;

  insert into public.aprobaciones (tipo, entidad, entidad_id, payload, motivo, impacto)
  values (p_tipo, p_entidad, p_entidad_id, coalesce(p_payload, '{}'), p_motivo, coalesce(p_impacto, '{}'))
  returning id into v_id;

  insert into public.notificaciones (user_id, titulo, cuerpo, enlace)
  select up.user_id, 'Nueva solicitud de aprobación', p_motivo, '/aprobaciones'
  from public.user_permisos up
  where up.permiso = 'aprobador' and up.user_id <> auth.uid();

  return v_id;
end;
$$;

create or replace function public.fn_resolver_aprobacion(p_id uuid, p_decision text, p_comentario text default null)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  a public.aprobaciones%rowtype;
begin
  if not public.has_permiso('aprobador') then
    raise exception 'Solo las aprobadoras pueden resolver solicitudes.' using errcode = '42501';
  end if;
  if p_decision not in ('aprobada', 'rechazada') then
    raise exception 'Decisión inválida.' using errcode = '22023';
  end if;

  -- La primera respuesta gana: bloqueo de fila.
  select * into a from public.aprobaciones where id = p_id for update;
  if not found then
    raise exception 'La solicitud no existe.' using errcode = '22023';
  end if;
  if a.estado <> 'pendiente' then
    raise exception 'Esta solicitud ya fue %.', a.estado using errcode = '22023';
  end if;

  update public.aprobaciones
  set estado = p_decision, resuelto_por = auth.uid(), resuelto_at = now(), comentario = p_comentario
  where id = p_id;

  -- Efecto al aprobar (callback por tipo). Los tipos cuyo efecto depende de
  -- módulos que aún no existen (cupo, bloqueo de despacho, cobranza…) quedan
  -- registrados y su RPC consulta fn_aprobacion_vigente() antes de actuar.
  if p_decision = 'aprobada' and a.tipo = 'override_total' then
    update public.cotizacion_versiones
    set total_override = (a.payload->>'total_override')::numeric
    where id = a.entidad_id;
    update public.cotizaciones c
    -- el override manda; fn_total_version solo suma ítems y lugar
    set total_cotizado = coalesce(v.total_override, public.fn_total_version(v.id))
    from public.cotizacion_versiones v
    where v.id = a.entidad_id and c.id = v.cotizacion_id and v.is_definitiva;
  end if;

  if a.solicitado_por is not null then
    insert into public.notificaciones (user_id, titulo, cuerpo, enlace)
    values (a.solicitado_por,
            case p_decision when 'aprobada' then 'Solicitud aprobada' else 'Solicitud rechazada' end,
            coalesce(p_comentario, a.motivo), '/aprobaciones');
  end if;
end;
$$;

-- F0.4.7 · guarda para las RPC: ¿hay una aprobación vigente para esto?
create or replace function public.fn_aprobacion_vigente(p_tipo text, p_entidad text, p_entidad_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select exists (select 1 from public.aprobaciones
                 where tipo = p_tipo and entidad = p_entidad and entidad_id = p_entidad_id and estado = 'aprobada');
$$;

create or replace function public.fn_aprobacion_pendiente(p_tipo text, p_entidad text, p_entidad_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select exists (select 1 from public.aprobaciones
                 where tipo = p_tipo and entidad = p_entidad and entidad_id = p_entidad_id and estado = 'pendiente');
$$;

revoke execute on function public.fn_solicitar_aprobacion(text, text, uuid, text, jsonb, jsonb) from public, anon;
revoke execute on function public.fn_resolver_aprobacion(uuid, text, text) from public, anon;
revoke execute on function public.fn_aprobacion_vigente(text, text, uuid) from public, anon;
revoke execute on function public.fn_aprobacion_pendiente(text, text, uuid) from public, anon;
grant execute on function public.fn_solicitar_aprobacion(text, text, uuid, text, jsonb, jsonb) to authenticated;
grant execute on function public.fn_resolver_aprobacion(uuid, text, text) to authenticated;
grant execute on function public.fn_aprobacion_vigente(text, text, uuid) to authenticated;
grant execute on function public.fn_aprobacion_pendiente(text, text, uuid) to authenticated;

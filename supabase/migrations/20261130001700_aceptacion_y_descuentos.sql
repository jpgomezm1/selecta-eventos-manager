-- Aceptación en el enlace público (F1.1.9) y propuesta bloqueada con
-- descuento pendiente (F1.1.6).

-- ── 1. Aceptación ──────────────────────────────────────────────────────────
alter table public.cotizaciones
  add column if not exists aceptada_at timestamptz,
  add column if not exists aceptada_version_id uuid references public.cotizacion_versiones(id) on delete set null;

create table if not exists public.cotizacion_aceptaciones (
  id uuid primary key default gen_random_uuid(),
  cotizacion_id uuid not null unique references public.cotizaciones(id) on delete cascade,
  version_id uuid not null references public.cotizacion_versiones(id) on delete cascade,
  nombre text not null,
  documento text not null,
  user_agent text,
  total_aceptado numeric not null,
  aceptada_at timestamptz not null default now()
);
alter table public.cotizacion_aceptaciones enable row level security;
drop policy if exists leer on public.cotizacion_aceptaciones;
create policy leer on public.cotizacion_aceptaciones for select to authenticated
  using (public.has_any_role('{admin,comercial,finanzas}'::public.user_role[]));

create or replace function public.fn_aceptar_propuesta(
  p_token text, p_version_id uuid, p_nombre text, p_documento text, p_user_agent text default null
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_tok record;
  c record;
  v record;
  v_total numeric;
  v_pct_iva numeric;
  v_pct_ant numeric;
begin
  select cotizacion_id, is_active, expires_at into v_tok from public.cotizacion_share_tokens where token = p_token;
  if not found or not v_tok.is_active or v_tok.expires_at < now() then
    raise exception 'El enlace ya no está vigente.' using errcode = '22023';
  end if;
  select * into c from public.cotizaciones where id = v_tok.cotizacion_id for update;
  if c.vence_at is not null and c.vence_at < now() then
    raise exception 'La propuesta venció. Escríbenos y te enviamos una actualizada.' using errcode = '22023';
  end if;
  if c.aceptada_at is not null then
    return jsonb_build_object('estado', 'ya_aceptada', 'aceptada_at', c.aceptada_at);
  end if;
  select * into v from public.cotizacion_versiones where id = p_version_id and cotizacion_id = c.id;
  if not found then
    raise exception 'La opción no pertenece a esta propuesta.' using errcode = '22023';
  end if;
  if length(trim(coalesce(p_nombre, ''))) < 3 or length(trim(coalesce(p_documento, ''))) < 5 then
    raise exception 'Escribe tu nombre completo y tu número de documento.' using errcode = '22023';
  end if;

  v_total := coalesce(v.total_override, v.total, 0);
  v_pct_iva := coalesce((public.get_parametro('iva_pct', jsonb_build_object('emisora_id', c.empresa_emisora_id)))::numeric, 19);
  if coalesce(c.modo_iva, 'sumado_indicado') in ('sumado_visible', 'sumado_indicado') then
    v_total := round(v_total * (1 + v_pct_iva / 100));
  end if;

  insert into public.cotizacion_aceptaciones (cotizacion_id, version_id, nombre, documento, user_agent, total_aceptado)
  values (c.id, v.id, trim(p_nombre), trim(p_documento), left(p_user_agent, 300), v_total);
  update public.cotizaciones set aceptada_at = now(), aceptada_version_id = v.id where id = c.id;

  insert into public.notificaciones (user_id, titulo, cuerpo, enlace)
  select distinct u.user_id, 'El cliente aceptó la propuesta',
         format('%s · %s aceptó %s', c.nombre_cotizacion, trim(p_nombre), v.nombre_opcion),
         '/cotizaciones/' || c.id
  from (
    select c.comercial_id as user_id where c.comercial_id is not null
    union select user_id from public.user_permisos where permiso = 'aprobador'
    union select user_id from public.user_roles where role = 'admin'
  ) u;

  select coalesce(cl.pct_anticipo, (public.get_parametro('anticipo_pct'))::numeric, 30) into v_pct_ant
  from public.cotizaciones co left join public.clientes cl on cl.id = co.cliente_id where co.id = c.id;

  return jsonb_build_object(
    'estado', 'aceptada',
    'total', v_total,
    'anticipo', round(v_total * v_pct_ant / 100),
    'pct_anticipo', v_pct_ant,
    'condiciones', to_jsonb(public.fn_condiciones_comerciales(c.id))
  );
end;
$$;
revoke execute on function public.fn_aceptar_propuesta(text, uuid, text, text, text) from public;
grant execute on function public.fn_aceptar_propuesta(text, uuid, text, text, text) to anon, authenticated;

-- La propuesta pública sabe si ya fue aceptada.
do $mig$
declare
  v_def text;
  v_ancla text := E'''estado'', c.estado, ''created_at'', c.created_at,';
begin
  select pg_get_functiondef('public.fn_cotizacion_publica(text)'::regprocedure) into v_def;
  if position('aceptada_at' in v_def) > 0 then return; end if;
  if position(v_ancla in v_def) = 0 then
    raise exception 'No se encontró el punto de inserción en fn_cotizacion_publica';
  end if;
  execute replace(v_def, v_ancla, v_ancla ||
    E'\n        ''aceptada_at'', c.aceptada_at, ''aceptada_version_id'', c.aceptada_version_id,');
end
$mig$;

-- ── 2. Sin compartir con descuento pendiente (F1.1.6) ──────────────────────
create or replace function public.trg_share_sin_descuento_pendiente()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if exists (
    select 1 from public.aprobaciones a
    join public.cotizacion_versiones v on v.id = a.entidad_id
    where v.cotizacion_id = new.cotizacion_id and a.estado = 'pendiente'
      and a.tipo in ('override_total', 'descuento')
  ) then
    raise exception 'Esta propuesta tiene un precio especial esperando aprobación: se puede compartir cuando lo aprueben o lo rechacen.'
      using errcode = '22023';
  end if;
  return new;
end;
$$;
revoke execute on function public.trg_share_sin_descuento_pendiente() from public, anon;
drop trigger if exists share_sin_descuento_pendiente on public.cotizacion_share_tokens;
create trigger share_sin_descuento_pendiente
  before insert on public.cotizacion_share_tokens
  for each row execute function public.trg_share_sin_descuento_pendiente();

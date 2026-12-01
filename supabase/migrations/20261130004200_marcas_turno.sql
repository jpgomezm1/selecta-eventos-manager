-- F2.1.5 · Entrada y salida por el link de turno, con la ubicación del celular.
-- La distancia al pin del lugar se calcula aquí (Haversine, la misma fórmula del bot
-- de Telegram). Fuera del radio NO se bloquea (el GPS falla en salones cerrados):
-- queda marcada para revisión y el registro del capitán (F2.1.6) prima.

insert into public.parametros (clave, valor, alcance, area, descripcion, unidad, valor_por_defecto)
select 'asistencia_radio_m', '300'::jsonb, 'global', 'Eventos',
       'Distancia máxima al lugar del evento para que la entrada o salida por el link cuente como "en el sitio"', 'metros', '300'::jsonb
where not exists (select 1 from public.parametros where clave = 'asistencia_radio_m' and alcance = 'global');

create or replace function public.fn_distancia_m(lat1 double precision, lng1 double precision, lat2 double precision, lng2 double precision)
returns double precision
language sql
immutable
set search_path = public, pg_temp
as $$
  select 2 * 6371000 * asin(sqrt(
    power(sin(radians(lat2 - lat1) / 2), 2) +
    cos(radians(lat1)) * cos(radians(lat2)) * power(sin(radians(lng2 - lng1) / 2), 2)
  ));
$$;

create table if not exists public.evento_personal_marcas (
  id uuid primary key default gen_random_uuid(),
  evento_personal_id uuid not null references public.evento_personal(id) on delete cascade,
  tipo text not null check (tipo in ('entrada', 'salida')),
  marcado_at timestamptz not null default now(),
  origen text not null default 'link' check (origen in ('link', 'capitan')),
  lat double precision,
  lng double precision,
  precision_m double precision,
  distancia_m double precision,
  -- en_sitio: dentro del radio · fuera: lejos del pin · sin_ubicacion: el celular no la dio · sin_pin: el lugar no tiene coordenadas
  validacion text not null check (validacion in ('en_sitio', 'fuera', 'sin_ubicacion', 'sin_pin', 'capitan')),
  registrado_por uuid,
  created_at timestamptz not null default now(),
  unique (evento_personal_id, tipo, origen)
);
alter table public.evento_personal_marcas enable row level security;
create policy leer on public.evento_personal_marcas for select
  using (public.has_any_role('{admin,personal,operaciones,finanzas}'::public.user_role[]));

-- Pin del lugar del evento de una asignación.
create or replace function public.fn_pin_evento_personal(p_evento_personal_id uuid)
returns table (lat double precision, lng double precision)
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select l.lat::double precision, l.lng::double precision
  from public.evento_personal ep
  join public.eventos e on e.id = ep.evento_id
  join public.cotizacion_versiones v on v.id = e.cotizacion_version_id
  join public.cotizacion_lugares l on l.cotizacion_id = v.cotizacion_id
  where ep.id = p_evento_personal_id
  order by l.es_seleccionado desc, l.orden
  limit 1;
$$;
revoke execute on function public.fn_pin_evento_personal(uuid) from public, anon, authenticated;

create or replace function public.fn_marcar_turno(p_token text, p_tipo text, p_lat double precision, p_lng double precision, p_precision double precision)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  t record; ev record; pin record; v_hoy date := (now() at time zone 'America/Bogota')::date;
  v_radio numeric := coalesce((public.get_parametro('asistencia_radio_m', '{}'::jsonb))::numeric, 300);
  v_dist double precision; v_val text; m record;
begin
  if p_tipo not in ('entrada', 'salida') then raise exception 'Marca no válida.'; end if;
  select * into t from public.evento_personal_tokens where token = p_token;
  if not found or length(coalesce(p_token, '')) < 32 then raise exception 'Este link no existe.'; end if;
  select e.fecha_evento, e.estado into ev from public.evento_personal ep join public.eventos e on e.id = ep.evento_id where ep.id = t.evento_personal_id;
  if ev.estado = 'cancelado' then raise exception 'El evento fue cancelado.'; end if;
  -- el día del evento, o la madrugada siguiente para la salida
  if v_hoy <> ev.fecha_evento and not (p_tipo = 'salida' and v_hoy = ev.fecha_evento + 1) then
    raise exception 'Solo puedes marcar el día del evento.';
  end if;

  select * into m from public.evento_personal_marcas where evento_personal_id = t.evento_personal_id and tipo = p_tipo and origen = 'link';
  if found then
    return jsonb_build_object('marcado_at', m.marcado_at, 'validacion', m.validacion, 'distancia_m', round(m.distancia_m), 'ya_estaba', true);
  end if;
  if p_tipo = 'salida' and not exists (select 1 from public.evento_personal_marcas where evento_personal_id = t.evento_personal_id and tipo = 'entrada') then
    raise exception 'Primero marca la entrada.';
  end if;

  select * into pin from public.fn_pin_evento_personal(t.evento_personal_id);
  if p_lat is null or p_lng is null then
    v_val := 'sin_ubicacion';
  elsif pin.lat is null or pin.lng is null then
    v_val := 'sin_pin';
  else
    v_dist := public.fn_distancia_m(p_lat, p_lng, pin.lat, pin.lng);
    v_val := case when v_dist <= v_radio then 'en_sitio' else 'fuera' end;
  end if;

  insert into public.evento_personal_marcas (evento_personal_id, tipo, origen, lat, lng, precision_m, distancia_m, validacion)
  values (t.evento_personal_id, p_tipo, 'link', p_lat, p_lng, p_precision, v_dist, v_val)
  returning * into m;
  if p_tipo = 'entrada' and t.confirmado_at is null then
    update public.evento_personal_tokens set confirmado_at = now() where id = t.id;
  end if;
  return jsonb_build_object('marcado_at', m.marcado_at, 'validacion', m.validacion, 'distancia_m', round(m.distancia_m), 'radio_m', v_radio, 'ya_estaba', false);
end;
$$;
revoke execute on function public.fn_marcar_turno(text, text, double precision, double precision, double precision) from public;
grant execute on function public.fn_marcar_turno(text, text, double precision, double precision, double precision) to anon, authenticated;

-- La página pública muestra las marcas y si ya se puede marcar.
create or replace function public.fn_turno_publico(p_token text)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare t record; r jsonb;
begin
  select * into t from public.evento_personal_tokens where token = p_token;
  if not found or length(coalesce(p_token, '')) < 32 then
    return jsonb_build_object('error', 'no_existe');
  end if;

  select jsonb_build_object(
    'nombre', p.nombre_completo,
    'cargo', coalesce(c.cargo, p.rol),
    'evento', e.nombre_evento,
    'fecha', e.fecha_evento,
    'estado_evento', e.estado,
    'hora_inicio', to_char(ep.hora_inicio, 'HH24:MI'),
    'hora_fin', to_char(ep.hora_fin, 'HH24:MI'),
    'ubicacion', e.ubicacion,
    'lugar', (select jsonb_build_object('nombre', l.nombre, 'direccion', coalesce(l.direccion_normalizada, l.direccion),
                                        'ciudad', l.ciudad, 'lat', l.lat, 'lng', l.lng, 'notas_logistica', l.notas_logistica)
              from public.cotizacion_lugares l where l.cotizacion_id = v.cotizacion_id
              order by l.es_seleccionado desc, l.orden limit 1),
    'encargado', (select jsonb_build_object('nombre', pf.nombre, 'telefono', pf.telefono) from public.perfiles pf where pf.user_id = e.encargado_id),
    'confirmado_at', t.confirmado_at,
    'vencido', t.vence < (now() at time zone 'America/Bogota')::date,
    'puede_marcar', (now() at time zone 'America/Bogota')::date in (e.fecha_evento, e.fecha_evento + 1),
    'entrada_at', (select marcado_at from public.evento_personal_marcas m where m.evento_personal_id = ep.id and m.tipo = 'entrada' order by m.origen = 'capitan' desc limit 1),
    'salida_at', (select marcado_at from public.evento_personal_marcas m where m.evento_personal_id = ep.id and m.tipo = 'salida' order by m.origen = 'capitan' desc limit 1)
  ) into r
  from public.evento_personal ep
  join public.personal p on p.id = ep.personal_id
  join public.eventos e on e.id = ep.evento_id
  left join public.evento_cupos_personal c on c.id = ep.cupo_id
  left join public.cotizacion_versiones v on v.id = e.cotizacion_version_id
  where ep.id = t.evento_personal_id;

  if t.visto_at is null then
    update public.evento_personal_tokens set visto_at = now() where id = t.id;
  end if;
  return r;
end;
$$;

-- Los links del evento traen las marcas (cambia la forma de la salida: se recrea).
drop function if exists public.fn_links_evento(uuid);
create or replace function public.fn_links_evento(p_evento_id uuid)
returns table (evento_personal_id uuid, personal_id uuid, nombre text, telefono text, cargo text,
               hora_inicio time, hora_fin time, token text, visto_at timestamptz, confirmado_at timestamptz,
               entrada_at timestamptz, entrada_validacion text, entrada_distancia_m numeric,
               salida_at timestamptz, salida_validacion text, salida_distancia_m numeric)
language plpgsql
security definer
set search_path = public, pg_temp
as $$
#variable_conflict use_column
declare v_fecha date;
begin
  if not public.has_any_role('{admin,personal}'::public.user_role[]) then
    raise exception 'Solo quien programa el personal genera los links.' using errcode = '42501';
  end if;
  select fecha_evento into v_fecha from public.eventos where id = p_evento_id;
  if not found then raise exception 'Evento no encontrado.'; end if;

  insert into public.evento_personal_tokens (evento_personal_id, vence)
  select ep.id, v_fecha + 1 from public.evento_personal ep where ep.evento_id = p_evento_id
  on conflict (evento_personal_id) do update set vence = excluded.vence
    where evento_personal_tokens.vence <> excluded.vence;

  return query
  select ep.id, p.id, p.nombre_completo, p.telefono, coalesce(c.cargo, p.rol), ep.hora_inicio, ep.hora_fin,
         t.token, t.visto_at, t.confirmado_at,
         me.marcado_at, me.validacion, round(me.distancia_m)::numeric,
         ms.marcado_at, ms.validacion, round(ms.distancia_m)::numeric
  from public.evento_personal ep
  join public.personal p on p.id = ep.personal_id
  join public.evento_personal_tokens t on t.evento_personal_id = ep.id
  left join public.evento_cupos_personal c on c.id = ep.cupo_id
  left join lateral (select * from public.evento_personal_marcas m where m.evento_personal_id = ep.id and m.tipo = 'entrada' order by m.origen = 'capitan' desc limit 1) me on true
  left join lateral (select * from public.evento_personal_marcas m where m.evento_personal_id = ep.id and m.tipo = 'salida' order by m.origen = 'capitan' desc limit 1) ms on true
  where ep.evento_id = p_evento_id
  order by c.cargo nulls last, p.nombre_completo;
end;
$$;
revoke execute on function public.fn_links_evento(uuid) from public, anon;
grant execute on function public.fn_links_evento(uuid) to authenticated;

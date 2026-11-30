-- F2.1.3 · Link personal por persona y evento · F2.1.4 · envío por WhatsApp.
-- Cada asignación (evento_personal) tiene un token; la página pública /turno/:token
-- muestra fecha, hora, lugar y mapa sin iniciar sesión, y permite confirmar.
-- El acceso anónimo es solo por funciones SECURITY DEFINER que reciben el token:
-- la tabla no tiene política para anon. No se expone nada del cliente ni de precios.

alter table public.personal add column if not exists telefono text;

create table if not exists public.evento_personal_tokens (
  id uuid primary key default gen_random_uuid(),
  evento_personal_id uuid not null unique references public.evento_personal(id) on delete cascade,
  token text not null unique default replace(gen_random_uuid()::text, '-', '') || replace(gen_random_uuid()::text, '-', ''),
  vence date not null,
  visto_at timestamptz,
  confirmado_at timestamptz,
  created_at timestamptz not null default now()
);
alter table public.evento_personal_tokens enable row level security;
create policy leer on public.evento_personal_tokens for select
  using (public.has_any_role('{admin,personal}'::public.user_role[]));

-- Links de todas las personas asignadas a un evento (crea los que falten; renueva el
-- vencimiento si cambió la fecha del evento).
create or replace function public.fn_links_evento(p_evento_id uuid)
returns table (evento_personal_id uuid, personal_id uuid, nombre text, telefono text, cargo text,
               hora_inicio time, hora_fin time, token text, visto_at timestamptz, confirmado_at timestamptz)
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
         t.token, t.visto_at, t.confirmado_at
  from public.evento_personal ep
  join public.personal p on p.id = ep.personal_id
  join public.evento_personal_tokens t on t.evento_personal_id = ep.id
  left join public.evento_cupos_personal c on c.id = ep.cupo_id
  where ep.evento_id = p_evento_id
  order by c.cargo nulls last, p.nombre_completo;
end;
$$;
revoke execute on function public.fn_links_evento(uuid) from public, anon;
grant execute on function public.fn_links_evento(uuid) to authenticated;

-- Página pública. Marca visto la primera vez.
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
    'vencido', t.vence < (now() at time zone 'America/Bogota')::date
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
revoke execute on function public.fn_turno_publico(text) from public;
grant execute on function public.fn_turno_publico(text) to anon, authenticated;

create or replace function public.fn_confirmar_turno(p_token text)
returns timestamptz
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare t record; v_estado text;
begin
  select * into t from public.evento_personal_tokens where token = p_token for update;
  if not found or length(coalesce(p_token, '')) < 32 then raise exception 'Este link no existe.'; end if;
  if t.vence < (now() at time zone 'America/Bogota')::date then raise exception 'Este link ya venció.'; end if;
  select e.estado into v_estado from public.evento_personal ep join public.eventos e on e.id = ep.evento_id where ep.id = t.evento_personal_id;
  if v_estado = 'cancelado' then raise exception 'El evento fue cancelado.'; end if;
  if t.confirmado_at is not null then return t.confirmado_at; end if;
  update public.evento_personal_tokens set confirmado_at = now(), visto_at = coalesce(visto_at, now()) where id = t.id;
  return now();
end;
$$;
revoke execute on function public.fn_confirmar_turno(text) from public;
grant execute on function public.fn_confirmar_turno(text) to anon, authenticated;

-- La bandeja muestra quién confirmó.
create or replace function public.fn_bandeja_cupos(p_desde date, p_hasta date)
returns table (
  cupo_id uuid, evento_id uuid, evento_nombre text, fecha_evento date, ubicacion text, estado_evento text,
  cargo text, personal_costo_id uuid, cantidad int, hora_inicio time, hora_fin time, asignados jsonb
)
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select c.id, e.id, e.nombre_evento, e.fecha_evento, e.ubicacion, e.estado,
         c.cargo, c.personal_costo_id, c.cantidad, c.hora_inicio, c.hora_fin,
         coalesce((select jsonb_agg(jsonb_build_object('evento_personal_id', ep.id, 'personal_id', p.id, 'nombre', p.nombre_completo, 'rol', p.rol,
                                                       'estado_pago', ep.estado_pago, 'confirmado', t.confirmado_at is not null, 'visto', t.visto_at is not null)
                                    order by p.nombre_completo)
                   from public.evento_personal ep join public.personal p on p.id = ep.personal_id
                   left join public.evento_personal_tokens t on t.evento_personal_id = ep.id
                   where ep.cupo_id = c.id), '[]'::jsonb)
  from public.evento_cupos_personal c
  join public.eventos e on e.id = c.evento_id
  where auth.uid() is not null
    and e.fecha_evento between p_desde and p_hasta
    and coalesce(e.estado, '') not in ('cancelado', 'cerrado')
  order by e.fecha_evento, e.hora_inicio nulls last, e.nombre_evento, c.hora_inicio nulls last, c.cargo;
$$;

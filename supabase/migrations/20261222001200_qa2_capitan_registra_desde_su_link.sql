-- QA2 hallazgo 35 (OK de JP, 22-dic): el capitán no es usuario de la app, así que no podía ser el
-- encargado ni marcar llegadas en "Mis eventos de hoy". Ahora, si su turno es de capitán o
-- coordinador, su propio link de turno (/turno/:token) le muestra al equipo del evento y le deja
-- marcar llegada y salida (origen 'capitan', como el encargado), el día del evento o la madrugada siguiente.

-- 1 · Núcleo sin chequeo de rol: lo usan el encargado (fn_marcar_capitan) y el link del capitán.
do $$
declare v_def text; v_new text;
begin
  v_def := pg_get_functiondef('public.fn_marcar_capitan(uuid, text, time without time zone)'::regprocedure);
  v_new := replace(v_def, 'FUNCTION public.fn_marcar_capitan(p_evento_personal_id uuid, p_tipo text, p_hora time without time zone)',
                          'FUNCTION public._fn_marcar_capitan_core(p_evento_personal_id uuid, p_tipo text, p_hora time without time zone, p_autor uuid)');
  v_new := replace(v_new, '  if not public.fn_puede_registrar_personal(ep.evento_id) then
    raise exception ''Solo el encargado del evento registra al personal.'' using errcode = ''42501'';
  end if;
', '');
  v_new := replace(v_new, '''capitan'', v_ts, ''capitan'', auth.uid())', '''capitan'', v_ts, ''capitan'', p_autor)');
  if position('_fn_marcar_capitan_core' in v_new) = 0 or position('fn_puede_registrar_personal' in v_new) > 0
     or position('p_autor)' in v_new) = 0 then
    raise exception '_fn_marcar_capitan_core: no aplicó';
  end if;
  execute v_new;
end $$;
revoke execute on function public._fn_marcar_capitan_core(uuid, text, time, uuid) from public, anon, authenticated;

create or replace function public.fn_marcar_capitan(p_evento_personal_id uuid, p_tipo text, p_hora time without time zone)
returns timestamptz language plpgsql security definer set search_path to 'public', 'pg_temp' as $$
declare v_evento uuid;
begin
  select evento_id into v_evento from public.evento_personal where id = p_evento_personal_id;
  if v_evento is null then raise exception 'Asignación no encontrada.'; end if;
  if not public.fn_puede_registrar_personal(v_evento) then
    raise exception 'Solo el encargado del evento registra al personal.' using errcode = '42501';
  end if;
  return public._fn_marcar_capitan_core(p_evento_personal_id, p_tipo, p_hora, auth.uid());
end;
$$;

-- 2 · El token es de un capitán o coordinador de ese evento (y está vigente).
create or replace function public._fn_capitan_por_token(p_token text)
returns table (evento_personal_id uuid, evento_id uuid, fecha date, vigente boolean)
language sql stable security definer set search_path to 'public', 'pg_temp' as $$
  select ep.id, ep.evento_id, e.fecha_evento,
         (now() at time zone 'America/Bogota')::date in (e.fecha_evento, e.fecha_evento + 1) and e.estado <> 'cancelado'
  from public.evento_personal_tokens t
  join public.evento_personal ep on ep.id = t.evento_personal_id
  join public.personal p on p.id = ep.personal_id
  join public.eventos e on e.id = ep.evento_id
  left join public.evento_cupos_personal c on c.id = ep.cupo_id
  where t.token = p_token and length(coalesce(p_token, '')) >= 32
    and not coalesce(ep.ausente, false)
    and coalesce(c.cargo, p.rol, '') ~* '(capit|coordin)';
$$;
revoke execute on function public._fn_capitan_por_token(text) from public, anon, authenticated;

create or replace function public.fn_turno_equipo(p_token text)
returns jsonb language plpgsql stable security definer set search_path to 'public', 'pg_temp' as $$
declare k record;
begin
  select * into k from public._fn_capitan_por_token(p_token);
  if not found then return null; end if;
  return jsonb_build_object(
    'puede_marcar', k.vigente,
    'equipo', (select coalesce(jsonb_agg(jsonb_build_object(
        'id', ep.id, 'nombre', p.nombre_completo, 'cargo', coalesce(c.cargo, p.rol),
        'hora_inicio', to_char(ep.hora_inicio, 'HH24:MI'), 'hora_fin', to_char(ep.hora_fin, 'HH24:MI'),
        'ausente', coalesce(ep.ausente, false),
        'entrada_at', (select marcado_at from public.evento_personal_marcas m where m.evento_personal_id = ep.id and m.tipo = 'entrada' order by m.origen = 'capitan' desc limit 1),
        'salida_at', (select marcado_at from public.evento_personal_marcas m where m.evento_personal_id = ep.id and m.tipo = 'salida' order by m.origen = 'capitan' desc limit 1))
        order by ep.hora_inicio nulls last, p.nombre_completo), '[]'::jsonb)
      from public.evento_personal ep
      join public.personal p on p.id = ep.personal_id
      left join public.evento_cupos_personal c on c.id = ep.cupo_id
      where ep.evento_id = k.evento_id and ep.id <> k.evento_personal_id));
end;
$$;
revoke execute on function public.fn_turno_equipo(text) from public;
grant execute on function public.fn_turno_equipo(text) to anon, authenticated;

create or replace function public.fn_turno_marcar_equipo(p_token text, p_evento_personal_id uuid, p_tipo text, p_hora time without time zone)
returns timestamptz language plpgsql security definer set search_path to 'public', 'pg_temp' as $$
declare k record;
begin
  select * into k from public._fn_capitan_por_token(p_token);
  if not found then raise exception 'Este link no es de un capitán del evento.' using errcode = '42501'; end if;
  if not k.vigente then raise exception 'Las llegadas y salidas se marcan el día del evento.' using errcode = '22023'; end if;
  if not exists (select 1 from public.evento_personal where id = p_evento_personal_id and evento_id = k.evento_id) then
    raise exception 'Esa persona no está en este evento.' using errcode = '42501';
  end if;
  return public._fn_marcar_capitan_core(p_evento_personal_id, p_tipo, p_hora, null);
end;
$$;
revoke execute on function public.fn_turno_marcar_equipo(text, uuid, text, time) from public;
grant execute on function public.fn_turno_marcar_equipo(text, uuid, text, time) to anon, authenticated;

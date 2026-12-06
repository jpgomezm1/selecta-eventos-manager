-- B4 · Cambio completo del evento. Cuando suben o bajan los invitados, el personal que escala con ellos
-- (meseros, barman, parrilleros, servicio de alimentos, stewards: los mismos perfiles del cotizador) se ajusta
-- en la misma proporción que cotizó el comercial (hacia arriba; nunca menos de uno), y quien pide el cambio puede
-- corregir cualquier línea (`p_cambio.personal = [{requerimiento_id, cantidad}]`). El precio de la diferencia
-- es el de la persona cotizada (subtotal / cantidad) y entra en `delta_precio`, así que se cobra con las mismas
-- opciones del alza (cierre, próxima cuota, cuota aparte antes del evento, cortesía). Los cupos se sincronizan
-- solos (trigger del requerimiento) y los tramos de logística se recalculan con el volumen nuevo; logística y
-- personal reciben el aviso. Los platos nuevos ya los aceptaba la base; ahora los ofrece la pantalla.

create or replace function public._fn_personal_sugerido(p_rol text, p_cantidad int, p_antes int, p_despues int)
returns int language sql immutable set search_path = public, pg_temp as $$
  select case
    when coalesce(p_cantidad, 0) <= 0 or coalesce(p_antes, 0) <= 0 or p_despues is null or p_despues = p_antes then coalesce(p_cantidad, 0)
    when upper(translate(coalesce(p_rol, ''), 'áéíóúÁÉÍÓÚ', 'aeiouAEIOU')) ~ '(MESERO|BARMAN|BARTENDER|PARRILLER|SERVICIO DE ALIMENTOS|COCINER|STEWARD)'
         and upper(translate(coalesce(p_rol, ''), 'áéíóúÁÉÍÓÚ', 'aeiouAEIOU')) !~ '(CAPITAN|COORDINADOR)'
      then greatest(1, ceil(p_cantidad::numeric * p_despues / p_antes))::int
    else p_cantidad
  end;
$$;
revoke execute on function public._fn_personal_sugerido(text, int, int, int) from public, anon;

do $$
declare d text; n text;
begin
  -- 1. Impacto: el personal que cambia y su precio.
  d := pg_get_functiondef('public.fn_impacto_cambio_evento'::regproc);
  n := replace(d, $q$  v_nuevos int;
begin$q$, $q$  v_nuevos int;
  v_personal jsonb := '[]'::jsonb;
  v_desp int;
begin$q$);
  n := replace(n, $q$  select case when bool_and(s.estado = 'atendida') then 'atendida'$q$,
$q$  -- Personal: el que escala con los invitados se ajusta en proporción; lo que escriba quien pide el cambio manda.
  for r in
    select rq.id, rq.rol, coalesce(rq.cantidad, 0) as antes,
           case when coalesce(rq.cantidad, 0) > 0 then coalesce(rq.subtotal, 0) / rq.cantidad else 0 end as precio,
           public._fn_personal_sugerido(rq.rol, rq.cantidad, e.numero_invitados, v_nuevos) as sugerido,
           (select (o->>'cantidad')::int from jsonb_array_elements(coalesce(p_cambio->'personal', '[]'::jsonb)) o
            where (o->>'requerimiento_id')::uuid = rq.id and nullif(o->>'cantidad', '') is not null limit 1) as manual
    from public.evento_requerimiento_personal rq where rq.evento_id = p_evento_id
  loop
    v_desp := greatest(coalesce(r.manual, r.sugerido), 0);
    if v_desp <> r.antes then
      v_personal := v_personal || jsonb_build_object('requerimiento_id', r.id, 'nombre', r.rol, 'antes', r.antes, 'despues', v_desp,
        'sugerido', r.sugerido, 'manual', r.manual is not null, 'precio', round(r.precio), 'delta_precio', round((v_desp - r.antes) * r.precio));
      v_dprecio := v_dprecio + round((v_desp - r.antes) * r.precio);
    end if;
  end loop;

  select case when bool_and(s.estado = 'atendida') then 'atendida'$q$);
  n := replace(n, $q$    'delta_precio', v_dprecio,$q$, $q$    'personal', v_personal,
    'tramos', (select count(*) from public.evento_tramos t where t.evento_id = p_evento_id and t.estado <> 'cancelado'),
    'delta_precio', v_dprecio,$q$);
  if n !~ 'v_personal jsonb' or n !~ '_fn_personal_sugerido' or n !~ '''personal'', v_personal' then
    raise exception 'No se aplicó el cambio en fn_impacto_cambio_evento';
  end if;
  execute n;

  -- 2. Aplicar: personal (los cupos se sincronizan solos), tramos y avisos.
  d := pg_get_functiondef('public.fn_aplicar_cambio_evento'::regproc);
  n := replace(d, $q$  v_tardio boolean;
begin$q$, $q$  v_tardio boolean;
  v_viajes_antes int;
  v_viajes_despues int;
  v_tramos boolean;
begin$q$);
  n := replace(n, $q$    'menaje', coalesce((select jsonb_agg(jsonb_build_object('menaje_id', menaje_id, 'nombre', nombre, 'cantidad', cantidad))$q$,
                  $q$    'personal', coalesce((select jsonb_agg(jsonb_build_object('requerimiento_id', id, 'rol', rol, 'cantidad', cantidad, 'subtotal', subtotal))
                          from public.evento_requerimiento_personal where evento_id = p_evento_id), '[]'::jsonb),
    'menaje', coalesce((select jsonb_agg(jsonb_build_object('menaje_id', menaje_id, 'nombre', nombre, 'cantidad', cantidad))$q$);
  n := replace(n, $q$  update public.eventos set
    numero_invitados = coalesce((p_cambio->>'invitados')::int, numero_invitados),$q$,
$q$  for r in select (l->>'requerimiento_id')::uuid id, (l->>'antes')::int antes, (l->>'despues')::int despues
           from jsonb_array_elements(coalesce(v_imp->'personal', '[]'::jsonb)) l
  loop
    if r.despues = 0 then
      delete from public.evento_requerimiento_personal where id = r.id
        and not exists (select 1 from public.evento_cupos_personal c join public.evento_personal ep on ep.cupo_id = c.id where c.requerimiento_id = r.id);
      if found then continue; end if;
    end if;
    update public.evento_requerimiento_personal
    set cantidad = r.despues,
        subtotal = case when r.antes > 0 then round(coalesce(subtotal, 0) / r.antes * r.despues) else subtotal end
    where id = r.id;
  end loop;

  select coalesce(sum(viajes), 0), count(*) > 0 into v_viajes_antes, v_tramos
  from public.evento_tramos where evento_id = p_evento_id and estado <> 'cancelado';

  update public.eventos set
    numero_invitados = coalesce((p_cambio->>'invitados')::int, numero_invitados),$q$);
  n := replace(n, $q$  if (v_imp->>'delta_precio')::numeric > 0 then
    perform public._fn_aplicar_alza_evento($q$,
$q$  -- Logística: el volumen y los horarios cambiaron; los tramos se recalculan (las ventanas fijadas a mano se respetan).
  if v_tramos then
    perform public._fn_generar_tramos(p_evento_id);
    select coalesce(sum(viajes), 0) into v_viajes_despues from public.evento_tramos where evento_id = p_evento_id and estado <> 'cancelado';
    insert into public.notificaciones (user_id, titulo, cuerpo, enlace)
    select distinct ur.user_id, 'Cambió la carga de un evento',
           format('%s (%s): tramos recalculados%s. Revisa si la ruta aprobada sigue sirviendo.', e.nombre_evento, to_char(e.fecha_evento, 'DD/MM'),
                  case when v_viajes_despues <> v_viajes_antes then format(', viajes %s → %s', v_viajes_antes, v_viajes_despues) else '' end),
           '/logistica'
    from public.user_roles ur where ur.role in ('logistica', 'admin');
  end if;

  if jsonb_array_length(coalesce(v_imp->'personal', '[]'::jsonb)) > 0 then
    insert into public.notificaciones (user_id, titulo, cuerpo, enlace)
    select distinct ur.user_id, 'Cambió el personal de un evento',
           format('%s (%s): %s. Los cupos ya están ajustados%s.', e.nombre_evento, to_char(e.fecha_evento, 'DD/MM'),
                  (select string_agg(format('%s %s → %s', l->>'nombre', l->>'antes', l->>'despues'), ', ') from jsonb_array_elements(v_imp->'personal') l),
                  case when exists (select 1 from jsonb_array_elements(v_imp->'personal') l where (l->>'despues')::int < (l->>'antes')::int)
                       then '; si un cupo baja y ya tenía gente asignada, quita a quien sobra' else '' end),
           '/personal/asignacion'
    from public.user_roles ur where ur.role in ('personal', 'admin');
  end if;

  if (v_imp->>'delta_precio')::numeric > 0 then
    perform public._fn_aplicar_alza_evento($q$);
  n := replace(n, $q$    (select 'menaje: ' || string_agg($q$,
                  $q$    (select 'personal: ' || string_agg(format('%s %s → %s', l->>'nombre', l->>'antes', l->>'despues'), ', ')
     from jsonb_array_elements(coalesce(v_imp->'personal', '[]'::jsonb)) l),
    (select 'menaje: ' || string_agg($q$);
  if n !~ 'v_viajes_antes int' or n !~ '''personal'', coalesce' or n !~ 'perform public._fn_generar_tramos' or n !~ 'Cambió el personal de un evento'
     or n !~ '''personal: ''' or n !~ 'from public.evento_requerimiento_personal where id = r.id' then
    raise exception 'No se aplicó el cambio en fn_aplicar_cambio_evento';
  end if;
  execute n;
end $$;

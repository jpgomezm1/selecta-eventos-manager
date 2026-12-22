-- QA2 hallazgos 4, 8 y 28.
-- 4)  Cambiar la fecha o el horario del evento no recalculaba el recargo de ley
--     del personal por horas (evento A: pasarlo al domingo dejaba ~$5 M sin
--     cobrar; pasarlo de día seguía cobrando un recargo que ya no aplica).
--     _fn_delta_recargo_evento calcula, renglón por renglón, el recargo con el
--     horario actual y con el nuevo (la misma regla de la cotización). La
--     diferencia entra al impacto del cambio (y se cobra o descuenta con las
--     opciones de siempre) y a la reprogramación (sube: cobro de cierre; baja:
--     se descuenta de lo que falta, o queda por devolver si ya se pagó).
-- 8)  Al subir invitados, si no alcanzaba el menaje la reserva se quedaba en la
--     cantidad vieja sin avisar: ahora se reserva todo lo libre y lo que falta
--     queda en la reserva con aviso a bodega y al comercial.
-- 28) "Compras ya está comprando" salía en eventos sin solicitudes de compra.

create or replace function public._fn_delta_recargo_evento(
  p_evento_id uuid, p_fecha date, p_hora_inicio time, p_hora_fin time, p_cantidades jsonb default '[]'::jsonb)
returns jsonb
language plpgsql stable security definer
set search_path to 'public', 'pg_temp'
as $$
declare e record; r record; v_old numeric; v_new numeric; v_l jsonb := '[]'::jsonb; v_t numeric := 0;
begin
  select * into e from public.eventos where id = p_evento_id;
  if not found then return jsonb_build_object('total', 0, 'lineas', '[]'::jsonb); end if;
  for r in
    select rq.id, rq.rol, rq.tarifa_estimada_por_persona as tarifa, rq.horas, pcc.modalidad_cobro as modalidad,
           coalesce((select (o->>'despues')::numeric from jsonb_array_elements(coalesce(p_cantidades, '[]'::jsonb)) o
                     where (o->>'requerimiento_id')::uuid = rq.id limit 1), rq.cantidad) as cant
    from public.evento_requerimiento_personal rq
    left join public.personal_costos_catalogo pcc on pcc.id = rq.personal_costo_id
    where rq.evento_id = p_evento_id and coalesce(rq.horas, 0) > 0
  loop
    v_old := (public._fn_recargo_personal_cotizado(e.fecha_evento, e.hora_inicio, e.hora_fin,
                r.modalidad, r.tarifa, r.cant, r.horas)->>'total')::numeric;
    v_new := (public._fn_recargo_personal_cotizado(coalesce(p_fecha, e.fecha_evento), coalesce(p_hora_inicio, e.hora_inicio),
                coalesce(p_hora_fin, e.hora_fin), r.modalidad, r.tarifa, r.cant, r.horas)->>'total')::numeric;
    if v_new <> v_old then
      v_l := v_l || jsonb_build_object('requerimiento_id', r.id, 'nombre', r.rol, 'antes', v_old, 'despues', v_new,
                                       'delta_precio', v_new - v_old);
      v_t := v_t + v_new - v_old;
    end if;
  end loop;
  return jsonb_build_object('total', v_t, 'lineas', v_l);
end $$;
revoke execute on function public._fn_delta_recargo_evento(uuid, date, time, time, jsonb) from public, anon, authenticated;

do $mig$
declare d text; n text;
begin
  -- Impacto del cambio: recargo por el horario nuevo + compras sin solicitudes
  d := pg_get_functiondef('public.fn_impacto_cambio_evento'::regproc);
  n := replace(d, '  v_desp int;
begin', '  v_desp int;
  v_rec jsonb := jsonb_build_object(''total'', 0, ''lineas'', ''[]''::jsonb);
begin');
  n := replace(n, '  select case when bool_and(s.estado = ''atendida'') then ''atendida''',
'  if nullif(p_cambio->>''hora_inicio'', '''') is not null or nullif(p_cambio->>''hora_fin'', '''') is not null then
    v_rec := public._fn_delta_recargo_evento(p_evento_id, null,
               nullif(p_cambio->>''hora_inicio'', '''')::time, nullif(p_cambio->>''hora_fin'', '''')::time,
               (select coalesce(jsonb_agg(jsonb_build_object(''requerimiento_id'', l->>''requerimiento_id'', ''despues'', l->>''despues'')), ''[]''::jsonb)
                from jsonb_array_elements(v_personal) l));
    v_dprecio := v_dprecio + (v_rec->>''total'')::numeric;
  end if;

  select case when bool_and(s.estado = ''atendida'') then ''atendida''');
  n := replace(n, 'from public.solicitudes_compra s where s.evento_id = p_evento_id and s.estado <> ''cancelada'';',
                  'from public.solicitudes_compra s where s.evento_id = p_evento_id and s.estado <> ''cancelada''
  having count(*) > 0;');
  n := replace(n, '    ''personal'', v_personal,', '    ''personal'', v_personal,
    ''recargo'', v_rec->''lineas'',
    ''delta_recargo'', (v_rec->>''total'')::numeric,');
  if n = d or n not like '%_fn_delta_recargo_evento%' or n not like '%having count(*) > 0%' or n not like '%''delta_recargo''%' then
    raise exception 'fn_impacto_cambio_evento: no se aplicaron los reemplazos';
  end if;
  execute n;

  -- Aplicar el cambio: el recargo queda en el subtotal del renglón; la reserva toma todo lo libre
  d := pg_get_functiondef('public.fn_aplicar_cambio_evento'::regproc);
  n := replace(d, '  select coalesce(sum(viajes), 0), count(*) > 0 into v_viajes_antes, v_tramos',
'  for r in select (l->>''requerimiento_id'')::uuid id, (l->>''delta_precio'')::numeric delta
           from jsonb_array_elements(coalesce(v_imp->''recargo'', ''[]''::jsonb)) l
  loop
    update public.evento_requerimiento_personal set subtotal = coalesce(subtotal, 0) + r.delta where id = r.id;
  end loop;

  select coalesce(sum(viajes), 0), count(*) > 0 into v_viajes_antes, v_tramos');
  n := replace(n, '  if jsonb_array_length(v_extra) > 0 then
    insert into public.bodega_envios_urgentes',
'  if jsonb_array_length(coalesce(v_imp->''menaje'', ''[]''::jsonb)) > 0 and not v_despachado then
    perform public._fn_reservar_menaje_evento(p_evento_id, true);
  end if;
  if jsonb_array_length(v_extra) > 0 then
    insert into public.bodega_envios_urgentes');
  if n = d or n not like '%v_imp->''recargo''%' or n not like '%_fn_reservar_menaje_evento(p_evento_id, true)%' then
    raise exception 'fn_aplicar_cambio_evento: no se aplicaron los reemplazos';
  end if;
  execute n;

  -- Reprogramar: la diferencia del recargo se cobra o se descuenta
  d := pg_get_functiondef('public._fn_reprogramar_evento'::regproc);
  n := replace(d, '  v_traslados text; v_enlace text := ''/eventos/'' || p_evento_id; v_txt text;
begin', '  v_traslados text; v_enlace text := ''/eventos/'' || p_evento_id; v_txt text;
  v_rec jsonb; v_rtot numeric; v_dest text; r record;
begin');
  n := replace(n, '  v_imp := public._fn_impacto_reprogramar(p_evento_id, p_nueva_fecha);
', '  v_imp := public._fn_impacto_reprogramar(p_evento_id, p_nueva_fecha);
  v_rec := public._fn_delta_recargo_evento(p_evento_id, p_nueva_fecha, null, null);
  v_rtot := round((v_rec->>''total'')::numeric);
');
  n := replace(n, '  update public.eventos set fecha_evento = p_nueva_fecha, updated_at = now() where id = p_evento_id;
', '  update public.eventos set fecha_evento = p_nueva_fecha, updated_at = now() where id = p_evento_id;

  -- QA2 #4 · recargo de ley con la fecha nueva
  if abs(v_rtot) >= 1 then
    for r in select (l->>''requerimiento_id'')::uuid id, (l->>''delta_precio'')::numeric delta from jsonb_array_elements(v_rec->''lineas'') l loop
      update public.evento_requerimiento_personal set subtotal = coalesce(subtotal, 0) + r.delta where id = r.id;
    end loop;
    if v_rtot > 0 then
      perform public._fn_aplicar_alza_evento(p_evento_id, v_rtot, ''cierre'', ''Recargo de ley por el cambio de fecha: '' || p_motivo, e.estado = ''congelado'');
    else
      begin
        perform public._fn_validar_baja(p_evento_id, v_rtot, ''descontar'', null);
        v_dest := ''descontar'';
      exception when sqlstate ''22023'' then
        v_dest := ''devolver'';
      end;
      perform public._fn_aplicar_baja_evento(p_evento_id, v_rtot, v_dest, null, ''Recargo de ley por el cambio de fecha: '' || p_motivo);
    end if;
  end if;
');
  if n = d or n not like '%v_rtot > 0%' or n not like '%v_rtot := round%' then
    raise exception '_fn_reprogramar_evento: no se aplicaron los reemplazos';
  end if;
  execute n;

  -- Lo que se ve antes de reprogramar (y en la aprobación)
  d := pg_get_functiondef('public._fn_impacto_reprogramar'::regproc);
  n := replace(d, '    ''traslados_directos_que_se_quitan'', v_tras);',
'    ''traslados_directos_que_se_quitan'', v_tras,
    ''recargo_de_ley'', (select case when abs(t) < 1 then ''Sin cambio''
                                     when t > 0 then ''Sube $'' || replace(to_char(round(t), ''FM999,999,999,990''), '','', ''.'') || '' (se cobra al cierre)''
                                     else ''Baja $'' || replace(to_char(round(-t), ''FM999,999,999,990''), '','', ''.'') || '' (se descuenta de lo que falta por pagar)'' end
                        from (select (public._fn_delta_recargo_evento(p_evento_id, p_nueva_fecha, null, null)->>''total'')::numeric t) x));');
  if n = d then raise exception '_fn_impacto_reprogramar: no se aplicó el reemplazo'; end if;
  execute n;
end $mig$;

-- Vista previa en el diálogo de reprogramar (quien puede reprogramar: admin y comercial)
create or replace function public.fn_impacto_reprogramar(p_evento_id uuid, p_nueva_fecha date)
returns jsonb language plpgsql stable security definer set search_path to 'public', 'pg_temp' as $$
begin
  if not public.has_any_role_ver('{admin,comercial,finanzas}'::public.user_role[]) then
    raise exception 'No tienes permiso para ver este impacto.' using errcode = '42501';
  end if;
  return public._fn_impacto_reprogramar(p_evento_id, p_nueva_fecha);
end $$;
revoke execute on function public.fn_impacto_reprogramar(uuid, date) from public, anon;
grant execute on function public.fn_impacto_reprogramar(uuid, date) to authenticated;

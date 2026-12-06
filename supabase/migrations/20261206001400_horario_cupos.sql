-- Diagnóstico 08 · E1: horario del cupo de personal.
--
-- Antes: los cargos de servicio arrancaban a la hora del servicio y duraban lo cotizado, que es la
-- jornada completa (montaje + servicio, ver horasJornadaEvento en src/lib/horasTurno.ts). Resultado:
-- un mesero de 10 h en un evento de 13:00 (montaje) a 23:00 quedaba citado de 18:00 a 04:00.
-- Además '%MONTAJE%' también atrapaba DESMONTAJE, y un cambio de horario del evento no movía el cupo.
--
-- Ahora:
--   · servicio (y cualquier otro cargo): termina cuando termina el evento y empieza las horas
--     cotizadas antes (13:00–23:00 en el ejemplo). Sin horas: el horario del servicio.
--   · montaje: empieza al montaje; dura lo cotizado o hasta que empieza el servicio.
--   · desmontaje: empieza cuando termina el evento; dura lo cotizado.
--   · el horario se recalcula siempre que cambia el evento o el requerimiento; las asignaciones se
--     mueven con el cupo salvo que alguien les haya cambiado la hora a mano.
--   · se puede marcar la entrada al día siguiente (link y capitán) cuando el turno empieza después de
--     medianoche (desmontaje a la 1 a. m.).

create or replace function public._fn_horario_cupo(p_rol text, p_horas numeric, p_montaje time, p_inicio time, p_fin time)
returns table (ini time, fin time) language sql immutable set search_path = public, pg_temp as $$
  select
    case
      when p_rol ilike '%DESMONTAJE%' then p_fin
      when p_rol ilike '%MONTAJE%' then coalesce(p_montaje, p_inicio)
      when p_horas is not null and p_fin is not null then p_fin - make_interval(mins => round(p_horas * 60)::int)
      else p_inicio
    end,
    case
      when p_rol ilike '%DESMONTAJE%' then
        case when p_horas is not null and p_fin is not null then p_fin + make_interval(mins => round(p_horas * 60)::int) end
      when p_rol ilike '%MONTAJE%' then
        case when p_horas is not null and coalesce(p_montaje, p_inicio) is not null
             then coalesce(p_montaje, p_inicio) + make_interval(mins => round(p_horas * 60)::int)
             else p_inicio end
      else p_fin
    end;
$$;
revoke execute on function public._fn_horario_cupo(text, numeric, time, time, time) from public, anon;

create or replace function public.fn_sincronizar_cupos_evento(p_evento_id uuid)
 returns void
 language plpgsql
 security definer
 set search_path to 'public', 'pg_temp'
as $function$
declare ev record;
begin
  select * into ev from public.eventos where id = p_evento_id;
  if not found then return; end if;

  -- Una sola sentencia: todas las partes ven el horario viejo del cupo, así la asignación solo se
  -- mueve si tenía exactamente ese horario (nadie la cambió a mano).
  with d as (
    select r.id as requerimiento_id, r.evento_id, r.personal_costo_id, coalesce(r.rol, 'Personal') as cargo,
           greatest(coalesce(r.cantidad, 0), 0) as cantidad, h.ini, h.fin
    from public.evento_requerimiento_personal r
    cross join lateral public._fn_horario_cupo(r.rol, r.horas, ev.hora_montaje_inicio, ev.hora_inicio, ev.hora_fin) h
    where r.evento_id = p_evento_id
  ), asignaciones as (
    update public.evento_personal ep
       set hora_inicio = d.ini, hora_fin = d.fin
      from public.evento_cupos_personal c
      join d on d.requerimiento_id = c.requerimiento_id
     where ep.cupo_id = c.id
       and ep.hora_inicio is not distinct from c.hora_inicio
       and ep.hora_fin is not distinct from c.hora_fin
       and (c.hora_inicio, c.hora_fin) is distinct from (d.ini, d.fin)
    returning ep.id
  )
  insert into public.evento_cupos_personal (evento_id, requerimiento_id, personal_costo_id, cargo, cantidad, hora_inicio, hora_fin)
  select evento_id, requerimiento_id, personal_costo_id, cargo, cantidad, ini, fin from d
  on conflict (requerimiento_id) do update
    set cargo = excluded.cargo,
        personal_costo_id = excluded.personal_costo_id,
        cantidad = greatest(excluded.cantidad, (select count(*) from public.evento_personal ep where ep.cupo_id = evento_cupos_personal.id)),
        hora_inicio = excluded.hora_inicio,
        hora_fin = excluded.hora_fin;

  delete from public.evento_cupos_personal c
  where c.evento_id = p_evento_id and c.requerimiento_id is not null
    and not exists (select 1 from public.evento_requerimiento_personal r where r.id = c.requerimiento_id)
    and not exists (select 1 from public.evento_personal ep where ep.cupo_id = c.id);
  update public.evento_cupos_personal c set requerimiento_id = null
  where c.evento_id = p_evento_id and c.requerimiento_id is not null
    and not exists (select 1 from public.evento_requerimiento_personal r where r.id = c.requerimiento_id);
end;
$function$;

-- Entrada después de medianoche: un turno que empieza antes (en el reloj) que lo más temprano del evento
-- es de la madrugada siguiente.
do $$
declare d text; n text;
begin
  d := pg_get_functiondef('public.fn_marcar_turno(text, text, double precision, double precision, double precision)'::regprocedure);
  n := replace(d,
    $q$  select e.fecha_evento, e.estado into ev from public.evento_personal ep join public.eventos e on e.id = ep.evento_id where ep.id = t.evento_personal_id;$q$,
    $q$  select e.fecha_evento, e.estado,
         (ep.hora_inicio is not null and ep.hora_inicio < least(coalesce(e.hora_montaje_inicio, e.hora_inicio), e.hora_inicio)) as madrugada
    into ev from public.evento_personal ep join public.eventos e on e.id = ep.evento_id where ep.id = t.evento_personal_id;$q$);
  n := replace(n,
    $q$  if v_hoy <> ev.fecha_evento and not (p_tipo = 'salida' and v_hoy = ev.fecha_evento + 1) then$q$,
    $q$  if v_hoy <> ev.fecha_evento and not ((p_tipo = 'salida' or coalesce(ev.madrugada, false)) and v_hoy = ev.fecha_evento + 1) then$q$);
  if n = d or position('madrugada' in n) = 0 or position('coalesce(ev.madrugada' in n) = 0 then
    raise exception 'No se aplicó el cambio en fn_marcar_turno';
  end if;
  execute n;

  d := pg_get_functiondef('public.fn_marcar_capitan(uuid, text, time without time zone)'::regprocedure);
  n := replace(d,
    $q$  select x.*, e.fecha_evento into ep from public.evento_personal x join public.eventos e on e.id = x.evento_id where x.id = p_evento_personal_id;$q$,
    $q$  select x.*, e.fecha_evento, least(coalesce(e.hora_montaje_inicio, e.hora_inicio), e.hora_inicio) as ev_desde
    into ep from public.evento_personal x join public.eventos e on e.id = x.evento_id where x.id = p_evento_personal_id;$q$);
  n := replace(n,
    $q$  v_ts := case when p_hora is null then now() else (ep.fecha_evento + p_hora) at time zone 'America/Bogota' end;$q$,
    $q$  v_ts := case when p_hora is null then now() else (ep.fecha_evento + p_hora) at time zone 'America/Bogota' end;
  -- Entrada de madrugada (desmontaje a la 1 a. m.): la hora es del día siguiente.
  if p_tipo = 'entrada' and p_hora is not null and ep.ev_desde is not null and p_hora < ep.ev_desde
     and ep.hora_inicio is not null and ep.hora_inicio < ep.ev_desde then
    v_ts := v_ts + interval '1 day';
  end if;$q$);
  if n = d or position('ev_desde' in n) = 0 or position('Entrada de madrugada' in n) = 0 then
    raise exception 'No se aplicó el cambio en fn_marcar_capitan';
  end if;
  execute n;
end $$;

-- Recalcular los cupos existentes con la regla nueva.
do $$
declare e uuid;
begin
  for e in select distinct evento_id from public.evento_requerimiento_personal loop
    perform public.fn_sincronizar_cupos_evento(e);
  end loop;
end $$;

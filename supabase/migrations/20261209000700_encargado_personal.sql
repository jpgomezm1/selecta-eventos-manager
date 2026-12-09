-- Recorrido R14 (#97, #98) · el encargado y su personal.
-- #97 "No vino" solo desde el día del evento (jornada de Colombia).
do $$
declare d text; n text;
begin
  d := pg_get_functiondef('public.fn_marcar_ausente'::regproc);
  n := replace(d, $a$  if p_ausente and exists (select 1 from public.evento_personal where id = p_evento_personal_id and estado_pago = 'pagado') then$a$,
  $b$  if p_ausente and (select fecha_evento from public.eventos where id = v_evento) > ((now() at time zone 'America/Bogota') - interval '5 hours')::date then
    raise exception 'El evento es el %: "no vino" se marca ese día. Si avisó que no va, Personal le cambia el turno.',
      (select to_char(fecha_evento, 'DD/MM') from public.eventos where id = v_evento) using errcode = '22023';
  end if;
  if p_ausente and exists (select 1 from public.evento_personal where id = p_evento_personal_id and estado_pago = 'pagado') then$b$);
  if n = d then raise exception 'fn_marcar_ausente: el reemplazo no aplicó'; end if;
  execute n;
end $$;

-- #97 Cabecera de la pantalla: qué evento, cuándo y cuántos cupos siguen sin persona.
create or replace function public.fn_resumen_personal_evento(p_evento_id uuid)
 returns jsonb language plpgsql stable security definer set search_path to 'public', 'pg_temp'
as $function$
begin
  if not public.fn_puede_registrar_personal(p_evento_id) then
    raise exception 'Solo el encargado del evento registra al personal.' using errcode = '42501';
  end if;
  return (
    select jsonb_build_object('nombre', e.nombre_evento, 'fecha', e.fecha_evento,
      'sin_cubrir', coalesce((
        select jsonb_agg(jsonb_build_object('cargo', c.cargo, 'faltan', c.cantidad - x.n) order by c.hora_inicio, c.cargo)
        from public.evento_cupos_personal c
        cross join lateral (select count(*) n from public.evento_personal ep where ep.cupo_id = c.id and not ep.ausente) x
        where c.evento_id = e.id and c.cantidad > x.n), '[]'::jsonb))
    from public.eventos e where e.id = p_evento_id);
end;
$function$;
revoke execute on function public.fn_resumen_personal_evento(uuid) from public, anon;
grant execute on function public.fn_resumen_personal_evento(uuid) to authenticated;

-- #98 Buscar en el personal por nombre o cédula para el reemplazo (el encargado no lee la tabla personal).
create or replace function public.fn_buscar_personal_reemplazo(p_evento_id uuid, p_q text)
 returns table(id uuid, nombre text, rol text, cedula_fin text)
 language plpgsql stable security definer set search_path to 'public', 'pg_temp'
as $function$
begin
  if not public.fn_puede_registrar_personal(p_evento_id) then
    raise exception 'Solo el encargado del evento registra al personal.' using errcode = '42501';
  end if;
  if length(trim(coalesce(p_q, ''))) < 3 then return; end if;
  return query
  select p.id, p.nombre_completo, p.rol::text, right(regexp_replace(coalesce(p.numero_cedula, ''), '\D', '', 'g'), 4)
  from public.personal p
  where (p.nombre_completo ilike '%' || trim(p_q) || '%'
         or regexp_replace(coalesce(p.numero_cedula, ''), '\D', '', 'g') like regexp_replace(p_q, '\D', '', 'g') || '%' and p_q ~ '\d{3}')
    and not exists (select 1 from public.evento_personal ep where ep.evento_id = p_evento_id and ep.personal_id = p.id)
  order by extensions.similarity(p.nombre_completo, p_q) desc, p.nombre_completo
  limit 8;
end;
$function$;
revoke execute on function public.fn_buscar_personal_reemplazo(uuid, text) from public, anon;
grant execute on function public.fn_buscar_personal_reemplazo(uuid, text) to authenticated;

-- #98 Quién cubrió a cada ausente y a quién reemplaza cada uno.
drop function if exists public.fn_personal_del_evento(uuid);
create function public.fn_personal_del_evento(p_evento_id uuid)
 returns table(evento_personal_id uuid, nombre text, telefono text, cargo text, hora_inicio time, hora_fin time, ausente boolean,
               link_entrada timestamptz, link_entrada_validacion text, link_entrada_distancia numeric,
               link_salida timestamptz, link_salida_validacion text, link_salida_distancia numeric,
               capitan_entrada timestamptz, capitan_salida timestamptz, entrada timestamptz, salida timestamptz, horas_reales numeric,
               cubierto_por text, reemplaza_a text)
 language plpgsql stable security definer set search_path to 'public', 'pg_temp'
as $function$
#variable_conflict use_column
begin
  if not public.fn_puede_registrar_personal(p_evento_id) then
    raise exception 'Solo el encargado del evento registra al personal.' using errcode = '42501';
  end if;
  return query
  select ep.id, p.nombre_completo, p.telefono, coalesce(c.cargo, p.rol), ep.hora_inicio, ep.hora_fin, ep.ausente,
         le.marcado_at, le.validacion, round(le.distancia_m)::numeric,
         ls.marcado_at, ls.validacion, round(ls.distancia_m)::numeric,
         ce.marcado_at, cs.marcado_at,
         coalesce(ce.marcado_at, le.marcado_at), coalesce(cs.marcado_at, ls.marcado_at),
         case when coalesce(ce.marcado_at, le.marcado_at) is not null and coalesce(cs.marcado_at, ls.marcado_at) is not null
              then round(extract(epoch from coalesce(cs.marcado_at, ls.marcado_at) - coalesce(ce.marcado_at, le.marcado_at)) / 3600.0, 2) end,
         (select p2.nombre_completo from public.evento_personal ep2 join public.personal p2 on p2.id = ep2.personal_id
           where ep2.evento_id = ep.evento_id and ep2.notas_pago = 'Reemplazo de ' || p.nombre_completo limit 1),
         case when ep.notas_pago like 'Reemplazo de %' then substr(ep.notas_pago, 14) end
  from public.evento_personal ep
  join public.personal p on p.id = ep.personal_id
  left join public.evento_cupos_personal c on c.id = ep.cupo_id
  left join public.evento_personal_marcas le on le.evento_personal_id = ep.id and le.tipo = 'entrada' and le.origen = 'link'
  left join public.evento_personal_marcas ls on ls.evento_personal_id = ep.id and ls.tipo = 'salida' and ls.origen = 'link'
  left join public.evento_personal_marcas ce on ce.evento_personal_id = ep.id and ce.tipo = 'entrada' and ce.origen = 'capitan'
  left join public.evento_personal_marcas cs on cs.evento_personal_id = ep.id and cs.tipo = 'salida' and cs.origen = 'capitan'
  where ep.evento_id = p_evento_id
  order by c.hora_inicio nulls last, c.cargo nulls last, p.nombre_completo;
end;
$function$;
revoke execute on function public.fn_personal_del_evento(uuid) from public, anon;
grant execute on function public.fn_personal_del_evento(uuid) to authenticated;

-- F2.1.6 · Registro de entrada y salida por el capitán (encargado del evento).
-- Prima sobre el autorregistro del link. También marca "no vino".

alter table public.evento_personal add column if not exists ausente boolean not null default false;

create or replace function public.fn_puede_registrar_personal(p_evento_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select public.has_any_role('{admin,operaciones,personal}'::public.user_role[])
      or exists (select 1 from public.eventos where id = p_evento_id and encargado_id = auth.uid());
$$;
revoke execute on function public.fn_puede_registrar_personal(uuid) from public, anon;
grant execute on function public.fn_puede_registrar_personal(uuid) to authenticated;

-- Lista del personal del evento con las marcas. La efectiva es la del capitán si existe.
create or replace function public.fn_personal_del_evento(p_evento_id uuid)
returns table (
  evento_personal_id uuid, nombre text, telefono text, cargo text, hora_inicio time, hora_fin time, ausente boolean,
  link_entrada timestamptz, link_entrada_validacion text, link_entrada_distancia numeric,
  link_salida timestamptz, link_salida_validacion text, link_salida_distancia numeric,
  capitan_entrada timestamptz, capitan_salida timestamptz,
  entrada timestamptz, salida timestamptz, horas_reales numeric
)
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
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
              then round(extract(epoch from coalesce(cs.marcado_at, ls.marcado_at) - coalesce(ce.marcado_at, le.marcado_at)) / 3600.0, 2) end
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
$$;
revoke execute on function public.fn_personal_del_evento(uuid) from public, anon;
grant execute on function public.fn_personal_del_evento(uuid) to authenticated;

-- Marca del capitán. p_hora null = ahora. La hora escrita se toma en el día del evento
-- (hora de Colombia); una salida anterior o igual a la entrada pasa al día siguiente.
create or replace function public.fn_marcar_capitan(p_evento_personal_id uuid, p_tipo text, p_hora time)
returns timestamptz
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare ep record; v_ts timestamptz; v_entrada timestamptz;
begin
  if p_tipo not in ('entrada', 'salida') then raise exception 'Marca no válida.'; end if;
  select x.*, e.fecha_evento into ep from public.evento_personal x join public.eventos e on e.id = x.evento_id where x.id = p_evento_personal_id;
  if not found then raise exception 'Asignación no encontrada.'; end if;
  if not public.fn_puede_registrar_personal(ep.evento_id) then
    raise exception 'Solo el encargado del evento registra al personal.' using errcode = '42501';
  end if;

  v_ts := case when p_hora is null then now() else (ep.fecha_evento + p_hora) at time zone 'America/Bogota' end;
  if p_tipo = 'salida' then
    select coalesce(
      (select marcado_at from public.evento_personal_marcas where evento_personal_id = ep.id and tipo = 'entrada' and origen = 'capitan'),
      (select marcado_at from public.evento_personal_marcas where evento_personal_id = ep.id and tipo = 'entrada' and origen = 'link')
    ) into v_entrada;
    if v_entrada is null then raise exception 'Primero registra la entrada.'; end if;
    if p_hora is not null and v_ts <= v_entrada then v_ts := v_ts + interval '1 day'; end if;
    if v_ts <= v_entrada then raise exception 'La salida tiene que ser después de la entrada.'; end if;
  end if;

  insert into public.evento_personal_marcas (evento_personal_id, tipo, origen, marcado_at, validacion, registrado_por)
  values (ep.id, p_tipo, 'capitan', v_ts, 'capitan', auth.uid())
  on conflict (evento_personal_id, tipo, origen) do update
    set marcado_at = excluded.marcado_at, registrado_por = excluded.registrado_por;
  update public.evento_personal set ausente = false where id = ep.id and ausente;
  return v_ts;
end;
$$;
revoke execute on function public.fn_marcar_capitan(uuid, text, time) from public, anon;
grant execute on function public.fn_marcar_capitan(uuid, text, time) to authenticated;

create or replace function public.fn_marcar_ausente(p_evento_personal_id uuid, p_ausente boolean)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare v_evento uuid;
begin
  select evento_id into v_evento from public.evento_personal where id = p_evento_personal_id;
  if not found then raise exception 'Asignación no encontrada.'; end if;
  if not public.fn_puede_registrar_personal(v_evento) then
    raise exception 'Solo el encargado del evento registra al personal.' using errcode = '42501';
  end if;
  if p_ausente and exists (select 1 from public.evento_personal where id = p_evento_personal_id and estado_pago = 'pagado') then
    raise exception 'Ya se le pagó este turno.';
  end if;
  update public.evento_personal set ausente = p_ausente where id = p_evento_personal_id;
  if p_ausente then
    delete from public.evento_personal_marcas where evento_personal_id = p_evento_personal_id and origen = 'capitan';
  end if;
end;
$$;
revoke execute on function public.fn_marcar_ausente(uuid, boolean) from public, anon;
grant execute on function public.fn_marcar_ausente(uuid, boolean) to authenticated;

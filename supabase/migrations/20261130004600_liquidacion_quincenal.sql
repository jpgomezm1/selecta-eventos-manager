-- F2.1.9 · Liquidación quincenal única. Una sola forma de pagar, siempre con comprobante.
-- borrador (por quincena) → revisar / ajustar → pagar. Al pagar: un registro_pagos
-- (comprobante) por persona, turnos en "pagado" y eventos liquidados.
-- Un turno solo pasa a "pagado" desde aquí (trigger): los caminos viejos quedan cerrados.

create sequence if not exists public.comprobante_pago_seq;

create table if not exists public.liquidaciones (
  id uuid primary key default gen_random_uuid(),
  desde date not null,
  hasta date not null check (hasta >= desde),
  estado text not null default 'borrador' check (estado in ('borrador', 'pagada')),
  creada_por uuid default auth.uid(),
  created_at timestamptz not null default now(),
  pagada_at timestamptz,
  pagada_por uuid,
  fecha_pago date,
  metodo_pago text,
  notas text
);
alter table public.liquidaciones enable row level security;
create policy leer on public.liquidaciones for select using (public.has_any_role('{admin,personal,finanzas}'::public.user_role[]));

-- personal_id / evento_id sin FK a propósito: con FK esta tabla haría de puente
-- personal ↔ eventos para PostgREST (como evento_personal) y volvería ambiguos embeds.
create table if not exists public.liquidacion_lineas (
  id uuid primary key default gen_random_uuid(),
  liquidacion_id uuid not null references public.liquidaciones(id) on delete cascade,
  evento_personal_id uuid not null unique references public.evento_personal(id) on delete cascade,
  personal_id uuid not null,
  evento_id uuid not null,
  fecha date not null,
  modalidad text,
  horas numeric,
  horas_base numeric,
  base numeric not null default 0,
  pago_extra numeric not null default 0,
  recargos numeric not null default 0,
  recargos_detalle jsonb not null default '[]'::jsonb,
  ajuste numeric not null default 0,
  motivo_ajuste text,
  total numeric generated always as (base + pago_extra + recargos + ajuste) stored,
  avisos text[] not null default '{}'
);
create index if not exists liquidacion_lineas_liq_idx on public.liquidacion_lineas (liquidacion_id);
alter table public.liquidacion_lineas enable row level security;
create policy leer on public.liquidacion_lineas for select using (public.has_any_role('{admin,personal,finanzas}'::public.user_role[]));

alter table public.registro_pagos add column if not exists liquidacion_id uuid references public.liquidaciones(id) on delete set null;
alter table public.registro_pagos drop constraint if exists registro_pagos_tipo_liquidacion_check;
alter table public.registro_pagos add constraint registro_pagos_tipo_liquidacion_check
  check (tipo_liquidacion in ('evento', 'multiple', 'quincenal'));

-- ── Candado: "pagado" solo desde la liquidación ───────────────────────────
create or replace function public.trg_pago_solo_por_liquidacion()
returns trigger
language plpgsql
set search_path = public, pg_temp
as $$
begin
  if new.estado_pago = 'pagado' and coalesce(old.estado_pago, '') <> 'pagado'
     and coalesce(current_setting('selecta.liquidando', true), '') <> 'on' then
    raise exception 'Los turnos se pagan desde la liquidación quincenal (Personal → Liquidación).' using errcode = '42501';
  end if;
  if old.estado_pago = 'pagado' and new.estado_pago <> 'pagado'
     and coalesce(current_setting('selecta.liquidando', true), '') <> 'on' then
    raise exception 'Un turno pagado no se puede volver a pendiente.' using errcode = '42501';
  end if;
  return new;
end;
$$;
drop trigger if exists trg_pago_solo_por_liquidacion on public.evento_personal;
create trigger trg_pago_solo_por_liquidacion before update of estado_pago on public.evento_personal
  for each row execute function public.trg_pago_solo_por_liquidacion();

create or replace function public.trg_pago_solo_por_liquidacion_ins()
returns trigger
language plpgsql
set search_path = public, pg_temp
as $$
begin
  if new.estado_pago = 'pagado' and coalesce(current_setting('selecta.liquidando', true), '') <> 'on' then
    raise exception 'Los turnos se pagan desde la liquidación quincenal.' using errcode = '42501';
  end if;
  return new;
end;
$$;
drop trigger if exists trg_pago_solo_por_liquidacion_ins on public.evento_personal;
create trigger trg_pago_solo_por_liquidacion_ins before insert on public.evento_personal
  for each row execute function public.trg_pago_solo_por_liquidacion_ins();

-- ── Cálculo de una línea ───────────────────────────────────────────────────
create or replace function public.fn_calcular_linea_liquidacion(p_evento_personal_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
declare
  ep record; v_ent timestamptz; v_sal timestamptz; v_ini_plan timestamptz; v_fin_plan timestamptz;
  v_horas numeric; v_plan numeric; v_base_h numeric; v_base numeric; v_rec jsonb; v_avisos text[] := '{}';
  v_tol int := coalesce((public.get_parametro('hora_extra_tolerancia_min', '{}'::jsonb))::int, 15);
begin
  select x.*, e.fecha_evento, p.modalidad_cobro, p.tarifa, p.id as pid into ep
  from public.evento_personal x join public.eventos e on e.id = x.evento_id join public.personal p on p.id = x.personal_id
  where x.id = p_evento_personal_id;

  v_ent := (select marcado_at from public.evento_personal_marcas where evento_personal_id = ep.id and tipo = 'entrada' order by origen = 'capitan' desc limit 1);
  v_sal := (select marcado_at from public.evento_personal_marcas where evento_personal_id = ep.id and tipo = 'salida' order by origen = 'capitan' desc limit 1);
  if ep.hora_inicio is not null and ep.hora_fin is not null then
    v_ini_plan := (ep.fecha_evento + ep.hora_inicio) at time zone 'America/Bogota';
    v_fin_plan := ((ep.fecha_evento + case when ep.hora_fin <= ep.hora_inicio then 1 else 0 end) + ep.hora_fin) at time zone 'America/Bogota';
    v_plan := round(extract(epoch from v_fin_plan - v_ini_plan) / 3600.0, 2);
  end if;

  if v_ent is not null and v_sal is not null then
    v_horas := round(extract(epoch from v_sal - v_ent) / 3600.0, 2);
  elsif ep.horas_trabajadas is not null then
    v_horas := ep.horas_trabajadas;
    v_avisos := array_append(v_avisos, 'Sin marcas de entrada y salida: horas cargadas a mano'::text);
  else
    v_horas := v_plan;
    v_avisos := array_append(v_avisos, 'Sin marcas de entrada y salida: se toma el horario cotizado'::text);
  end if;

  -- Lo que pasa del horario cotizado se paga como hora extra (F2.1.7), no como hora normal.
  v_base_h := case when v_plan is not null and v_horas is not null then least(v_horas, v_plan) else v_horas end;
  v_base := case ep.modalidad_cobro
              when 'por_hora' then round(ep.tarifa * coalesce(v_base_h, 0))
              else ep.tarifa end;
  if ep.modalidad_cobro = 'por_hora' and v_base_h is null then
    v_avisos := array_append(v_avisos, 'Sin horas: el pago por hora queda en $0'::text);
  end if;
  if v_sal is not null and v_fin_plan is not null and v_sal > v_fin_plan + make_interval(mins => v_tol) and coalesce(ep.horas_extra, 0) = 0 then
    v_avisos := array_append(v_avisos, 'Salió después de la hora cotizada y las horas extra no se aplicaron en el evento'::text);
  end if;

  v_rec := public.fn_recargos_evento_personal(ep.id);
  return jsonb_build_object(
    'personal_id', ep.pid, 'evento_id', ep.evento_id, 'fecha', ep.fecha_evento, 'modalidad', ep.modalidad_cobro,
    'horas', v_horas, 'horas_base', v_base_h, 'base', coalesce(v_base, 0), 'pago_extra', coalesce(ep.pago_extra, 0),
    'recargos', coalesce((v_rec->>'total')::numeric, 0), 'recargos_detalle', coalesce(v_rec->'detalle', '[]'::jsonb),
    'avisos', to_jsonb(v_avisos)
  );
end;
$$;
revoke execute on function public.fn_calcular_linea_liquidacion(uuid) from public, anon, authenticated;

create or replace function public.fn_llenar_lineas(p_liquidacion_id uuid)
returns int
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare l record; ep record; j jsonb; v_n int := 0; v_ajustes jsonb;
begin
  select * into l from public.liquidaciones where id = p_liquidacion_id;
  -- conservar ajustes al recalcular
  select coalesce(jsonb_object_agg(evento_personal_id::text, jsonb_build_object('a', ajuste, 'm', motivo_ajuste)), '{}'::jsonb) into v_ajustes
  from public.liquidacion_lineas where liquidacion_id = l.id and ajuste <> 0;
  delete from public.liquidacion_lineas where liquidacion_id = l.id;

  for ep in
    select x.id from public.evento_personal x join public.eventos e on e.id = x.evento_id
    where e.fecha_evento between l.desde and l.hasta
      and coalesce(e.estado, '') <> 'cancelado'
      and not x.ausente
      and coalesce(x.estado_pago, 'pendiente') <> 'pagado'
      and not exists (select 1 from public.liquidacion_lineas o where o.evento_personal_id = x.id)
  loop
    j := public.fn_calcular_linea_liquidacion(ep.id);
    insert into public.liquidacion_lineas (liquidacion_id, evento_personal_id, personal_id, evento_id, fecha, modalidad, horas, horas_base,
                                           base, pago_extra, recargos, recargos_detalle, avisos, ajuste, motivo_ajuste)
    values (l.id, ep.id, (j->>'personal_id')::uuid, (j->>'evento_id')::uuid, (j->>'fecha')::date, j->>'modalidad',
            (j->>'horas')::numeric, (j->>'horas_base')::numeric, (j->>'base')::numeric, (j->>'pago_extra')::numeric,
            (j->>'recargos')::numeric, j->'recargos_detalle', array(select jsonb_array_elements_text(j->'avisos')),
            coalesce((v_ajustes->ep.id::text->>'a')::numeric, 0), v_ajustes->ep.id::text->>'m');
    v_n := v_n + 1;
  end loop;
  return v_n;
end;
$$;
revoke execute on function public.fn_llenar_lineas(uuid) from public, anon, authenticated;

-- ── Acciones ───────────────────────────────────────────────────────────────
create or replace function public.fn_crear_liquidacion(p_desde date, p_hasta date)
returns uuid
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare v_id uuid;
begin
  if not public.has_any_role('{admin,personal,finanzas}'::public.user_role[]) then
    raise exception 'Solo personal o finanzas liquidan.' using errcode = '42501';
  end if;
  if exists (select 1 from public.liquidaciones where estado = 'borrador' and daterange(desde, hasta, '[]') && daterange(p_desde, p_hasta, '[]')) then
    raise exception 'Ya hay una liquidación en borrador que cubre esas fechas: ábrela o elimínala.';
  end if;
  insert into public.liquidaciones (desde, hasta) values (p_desde, p_hasta) returning id into v_id;
  perform public.fn_llenar_lineas(v_id);
  return v_id;
end;
$$;
revoke execute on function public.fn_crear_liquidacion(date, date) from public, anon;
grant execute on function public.fn_crear_liquidacion(date, date) to authenticated;

create or replace function public.fn_recalcular_liquidacion(p_id uuid)
returns int
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if not public.has_any_role('{admin,personal,finanzas}'::public.user_role[]) then
    raise exception 'Solo personal o finanzas liquidan.' using errcode = '42501';
  end if;
  if not exists (select 1 from public.liquidaciones where id = p_id and estado = 'borrador') then
    raise exception 'Solo se recalcula una liquidación en borrador.';
  end if;
  return public.fn_llenar_lineas(p_id);
end;
$$;
revoke execute on function public.fn_recalcular_liquidacion(uuid) from public, anon;
grant execute on function public.fn_recalcular_liquidacion(uuid) to authenticated;

create or replace function public.fn_ajustar_linea_liquidacion(p_linea_id uuid, p_ajuste numeric, p_motivo text)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if not public.has_any_role('{admin,personal,finanzas}'::public.user_role[]) then
    raise exception 'Solo personal o finanzas liquidan.' using errcode = '42501';
  end if;
  if not exists (select 1 from public.liquidacion_lineas ll join public.liquidaciones l on l.id = ll.liquidacion_id where ll.id = p_linea_id and l.estado = 'borrador') then
    raise exception 'Solo se ajusta una liquidación en borrador.';
  end if;
  if coalesce(p_ajuste, 0) <> 0 and coalesce(trim(p_motivo), '') = '' then
    raise exception 'Un ajuste necesita motivo.';
  end if;
  update public.liquidacion_lineas set ajuste = coalesce(p_ajuste, 0), motivo_ajuste = nullif(trim(p_motivo), '')
  where id = p_linea_id;
  if (select total from public.liquidacion_lineas where id = p_linea_id) < 0 then
    raise exception 'El ajuste deja el pago en negativo.';
  end if;
end;
$$;
revoke execute on function public.fn_ajustar_linea_liquidacion(uuid, numeric, text) from public, anon;
grant execute on function public.fn_ajustar_linea_liquidacion(uuid, numeric, text) to authenticated;

create or replace function public.fn_eliminar_liquidacion(p_id uuid)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if not public.has_any_role('{admin,personal,finanzas}'::public.user_role[]) then
    raise exception 'Solo personal o finanzas liquidan.' using errcode = '42501';
  end if;
  if not exists (select 1 from public.liquidaciones where id = p_id and estado = 'borrador') then
    raise exception 'Una liquidación pagada no se elimina.';
  end if;
  delete from public.liquidaciones where id = p_id;
end;
$$;
revoke execute on function public.fn_eliminar_liquidacion(uuid) from public, anon;
grant execute on function public.fn_eliminar_liquidacion(uuid) to authenticated;

create or replace function public.fn_pagar_liquidacion(p_id uuid, p_fecha_pago date, p_metodo text, p_notas text)
returns int
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare l record; r record; v_n int := 0; v_quien text;
begin
  if not public.has_any_role('{admin,personal,finanzas}'::public.user_role[]) then
    raise exception 'Solo personal o finanzas liquidan.' using errcode = '42501';
  end if;
  select * into l from public.liquidaciones where id = p_id for update;
  if not found or l.estado <> 'borrador' then raise exception 'Solo se paga una liquidación en borrador.'; end if;
  if not exists (select 1 from public.liquidacion_lineas where liquidacion_id = p_id) then raise exception 'La liquidación no tiene turnos.'; end if;
  select coalesce(nombre, 'Usuario') into v_quien from public.perfiles where user_id = auth.uid();

  perform set_config('selecta.liquidando', 'on', true);

  for r in select personal_id, sum(total) total, count(*) n from public.liquidacion_lineas where liquidacion_id = p_id group by personal_id loop
    insert into public.registro_pagos (empleado_id, fecha_pago, tipo_liquidacion, monto_total, metodo_pago, notas, usuario_liquidador, numero_comprobante, liquidacion_id)
    values (r.personal_id, p_fecha_pago, 'quincenal', r.total, p_metodo,
            'Quincena ' || to_char(l.desde, 'DD/MM') || '–' || to_char(l.hasta, 'DD/MM/YYYY') || ' · ' || r.n || ' turno(s)' || coalesce(' · ' || nullif(trim(p_notas), ''), ''),
            coalesce(v_quien, 'Usuario'), 'CP-' || lpad(nextval('public.comprobante_pago_seq')::text, 6, '0'), p_id);
    v_n := v_n + 1;
  end loop;

  update public.evento_personal ep
     set estado_pago = 'pagado', fecha_pago = p_fecha_pago, metodo_pago = p_metodo, pago_calculado = ll.total,
         horas_trabajadas = coalesce(ll.horas, ep.horas_trabajadas)
    from public.liquidacion_lineas ll
   where ll.liquidacion_id = p_id and ll.evento_personal_id = ep.id;

  -- Eventos con todo su personal (que vino) pagado → liquidados.
  update public.eventos e set estado_liquidacion = 'liquidado', fecha_liquidacion = p_fecha_pago
  where e.id in (select distinct evento_id from public.liquidacion_lineas where liquidacion_id = p_id)
    and not exists (select 1 from public.evento_personal x where x.evento_id = e.id and not x.ausente and coalesce(x.estado_pago, 'pendiente') <> 'pagado');

  update public.liquidaciones set estado = 'pagada', pagada_at = now(), pagada_por = auth.uid(), fecha_pago = p_fecha_pago,
         metodo_pago = p_metodo, notas = nullif(trim(p_notas), '')
  where id = p_id;
  perform set_config('selecta.liquidando', 'off', true);
  return v_n;
end;
$$;
revoke execute on function public.fn_pagar_liquidacion(uuid, date, text, text) from public, anon;
grant execute on function public.fn_pagar_liquidacion(uuid, date, text, text) to authenticated;

-- ── Lectura ────────────────────────────────────────────────────────────────
create or replace function public.fn_detalle_liquidacion(p_id uuid)
returns table (
  linea_id uuid, evento_personal_id uuid, personal_id uuid, nombre text, cedula text, telefono text,
  evento_id uuid, evento text, fecha date, cargo text, modalidad text, horas numeric, horas_base numeric,
  base numeric, pago_extra numeric, recargos numeric, recargos_detalle jsonb, ajuste numeric, motivo_ajuste text,
  total numeric, avisos text[], numero_comprobante text
)
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select ll.id, ll.evento_personal_id, p.id, p.nombre_completo, p.numero_cedula, p.telefono,
         e.id, e.nombre_evento, ll.fecha, coalesce(c.cargo, p.rol), ll.modalidad, ll.horas, ll.horas_base,
         ll.base, ll.pago_extra, ll.recargos, ll.recargos_detalle, ll.ajuste, ll.motivo_ajuste, ll.total, ll.avisos,
         (select rp.numero_comprobante from public.registro_pagos rp where rp.liquidacion_id = ll.liquidacion_id and rp.empleado_id = p.id limit 1)
  from public.liquidacion_lineas ll
  join public.personal p on p.id = ll.personal_id
  join public.eventos e on e.id = ll.evento_id
  left join public.evento_personal ep on ep.id = ll.evento_personal_id
  left join public.evento_cupos_personal c on c.id = ep.cupo_id
  where ll.liquidacion_id = p_id and public.has_any_role('{admin,personal,finanzas}'::public.user_role[])
  order by p.nombre_completo, ll.fecha, e.nombre_evento;
$$;
revoke execute on function public.fn_detalle_liquidacion(uuid) from public, anon;
grant execute on function public.fn_detalle_liquidacion(uuid) to authenticated;

create or replace function public.fn_listar_liquidaciones()
returns table (id uuid, desde date, hasta date, estado text, created_at timestamptz, fecha_pago date, metodo_pago text,
               personas bigint, turnos bigint, total numeric)
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select l.id, l.desde, l.hasta, l.estado, l.created_at, l.fecha_pago, l.metodo_pago,
         (select count(distinct personal_id) from public.liquidacion_lineas where liquidacion_id = l.id),
         (select count(*) from public.liquidacion_lineas where liquidacion_id = l.id),
         (select coalesce(sum(total), 0) from public.liquidacion_lineas where liquidacion_id = l.id)
  from public.liquidaciones l
  where public.has_any_role('{admin,personal,finanzas}'::public.user_role[])
  order by l.desde desc, l.created_at desc;
$$;
revoke execute on function public.fn_listar_liquidaciones() from public, anon;
grant execute on function public.fn_listar_liquidaciones() to authenticated;

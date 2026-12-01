-- F2.4.3 · Tramos automáticos del evento (D2 P7, 2b §4). El sistema genera los tramos según lo que
-- lleva el evento, no según lo que el comercial recuerde:
--   entrega_bodega  Bodega → lugar      si lleva menaje, mobiliario, decoración o equipos
--   entrega_cocina  Cocina → lugar      si lleva comida (porciones)
--   recogida        lugar → Bodega      si lleva cosas de bodega
--   urgente         Bodega → lugar      uno por cada envío urgente pedido
--   montaje         (solo manual)
-- La ventana sale de las horas del evento y se recorta al horario de cargue del lugar
-- (lugares.horario_cargue = {"desde":"HH:MM","hasta":"HH:MM"}, null = sin restricción). Se puede
-- ajustar por evento con motivo: una ventana ajustada a mano no la pisa la regeneración.
-- km, horas, costo y tarifa los llenan F2.4.4 (rutas) y F2.4.6 (cálculo).

create table if not exists public.evento_tramos (
  id uuid primary key default gen_random_uuid(),
  evento_id uuid not null references public.eventos(id) on delete cascade,
  tipo text not null check (tipo in ('entrega_bodega', 'entrega_cocina', 'recogida', 'urgente', 'montaje')),
  origen_deposito_id uuid,          -- sin FK: evita dos caminos tramos↔depositos en los embeds
  destino_deposito_id uuid,
  origen text not null,
  destino text not null,
  destino_lat double precision,
  destino_lng double precision,
  ventana_inicio timestamptz,
  ventana_fin timestamptz,
  ventana_estimada boolean not null default false,   -- el evento no tenía horas: se usaron supuestos
  ventana_manual boolean not null default false,
  motivo_ajuste text,
  volumen_m3 numeric not null default 0,
  peso_kg numeric not null default 0,
  embalajes integer not null default 0,
  viajes integer not null default 0,
  vehiculo_id uuid references public.vehiculos(id) on delete set null,
  km numeric,
  horas numeric,
  costo numeric,
  tarifa numeric,
  estado text not null default 'pendiente' check (estado in ('pendiente', 'programado', 'realizado', 'cancelado')),
  envio_urgente_id uuid,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create unique index if not exists evento_tramos_auto_uk on public.evento_tramos (evento_id, tipo)
  where tipo in ('entrega_bodega', 'entrega_cocina', 'recogida');
create unique index if not exists evento_tramos_urgente_uk on public.evento_tramos (envio_urgente_id) where envio_urgente_id is not null;
create index if not exists evento_tramos_ventana_idx on public.evento_tramos (ventana_inicio);

alter table public.evento_tramos enable row level security;
drop policy if exists leer on public.evento_tramos;
create policy leer on public.evento_tramos for select
  using (public.has_any_role('{admin,logistica,bodega,conductor,comercial,finanzas}'::public.user_role[]));
-- Escritura solo por las funciones (SECURITY DEFINER).

insert into public.parametros (clave, valor, alcance, area, descripcion, unidad, valor_por_defecto)
select v.clave, v.valor::jsonb, 'global', 'Transporte', v.descripcion, v.unidad, v.valor::jsonb
from (values
  ('transporte_ventana_entrega_horas', '3', 'Horas de la ventana de entrega de bodega antes del montaje', 'h'),
  ('transporte_cocina_llegada_horas_antes', '1', 'La comida llega a más tardar estas horas antes del inicio del evento', 'h'),
  ('transporte_ventana_cocina_horas', '2', 'Horas de la ventana de entrega de la comida', 'h'),
  ('transporte_ventana_recogida_horas', '3', 'Horas de la ventana de recogida después del fin del evento', 'h')
) v(clave, valor, descripcion, unidad)
where not exists (select 1 from public.parametros p where p.clave = v.clave and p.alcance = 'global');

-- El cálculo de volumen (F2.4.2) pasa a un núcleo sin chequeo de sesión, para el cron;
-- fn_volumen_evento queda como envoltura que exige sesión.
do $$
declare d text;
begin
  d := pg_get_functiondef('public.fn_volumen_evento(uuid)'::regprocedure);
  d := replace(d, 'FUNCTION public.fn_volumen_evento(', 'FUNCTION public._fn_volumen_evento(');
  d := replace(d, $r$  if auth.uid() is null then raise exception 'Sesión requerida'; end if;
$r$, '');
  if position('auth.uid()' in d) > 0 then raise exception 'No se pudo separar el núcleo de volumen'; end if;
  execute d;
end $$;
revoke execute on function public._fn_volumen_evento(uuid) from public, anon, authenticated;

create or replace function public.fn_volumen_evento(p_evento_id uuid)
returns jsonb language plpgsql stable security definer set search_path = public, pg_temp as $$
begin
  if auth.uid() is null then raise exception 'Sesión requerida'; end if;
  return public._fn_volumen_evento(p_evento_id);
end; $$;

-- Recorta una ventana al horario de cargue del lugar (mismo día de la ventana).
create or replace function public.fn_recortar_ventana(p_ini timestamptz, p_fin timestamptz, p_horario jsonb)
returns table (ini timestamptz, fin timestamptz)
language plpgsql stable set search_path = public, pg_temp
as $$
declare d date; h_ini timestamptz; h_fin timestamptz;
begin
  if p_horario is null or p_horario->>'desde' is null or p_horario->>'hasta' is null then
    return query select p_ini, p_fin; return;
  end if;
  d := (p_ini at time zone 'America/Bogota')::date;
  h_ini := (d + (p_horario->>'desde')::time) at time zone 'America/Bogota';
  h_fin := (d + (p_horario->>'hasta')::time) at time zone 'America/Bogota';
  if h_fin <= h_ini then h_fin := h_fin + interval '1 day'; end if;   -- horario que cruza la medianoche
  if greatest(p_ini, h_ini) < least(p_fin, h_fin) then
    return query select greatest(p_ini, h_ini), least(p_fin, h_fin);
  else
    return query select p_ini, p_fin;   -- no se cruzan: se deja la del evento y logística decide
  end if;
end;
$$;

-- Núcleo sin chequeo de sesión (lo usan la RPC y el cron).
create or replace function public._fn_generar_tramos(p_evento_id uuid)
returns int
language plpgsql security definer set search_path = public, pg_temp
as $$
declare
  e record; lugar record; vol jsonb; cam record;
  v_bodega uuid; v_cocina uuid; v_bodega_nombre text; v_cocina_nombre text;
  v_destino text; v_m3_bod numeric; v_kg_bod numeric; v_emb_bod int; v_m3_com numeric; v_kg_com numeric; v_cavas int;
  v_montaje timestamptz; v_inicio timestamptz; v_fin timestamptz; v_estimada boolean;
  w record; v_n int := 0; u record;
  h_ent numeric := public.fn_param_num('transporte_ventana_entrega_horas', 3);
  h_coc_antes numeric := public.fn_param_num('transporte_cocina_llegada_horas_antes', 1);
  h_coc numeric := public.fn_param_num('transporte_ventana_cocina_horas', 2);
  h_rec numeric := public.fn_param_num('transporte_ventana_recogida_horas', 3);
begin
  select ev.* into e from public.eventos ev where ev.id = p_evento_id;
  if not found then raise exception 'El evento no existe.' using errcode = '22023'; end if;
  if e.estado = 'cancelado' then
    update public.evento_tramos set estado = 'cancelado' where evento_id = p_evento_id and estado = 'pendiente';
    return 0;
  end if;

  select id, nombre into v_bodega, v_bodega_nombre from public.depositos where tipo = 'bodega' order by created_at limit 1;
  select id, nombre into v_cocina, v_cocina_nombre from public.depositos where tipo = 'cocina' order by created_at limit 1;

  select cl.nombre, coalesce(cl.direccion_normalizada, cl.direccion) direccion, cl.lat, cl.lng, cl.horario_cargue into lugar
  from public.cotizacion_versiones v join public.cotizacion_lugares cl on cl.cotizacion_id = v.cotizacion_id
  where v.id = e.cotizacion_version_id
  order by cl.es_seleccionado desc, cl.orden limit 1;
  if not found then
    select null::text nombre, null::text direccion, null::float8 lat, null::float8 lng, null::jsonb horario_cargue into lugar;
  end if;
  v_destino := coalesce(nullif(concat_ws(' · ', lugar.nombre, lugar.direccion), ''), e.ubicacion, 'Lugar del evento');

  vol := public._fn_volumen_evento(p_evento_id);
  v_m3_bod := (vol->'bodega'->>'m3')::numeric;  v_kg_bod := (vol->'bodega'->>'kg')::numeric;
  v_emb_bod := (vol->'bodega'->>'embalajes')::int;
  v_m3_com := (vol->'alimentos'->>'m3')::numeric; v_kg_com := (vol->'alimentos'->>'kg')::numeric; v_cavas := (vol->'alimentos'->>'cavas')::int;

  select capacidad_m3 * factor_llenado util, capacidad_kg into cam
  from public.vehiculos where activo order by (tipo = 'propio') desc, nombre limit 1;

  -- Horas del evento (Bogotá). Sin horas: supuestos 12:00–18:00 y montaje 3 h antes.
  v_estimada := e.hora_inicio is null;
  v_inicio := (e.fecha_evento + coalesce(e.hora_inicio, time '12:00')) at time zone 'America/Bogota';
  v_fin := (e.fecha_evento + coalesce(e.hora_fin, coalesce(e.hora_inicio, time '12:00') + interval '6 hours')) at time zone 'America/Bogota';
  if v_fin <= v_inicio then v_fin := v_fin + interval '1 day'; end if;   -- termina después de medianoche
  v_montaje := coalesce((e.fecha_evento + e.hora_montaje_inicio) at time zone 'America/Bogota', v_inicio - interval '3 hours');

  -- Bodega → lugar y recogida.
  if coalesce((vol->'bodega'->>'items')::int, 0) > 0 then
    select * into w from public.fn_recortar_ventana(v_montaje - make_interval(secs => h_ent * 3600), v_montaje, lugar.horario_cargue);
    insert into public.evento_tramos (evento_id, tipo, origen_deposito_id, origen, destino, destino_lat, destino_lng,
                                      ventana_inicio, ventana_fin, ventana_estimada, volumen_m3, peso_kg, embalajes, viajes)
    values (p_evento_id, 'entrega_bodega', v_bodega, coalesce(v_bodega_nombre, 'Bodega'), v_destino, lugar.lat, lugar.lng,
            w.ini, w.fin, v_estimada, v_m3_bod, v_kg_bod, v_emb_bod,
            greatest(case when cam.util > 0 then ceil(v_m3_bod / cam.util) else 1 end, case when cam.capacidad_kg > 0 then ceil(v_kg_bod / cam.capacidad_kg) else 1 end, 1))
    on conflict (evento_id, tipo) where tipo in ('entrega_bodega', 'entrega_cocina', 'recogida') do update set
      origen = excluded.origen, destino = excluded.destino, destino_lat = excluded.destino_lat, destino_lng = excluded.destino_lng,
      volumen_m3 = excluded.volumen_m3, peso_kg = excluded.peso_kg, embalajes = excluded.embalajes, viajes = excluded.viajes,
      ventana_inicio = case when evento_tramos.ventana_manual then evento_tramos.ventana_inicio else excluded.ventana_inicio end,
      ventana_fin = case when evento_tramos.ventana_manual then evento_tramos.ventana_fin else excluded.ventana_fin end,
      ventana_estimada = case when evento_tramos.ventana_manual then false else excluded.ventana_estimada end,
      estado = case when evento_tramos.estado = 'cancelado' then 'pendiente' else evento_tramos.estado end,
      updated_at = now();
    v_n := v_n + 1;

    select * into w from public.fn_recortar_ventana(v_fin, v_fin + make_interval(secs => h_rec * 3600), lugar.horario_cargue);
    insert into public.evento_tramos (evento_id, tipo, destino_deposito_id, origen, destino, destino_lat, destino_lng,
                                      ventana_inicio, ventana_fin, ventana_estimada, volumen_m3, peso_kg, embalajes, viajes)
    values (p_evento_id, 'recogida', v_bodega, v_destino, coalesce(v_bodega_nombre, 'Bodega'), lugar.lat, lugar.lng,
            w.ini, w.fin, v_estimada, v_m3_bod, v_kg_bod, v_emb_bod,
            greatest(case when cam.util > 0 then ceil(v_m3_bod / cam.util) else 1 end, case when cam.capacidad_kg > 0 then ceil(v_kg_bod / cam.capacidad_kg) else 1 end, 1))
    on conflict (evento_id, tipo) where tipo in ('entrega_bodega', 'entrega_cocina', 'recogida') do update set
      origen = excluded.origen, destino = excluded.destino, destino_lat = excluded.destino_lat, destino_lng = excluded.destino_lng,
      volumen_m3 = excluded.volumen_m3, peso_kg = excluded.peso_kg, embalajes = excluded.embalajes, viajes = excluded.viajes,
      ventana_inicio = case when evento_tramos.ventana_manual then evento_tramos.ventana_inicio else excluded.ventana_inicio end,
      ventana_fin = case when evento_tramos.ventana_manual then evento_tramos.ventana_fin else excluded.ventana_fin end,
      ventana_estimada = case when evento_tramos.ventana_manual then false else excluded.ventana_estimada end,
      estado = case when evento_tramos.estado = 'cancelado' then 'pendiente' else evento_tramos.estado end,
      updated_at = now();
    v_n := v_n + 1;
  else
    update public.evento_tramos set estado = 'cancelado', updated_at = now()
    where evento_id = p_evento_id and tipo in ('entrega_bodega', 'recogida') and estado = 'pendiente';
  end if;

  -- Cocina → lugar.
  if v_cavas > 0 then
    select * into w from public.fn_recortar_ventana(
      v_inicio - make_interval(secs => (h_coc_antes + h_coc) * 3600), v_inicio - make_interval(secs => h_coc_antes * 3600), lugar.horario_cargue);
    insert into public.evento_tramos (evento_id, tipo, origen_deposito_id, origen, destino, destino_lat, destino_lng,
                                      ventana_inicio, ventana_fin, ventana_estimada, volumen_m3, peso_kg, embalajes, viajes)
    values (p_evento_id, 'entrega_cocina', v_cocina, coalesce(v_cocina_nombre, 'Cocina'), v_destino, lugar.lat, lugar.lng,
            w.ini, w.fin, v_estimada, v_m3_com, v_kg_com, v_cavas,
            greatest(case when cam.util > 0 then ceil(v_m3_com / cam.util) else 1 end, 1))
    on conflict (evento_id, tipo) where tipo in ('entrega_bodega', 'entrega_cocina', 'recogida') do update set
      origen = excluded.origen, destino = excluded.destino, destino_lat = excluded.destino_lat, destino_lng = excluded.destino_lng,
      volumen_m3 = excluded.volumen_m3, peso_kg = excluded.peso_kg, embalajes = excluded.embalajes, viajes = excluded.viajes,
      ventana_inicio = case when evento_tramos.ventana_manual then evento_tramos.ventana_inicio else excluded.ventana_inicio end,
      ventana_fin = case when evento_tramos.ventana_manual then evento_tramos.ventana_fin else excluded.ventana_fin end,
      ventana_estimada = case when evento_tramos.ventana_manual then false else excluded.ventana_estimada end,
      estado = case when evento_tramos.estado = 'cancelado' then 'pendiente' else evento_tramos.estado end,
      updated_at = now();
    v_n := v_n + 1;
  else
    update public.evento_tramos set estado = 'cancelado', updated_at = now()
    where evento_id = p_evento_id and tipo = 'entrega_cocina' and estado = 'pendiente';
  end if;

  -- Un tramo por envío urgente pendiente o enviado.
  for u in select * from public.bodega_envios_urgentes b
           where b.evento_id = p_evento_id and b.estado <> 'cancelado'
             and not exists (select 1 from public.evento_tramos t where t.envio_urgente_id = b.id) loop
    insert into public.evento_tramos (evento_id, tipo, origen_deposito_id, origen, destino, destino_lat, destino_lng,
                                      ventana_inicio, ventana_fin, viajes, envio_urgente_id, estado)
    values (p_evento_id, 'urgente', v_bodega, coalesce(v_bodega_nombre, 'Bodega'), v_destino, lugar.lat, lugar.lng,
            u.created_at, u.created_at + interval '2 hours', 1, u.id,
            case when u.estado = 'enviado' then 'realizado' else 'pendiente' end);
    v_n := v_n + 1;
  end loop;
  update public.evento_tramos t set estado = 'cancelado', updated_at = now()
  from public.bodega_envios_urgentes b
  where t.envio_urgente_id = b.id and b.estado = 'cancelado' and t.estado = 'pendiente';

  return v_n;
end;
$$;
revoke execute on function public._fn_generar_tramos(uuid) from public, anon, authenticated;

create or replace function public.fn_generar_tramos(p_evento_id uuid)
returns int
language plpgsql security definer set search_path = public, pg_temp
as $$
begin
  if not public.has_any_role('{admin,logistica,bodega,comercial}'::public.user_role[]) then
    raise exception 'No puedes generar los tramos.' using errcode = '42501';
  end if;
  return public._fn_generar_tramos(p_evento_id);
end;
$$;
revoke execute on function public.fn_generar_tramos(uuid) from public, anon;
grant execute on function public.fn_generar_tramos(uuid) to authenticated;

create or replace function public.fn_tramos_evento(p_evento_id uuid)
returns setof public.evento_tramos
language sql stable security definer set search_path = public, pg_temp
as $$
  select t.* from public.evento_tramos t
  where t.evento_id = p_evento_id
    and public.has_any_role('{admin,logistica,bodega,conductor,comercial,finanzas}'::public.user_role[])
  order by t.estado = 'cancelado', t.ventana_inicio nulls last, t.tipo;
$$;
revoke execute on function public.fn_tramos_evento(uuid) from public, anon;
grant execute on function public.fn_tramos_evento(uuid) to authenticated;

-- Ajuste de la ventana de un tramo para este evento (con motivo). Lo respeta la regeneración.
create or replace function public.fn_ajustar_ventana_tramo(p_tramo_id uuid, p_inicio timestamptz, p_fin timestamptz, p_motivo text)
returns void
language plpgsql security definer set search_path = public, pg_temp
as $$
begin
  if not public.has_any_role('{admin,logistica}'::public.user_role[]) then
    raise exception 'Solo administración y logística ajustan las ventanas.' using errcode = '42501';
  end if;
  if p_inicio is null or p_fin is null or p_fin <= p_inicio then
    raise exception 'La ventana debe terminar después de empezar.' using errcode = '22023';
  end if;
  if coalesce(trim(p_motivo), '') = '' then raise exception 'Escribe el motivo del ajuste.' using errcode = '22023'; end if;
  update public.evento_tramos
     set ventana_inicio = p_inicio, ventana_fin = p_fin, ventana_manual = true, ventana_estimada = false,
         motivo_ajuste = trim(p_motivo), updated_at = now()
   where id = p_tramo_id;
  if not found then raise exception 'El tramo no existe.' using errcode = '22023'; end if;
end;
$$;
revoke execute on function public.fn_ajustar_ventana_tramo(uuid, timestamptz, timestamptz, text) from public, anon;
grant execute on function public.fn_ajustar_ventana_tramo(uuid, timestamptz, timestamptz, text) to authenticated;

-- Ningún tramo olvidado: cada noche se regeneran los tramos de los eventos de los próximos 30 días.
create or replace function public._fn_generar_tramos_proximos()
returns int language plpgsql security definer set search_path = public, pg_temp as $$
declare e record; n int := 0;
begin
  for e in select id from public.eventos
           where fecha_evento between current_date and current_date + 30 and estado not in ('cancelado') loop
    perform public._fn_generar_tramos(e.id); n := n + 1;
  end loop;
  return n;
end; $$;
revoke execute on function public._fn_generar_tramos_proximos() from public, anon, authenticated;

do $$ begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    perform cron.unschedule(jobid) from cron.job where jobname = 'generar_tramos_proximos';
    perform cron.schedule('generar_tramos_proximos', '15 5 * * *', 'select public._fn_generar_tramos_proximos()');
  end if;
end $$;

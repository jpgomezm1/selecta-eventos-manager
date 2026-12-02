-- F3.1.4 · Plan aprobado: logística ajusta el plan del día (mueve trabajos de camión), recalcula y
-- aprueba. El plan aprobado queda en `rutas` y `ruta_paradas` con horas estimadas (base de la hoja de
-- ruta del conductor, F3.2) y los tramos pasan a "programado" con su camión.

create table if not exists public.rutas (
  id uuid primary key default gen_random_uuid(),
  fecha date not null,                                   -- día de jornada
  vehiculo_id uuid references public.vehiculos(id) on delete set null,
  vehiculo_nombre text not null,
  es_apoyo boolean not null default false,
  km numeric not null default 0,
  horas numeric not null default 0,
  costo numeric not null default 0,
  salida timestamptz,
  regreso timestamptz,
  avisos text[] not null default '{}',
  estado text not null default 'aprobada' check (estado in ('aprobada', 'en_curso', 'terminada', 'cancelada')),
  aprobada_por uuid references auth.users(id) on delete set null,
  aprobada_at timestamptz not null default now(),
  created_at timestamptz not null default now()
);
create index if not exists rutas_fecha_idx on public.rutas (fecha);

create table if not exists public.ruta_paradas (
  id uuid primary key default gen_random_uuid(),
  ruta_id uuid not null references public.rutas(id) on delete cascade,
  orden integer not null,
  tipo text not null check (tipo in ('cargue', 'entrega_bodega', 'entrega_cocina', 'recogida', 'urgente', 'regreso')),
  tramo_id uuid references public.evento_tramos(id) on delete set null,
  evento text,
  lugar text not null,
  lat double precision,
  lng double precision,
  llegada_estimada timestamptz,
  salida_estimada timestamptz,
  estado text not null default 'pendiente' check (estado in ('pendiente', 'en_ruta', 'llego', 'hecha', 'omitida')),
  created_at timestamptz not null default now(),
  unique (ruta_id, orden)
);

alter table public.rutas enable row level security;
alter table public.ruta_paradas enable row level security;
drop policy if exists leer on public.rutas;
drop policy if exists leer on public.ruta_paradas;
create policy leer on public.rutas for select using (public.has_any_role('{admin,logistica,bodega,conductor}'::public.user_role[]));
create policy leer on public.ruta_paradas for select using (public.has_any_role('{admin,logistica,bodega,conductor}'::public.user_role[]));
-- Escritura solo por las funciones.

-- Aprueba el plan de un día. p_rutas: [{vehiculo_id, vehiculo_nombre, es_apoyo, km, horas, costo, salida, regreso, avisos,
--   paradas: [{tipo, tramo_id, evento, lugar, lat, lng, llegada, salida}]}]. Reemplaza el plan aprobado del día si
-- ninguna ruta ha arrancado.
create or replace function public.fn_aprobar_plan_dia(p_fecha date, p_rutas jsonb)
returns integer
language plpgsql security definer set search_path = public, pg_temp
as $$
declare r jsonb; p jsonb; v_ruta uuid; v_n int := 0; v_orden int; v_antes uuid[]; v_ahora uuid[] := '{}';
begin
  if not public.has_any_role('{admin,logistica}'::public.user_role[]) then
    raise exception 'Solo administración y logística aprueban el plan.' using errcode = '42501';
  end if;
  if exists (select 1 from public.rutas where fecha = p_fecha and estado in ('en_curso', 'terminada')) then
    raise exception 'Ese día ya tiene rutas en curso o terminadas: no se puede reemplazar el plan.' using errcode = '22023';
  end if;

  -- Tramos que estaban en el plan aprobado anterior (para soltar los que ya no van).
  select coalesce(array_agg(distinct rp.tramo_id) filter (where rp.tramo_id is not null), '{}') into v_antes
  from public.rutas ru join public.ruta_paradas rp on rp.ruta_id = ru.id
  where ru.fecha = p_fecha and ru.estado = 'aprobada';
  delete from public.rutas where fecha = p_fecha and estado = 'aprobada';

  for r in select * from jsonb_array_elements(coalesce(p_rutas, '[]'::jsonb)) loop
    insert into public.rutas (fecha, vehiculo_id, vehiculo_nombre, es_apoyo, km, horas, costo, salida, regreso, avisos, aprobada_por)
    values (p_fecha, case when coalesce((r->>'es_apoyo')::boolean, false) then null else nullif(r->>'vehiculo_id', '')::uuid end,
            coalesce(r->>'vehiculo_nombre', 'Vehículo'), coalesce((r->>'es_apoyo')::boolean, false),
            coalesce((r->>'km')::numeric, 0), coalesce((r->>'horas')::numeric, 0), coalesce((r->>'costo')::numeric, 0),
            (r->>'salida')::timestamptz, (r->>'regreso')::timestamptz,
            coalesce(array(select jsonb_array_elements_text(r->'avisos')), '{}'), auth.uid())
    returning id into v_ruta;
    v_orden := 0;
    for p in select * from jsonb_array_elements(coalesce(r->'paradas', '[]'::jsonb)) loop
      v_orden := v_orden + 1;
      insert into public.ruta_paradas (ruta_id, orden, tipo, tramo_id, evento, lugar, lat, lng, llegada_estimada, salida_estimada)
      values (v_ruta, v_orden, p->>'tipo', nullif(p->>'tramo_id', '')::uuid, p->>'evento', coalesce(p->>'lugar', ''),
              (p->>'lat')::double precision, (p->>'lng')::double precision, (p->>'llegada')::timestamptz, (p->>'salida')::timestamptz);
      if nullif(p->>'tramo_id', '') is not null and p->>'tipo' <> 'cargue' then
        v_ahora := array_append(v_ahora, (p->>'tramo_id')::uuid);
        update public.evento_tramos
           set vehiculo_id = case when coalesce((r->>'es_apoyo')::boolean, false) then null else nullif(r->>'vehiculo_id', '')::uuid end,
               estado = 'programado', updated_at = now()
         where id = (p->>'tramo_id')::uuid and estado in ('pendiente', 'programado');
      end if;
    end loop;
    v_n := v_n + 1;
  end loop;

  -- Los que salieron del plan vuelven a pendiente.
  update public.evento_tramos set estado = 'pendiente', vehiculo_id = null, updated_at = now()
  where id = any(v_antes) and not (id = any(v_ahora)) and estado = 'programado';
  return v_n;
end;
$$;
revoke execute on function public.fn_aprobar_plan_dia(date, jsonb) from public, anon;
grant execute on function public.fn_aprobar_plan_dia(date, jsonb) to authenticated;

-- Rutas aprobadas de un rango (para el tablero y, después, la hoja de ruta).
create or replace function public.fn_rutas_aprobadas(p_desde date, p_hasta date)
returns jsonb language sql stable security definer set search_path = public, pg_temp as $$
  select coalesce(jsonb_agg(jsonb_build_object(
           'id', ru.id, 'fecha', ru.fecha, 'vehiculo_id', ru.vehiculo_id, 'vehiculo_nombre', ru.vehiculo_nombre, 'es_apoyo', ru.es_apoyo,
           'km', ru.km, 'horas', ru.horas, 'costo', ru.costo, 'salida', ru.salida, 'regreso', ru.regreso, 'estado', ru.estado,
           'avisos', ru.avisos, 'aprobada_at', ru.aprobada_at,
           'aprobada_por', (select nombre from public.perfiles pf where pf.user_id = ru.aprobada_por),
           'paradas', (select coalesce(jsonb_agg(jsonb_build_object('orden', rp.orden, 'tipo', rp.tipo, 'tramo_id', rp.tramo_id, 'evento', rp.evento,
                         'lugar', rp.lugar, 'llegada', rp.llegada_estimada, 'salida', rp.salida_estimada, 'estado', rp.estado) order by rp.orden), '[]'::jsonb)
                       from public.ruta_paradas rp where rp.ruta_id = ru.id)
         ) order by ru.fecha, ru.vehiculo_nombre), '[]'::jsonb)
  from public.rutas ru
  where ru.fecha between p_desde and p_hasta and ru.estado <> 'cancelada'
    and public.has_any_role('{admin,logistica,bodega,conductor}'::public.user_role[]);
$$;
revoke execute on function public.fn_rutas_aprobadas(date, date) from public, anon;
grant execute on function public.fn_rutas_aprobadas(date, date) to authenticated;

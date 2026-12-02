-- F3.2 · Hoja de ruta del conductor (celular).
--  F3.2.1 · fn_hoja_ruta: paradas del día en orden con hora estimada, contacto, restricciones del lugar,
--           carga por embalaje y remisión. El conductor ve solo las rutas de su camión.
--  F3.2.2 · fn_marcar_parada: cargado / en ruta / llegué / entregado o recogido, con foto o firma, GPS
--           y hora real; la ruta pasa a "en curso" y "terminada"; el tramo queda "realizado".
--           fn_tiempos_reales compara minutos reales contra los estimados (aprendizaje de tiempos).
--  F3.2.3 · la parada enlaza la remisión del evento. Sin conteo en sitio: el menaje se cuenta en bodega.

alter table public.vehiculos add column if not exists conductor_user_id uuid references auth.users(id) on delete set null;

alter table public.ruta_paradas
  add column if not exists en_ruta_at timestamptz,
  add column if not exists llegada_real timestamptz,
  add column if not exists salida_real timestamptz,
  add column if not exists foto_path text,
  add column if not exists firma text,
  add column if not exists recibe_nombre text,
  add column if not exists marca_lat double precision,
  add column if not exists marca_lng double precision,
  add column if not exists marcado_por uuid references auth.users(id) on delete set null,
  add column if not exists nota text;

-- Usuarios con rol conductor (para asignarlos a un camión).
create or replace function public.fn_conductores()
returns table (user_id uuid, nombre text, telefono text)
language sql stable security definer set search_path = public, pg_temp as $$
  select ur.user_id, coalesce(p.nombre, 'Conductor sin nombre'), p.telefono
  from public.user_roles ur left join public.perfiles p on p.user_id = ur.user_id
  where ur.role = 'conductor' and public.has_any_role('{admin,logistica}'::public.user_role[])
  order by 2;
$$;
revoke execute on function public.fn_conductores() from public, anon;
grant execute on function public.fn_conductores() to authenticated;

create or replace function public.fn_asignar_conductor(p_vehiculo_id uuid, p_user_id uuid)
returns void language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if not public.has_any_role('{admin,logistica}'::public.user_role[]) then
    raise exception 'Solo administración y logística asignan conductores.' using errcode = '42501';
  end if;
  if p_user_id is not null and not exists (select 1 from public.user_roles where user_id = p_user_id and role = 'conductor') then
    raise exception 'Ese usuario no tiene el rol de conductor.' using errcode = '22023';
  end if;
  update public.vehiculos set conductor_user_id = p_user_id, updated_at = now() where id = p_vehiculo_id;
end; $$;
revoke execute on function public.fn_asignar_conductor(uuid, uuid) from public, anon;
grant execute on function public.fn_asignar_conductor(uuid, uuid) to authenticated;

-- ¿Puede el usuario actual operar esta ruta?
create or replace function public.fn_puede_operar_ruta(p_ruta_id uuid)
returns boolean language sql stable security definer set search_path = public, pg_temp as $$
  select public.has_any_role('{admin,logistica}'::public.user_role[])
      or exists (select 1 from public.rutas ru join public.vehiculos v on v.id = ru.vehiculo_id
                 where ru.id = p_ruta_id and v.conductor_user_id = auth.uid());
$$;
revoke execute on function public.fn_puede_operar_ruta(uuid) from public, anon;
grant execute on function public.fn_puede_operar_ruta(uuid) to authenticated;

-- Carga del evento agrupada por embalaje (lo mismo que mide el volumen; en la recogida, lo despachado).
create or replace function public._fn_carga_evento(p_evento_id uuid, p_recogida boolean)
returns jsonb language plpgsql stable security definer set search_path = public, pg_temp as $$
declare v jsonb;
begin
  with items as (
    select ri.menaje_id, sum(ri.cantidad)::numeric cantidad
    from public.bodega_remisiones r join public.bodega_remision_items ri on ri.remision_id = r.id
    where p_recogida and r.evento_id = p_evento_id group by ri.menaje_id
  ), items_plan as (
    select ri.menaje_id, sum(ri.cantidad)::numeric cantidad
    from public.menaje_reservas r join public.menaje_reserva_items ri on ri.reserva_id = r.id
    where r.evento_id = p_evento_id and r.estado <> 'cancelado' group by ri.menaje_id
  ), items_cot as (
    select rm.menaje_id, sum(rm.cantidad)::numeric cantidad
    from public.evento_requerimiento_menaje rm where rm.evento_id = p_evento_id and rm.menaje_id is not null group by rm.menaje_id
  ), elegidos as (
    select * from items
    union all select * from items_plan where not exists (select 1 from items)
    union all select * from items_cot where not exists (select 1 from items) and not exists (select 1 from items_plan)
  )
  select coalesce(jsonb_agg(jsonb_build_object(
           'nombre', m.nombre, 'cantidad', e.cantidad, 'categoria', m.categoria,
           'embalaje', coalesce(m.embalaje_nombre, 'Suelto'),
           'embalajes', case when coalesce(m.unidades_por_embalaje, 0) > 0 then ceil(e.cantidad / m.unidades_por_embalaje) end,
           'ubicacion', m.ubicacion_bodega)
         order by coalesce(m.embalaje_nombre, 'zz'), m.nombre), '[]'::jsonb)
    into v
  from elegidos e join public.menaje_catalogo m on m.id = e.menaje_id where e.cantidad > 0;
  return v;
end; $$;
revoke execute on function public._fn_carga_evento(uuid, boolean) from public, anon, authenticated;

-- Hoja de ruta del día. Conductor: solo las rutas de su camión. Admin / logística: todas.
create or replace function public.fn_hoja_ruta(p_fecha date)
returns jsonb language plpgsql stable security definer set search_path = public, pg_temp as $$
declare v jsonb; v_todo boolean := public.has_any_role('{admin,logistica}'::public.user_role[]);
begin
  if not (v_todo or public.has_any_role('{conductor}'::public.user_role[])) then
    raise exception 'Sin acceso a la hoja de ruta.' using errcode = '42501';
  end if;
  select coalesce(jsonb_agg(jsonb_build_object(
    'id', ru.id, 'fecha', ru.fecha, 'vehiculo', ru.vehiculo_nombre, 'placa', vh.placa, 'es_apoyo', ru.es_apoyo,
    'estado', ru.estado, 'salida', ru.salida, 'regreso', ru.regreso, 'km', ru.km, 'avisos', ru.avisos,
    'paradas', (
      select coalesce(jsonb_agg(jsonb_build_object(
        'id', rp.id, 'orden', rp.orden, 'tipo', rp.tipo, 'estado', rp.estado, 'evento', rp.evento, 'evento_id', t.evento_id,
        'lugar', rp.lugar, 'lat', rp.lat, 'lng', rp.lng,
        'llegada_estimada', rp.llegada_estimada, 'salida_estimada', rp.salida_estimada,
        'en_ruta_at', rp.en_ruta_at, 'llegada_real', rp.llegada_real, 'salida_real', rp.salida_real,
        'tiene_foto', rp.foto_path is not null, 'tiene_firma', rp.firma is not null, 'recibe_nombre', rp.recibe_nombre, 'nota', rp.nota,
        'viajes', t.viajes, 'embalajes', t.embalajes, 'volumen_m3', t.volumen_m3,
        'contacto', case when t.evento_id is not null then jsonb_build_object(
            'cliente', co.cliente_nombre, 'telefono', coalesce(co.contacto_telefono, cli.telefono),
            'encargado', pe.nombre, 'encargado_telefono', pe.telefono) end,
        'restricciones', case when cl.id is not null then jsonb_build_object(
            'horario_cargue', cl.horario_cargue, 'acceso_camion', cl.acceso_camion,
            'tiene_cocina', cl.tiene_cocina, 'notas', cl.notas_logistica, 'direccion', coalesce(cl.direccion_normalizada, cl.direccion)) end,
        'carga', case
            when rp.tipo in ('entrega_bodega', 'recogida') and t.evento_id is not null then public._fn_carga_evento(t.evento_id, rp.tipo = 'recogida')
            else null end,
        'alimentos', case when rp.tipo = 'entrega_cocina' and t.evento_id is not null
            then public._fn_volumen_evento(t.evento_id)->'alimentos' end,
        'remision', (select jsonb_build_object('id', r.id, 'numero', r.numero, 'fecha', r.created_at, 'recibe', r.recibe_nombre)
                     from public.bodega_remisiones r where r.evento_id = t.evento_id order by r.created_at desc limit 1)
      ) order by rp.orden), '[]'::jsonb)
      from public.ruta_paradas rp
      left join public.evento_tramos t on t.id = rp.tramo_id
      left join public.eventos e on e.id = t.evento_id
      left join public.cotizacion_versiones cv on cv.id = e.cotizacion_version_id
      left join public.cotizaciones co on co.id = cv.cotizacion_id
      left join public.clientes cli on cli.id = co.cliente_id
      left join public.perfiles pe on pe.user_id = e.encargado_id
      left join lateral (
        select l.* from public.cotizacion_lugares l where l.cotizacion_id = co.id
        order by l.es_seleccionado desc, l.orden limit 1) cl on true
      where rp.ruta_id = ru.id)
  ) order by ru.salida nulls last, ru.vehiculo_nombre), '[]'::jsonb)
  into v
  from public.rutas ru left join public.vehiculos vh on vh.id = ru.vehiculo_id
  where ru.fecha = p_fecha and ru.estado <> 'cancelada'
    and (v_todo or vh.conductor_user_id = auth.uid());
  return v;
end; $$;
revoke execute on function public.fn_hoja_ruta(date) from public, anon;
grant execute on function public.fn_hoja_ruta(date) to authenticated;

-- Marca una parada. p_estado: en_ruta | llego | hecha | omitida.
create or replace function public.fn_marcar_parada(
  p_parada_id uuid, p_estado text, p_lat double precision default null, p_lng double precision default null,
  p_foto_path text default null, p_firma text default null, p_recibe text default null, p_nota text default null
)
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare pa record; ru record; v_ahora timestamptz := now(); v_pendientes int;
begin
  select * into pa from public.ruta_paradas where id = p_parada_id for update;
  if not found then raise exception 'La parada no existe.' using errcode = '22023'; end if;
  select * into ru from public.rutas where id = pa.ruta_id for update;
  if not public.fn_puede_operar_ruta(ru.id) then
    raise exception 'Esta ruta no es de tu camión.' using errcode = '42501';
  end if;
  if ru.estado in ('terminada', 'cancelada') then raise exception 'La ruta ya está %.', ru.estado using errcode = '22023'; end if;
  if p_estado not in ('en_ruta', 'llego', 'hecha', 'omitida') then raise exception 'Estado no válido.' using errcode = '22023'; end if;
  if pa.estado in ('hecha', 'omitida') then raise exception 'Esta parada ya está cerrada.' using errcode = '22023'; end if;
  if p_estado = 'omitida' then
    if not public.has_any_role('{admin,logistica}'::public.user_role[]) then
      raise exception 'Solo logística puede saltar una parada.' using errcode = '42501';
    end if;
    if nullif(trim(p_nota), '') is null then raise exception 'Escribe por qué se salta la parada.' using errcode = '22023'; end if;
  end if;
  if p_estado = 'hecha' and pa.tipo in ('entrega_bodega', 'entrega_cocina', 'recogida', 'urgente')
     and coalesce(p_foto_path, pa.foto_path) is null and coalesce(p_firma, pa.firma) is null then
    raise exception 'Para cerrar la entrega o la recogida toma una foto o pide la firma de quien recibe.' using errcode = '22023';
  end if;

  update public.ruta_paradas set
    estado = p_estado,
    en_ruta_at = case when p_estado in ('en_ruta', 'llego', 'hecha') then coalesce(en_ruta_at, v_ahora) else en_ruta_at end,
    llegada_real = case when p_estado in ('llego', 'hecha') then coalesce(llegada_real, v_ahora) else llegada_real end,
    salida_real = case when p_estado = 'hecha' then v_ahora else salida_real end,
    foto_path = coalesce(p_foto_path, foto_path), firma = coalesce(p_firma, firma),
    recibe_nombre = coalesce(nullif(trim(p_recibe), ''), recibe_nombre),
    marca_lat = coalesce(p_lat, marca_lat), marca_lng = coalesce(p_lng, marca_lng),
    nota = coalesce(nullif(trim(p_nota), ''), nota), marcado_por = auth.uid()
  where id = p_parada_id;

  if ru.estado = 'aprobada' then update public.rutas set estado = 'en_curso' where id = ru.id; end if;

  -- El tramo queda realizado cuando todas sus paradas de entrega o recogida están cerradas.
  if pa.tramo_id is not null and pa.tipo <> 'cargue' and p_estado in ('hecha', 'omitida') then
    select count(*) into v_pendientes from public.ruta_paradas
    where tramo_id = pa.tramo_id and tipo <> 'cargue' and estado not in ('hecha', 'omitida');
    if v_pendientes = 0 then
      update public.evento_tramos set estado = 'realizado', updated_at = now()
      where id = pa.tramo_id and estado in ('pendiente', 'programado');
    end if;
  end if;

  select count(*) into v_pendientes from public.ruta_paradas where ruta_id = ru.id and estado not in ('hecha', 'omitida');
  if v_pendientes = 0 then update public.rutas set estado = 'terminada' where id = ru.id; end if;

  return jsonb_build_object('estado', p_estado, 'ruta_terminada', v_pendientes = 0);
end; $$;
revoke execute on function public.fn_marcar_parada(uuid, text, double precision, double precision, text, text, text, text) from public, anon;
grant execute on function public.fn_marcar_parada(uuid, text, double precision, double precision, text, text, text, text) to authenticated;

-- Tiempos reales contra estimados por tipo de parada (minutos detenido en el sitio).
create or replace function public.fn_tiempos_reales(p_desde date, p_hasta date)
returns table (tipo text, paradas bigint, estimado_min numeric, real_min numeric)
language sql stable security definer set search_path = public, pg_temp as $$
  select rp.tipo, count(*),
         round(avg(extract(epoch from (rp.salida_estimada - rp.llegada_estimada)) / 60)),
         round(avg(extract(epoch from (rp.salida_real - rp.llegada_real)) / 60))
  from public.ruta_paradas rp join public.rutas ru on ru.id = rp.ruta_id
  where ru.fecha between p_desde and p_hasta and rp.estado = 'hecha'
    and rp.llegada_real is not null and rp.salida_real is not null and rp.tipo <> 'regreso'
    and public.has_any_role('{admin,logistica}'::public.user_role[])
  group by rp.tipo order by rp.tipo;
$$;
revoke execute on function public.fn_tiempos_reales(date, date) from public, anon;
grant execute on function public.fn_tiempos_reales(date, date) to authenticated;

-- El reparto del costo (F3.1.6) sigue valiendo cuando la ruta ya arrancó.
do $$
declare d text;
begin
  d := pg_get_functiondef('public._fn_prorratear_dia(date)'::regprocedure);
  d := replace(d, $r$where ru.fecha = p_fecha and ru.estado = 'aprobada'$r$, $r$where ru.fecha = p_fecha and ru.estado <> 'cancelada'$r$);
  if position($r$ru.estado <> 'cancelada'$r$ in d) = 0 then raise exception 'No se pudo ajustar _fn_prorratear_dia'; end if;
  execute d;
end $$;

-- Fotos de las paradas.
insert into storage.buckets (id, name, public) values ('rutas', 'rutas', false) on conflict (id) do nothing;
drop policy if exists "rutas subir" on storage.objects;
drop policy if exists "rutas leer" on storage.objects;
create policy "rutas subir" on storage.objects for insert to authenticated
  with check (bucket_id = 'rutas' and name like 'paradas/%' and public.has_any_role('{admin,logistica,conductor}'::public.user_role[]));
create policy "rutas leer" on storage.objects for select to authenticated
  using (bucket_id = 'rutas' and public.has_any_role('{admin,logistica,bodega,conductor}'::public.user_role[]));

-- Qué usuario conductor maneja cada camión (para el panel de vehículos).
create or replace function public.fn_vehiculos_conductor()
returns table (vehiculo_id uuid, user_id uuid)
language sql stable security definer set search_path = public, pg_temp as $$
  select id, conductor_user_id from public.vehiculos
  where public.has_any_role('{admin,logistica}'::public.user_role[]);
$$;
revoke execute on function public.fn_vehiculos_conductor() from public, anon;
grant execute on function public.fn_vehiculos_conductor() to authenticated;

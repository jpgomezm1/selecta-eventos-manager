-- Personal cotizado por horas + total calculado en el servidor.
-- Backlog: F0.2.1, F0.1.6, F0.2.17, F0.2.18 (diagnostico/04_BACKLOG_TECNICO.md).
--
-- 1) F0.2.1 · El personal "por hora" se cotizaba como tarifa × cantidad (una
--    sola hora por persona). Ahora cada ítem lleva `horas`, y el subtotal es
--    tarifa × cantidad × coalesce(horas, 1). `horas` es null para cargos de
--    tarifa fija (jornada, por evento), que siguen multiplicando por 1.
--
-- 2) F0.1.6 · El total de cada versión lo mandaba el navegador y la base lo
--    aceptaba tal cual. Ahora se recalcula aquí desde los ítems guardados más
--    el precio del lugar seleccionado; el valor del payload se ignora.
--    `total_override` solo lo puede fijar un admin.
--
-- 3) F0.2.18 · La cabecera nacía con total_cotizado = total calculado aunque
--    hubiera override. Ahora toma coalesce(override, total) de la primera opción.
--
-- 4) F0.2.17 · ensure_event_from_version creaba el evento con la fecha de hoy
--    si la cotización no tenía fecha. Ahora exige fecha.

alter table public.cotizacion_personal_items
  add column if not exists horas numeric check (horas is null or horas > 0);

alter table public.evento_requerimiento_personal
  add column if not exists horas numeric check (horas is null or horas > 0);

-- Total de una versión: suma de subtotales + precio del lugar seleccionado
-- (o el primero por orden, igual que hacía el cliente).
create or replace function public.fn_total_version(p_version_id uuid)
returns numeric
language sql
stable
set search_path = public, pg_temp
as $$
  select
    coalesce((select sum(subtotal) from public.cotizacion_platos where cotizacion_version_id = p_version_id), 0)
  + coalesce((select sum(subtotal) from public.cotizacion_personal_items where cotizacion_version_id = p_version_id), 0)
  + coalesce((select sum(subtotal) from public.cotizacion_transporte_items where cotizacion_version_id = p_version_id), 0)
  + coalesce((select sum(subtotal) from public.cotizacion_menaje_items where cotizacion_version_id = p_version_id), 0)
  + coalesce((
      select l.precio_referencia
      from public.cotizacion_lugares l
      join public.cotizacion_versiones v on v.cotizacion_id = l.cotizacion_id
      where v.id = p_version_id
      order by l.es_seleccionado desc, l.orden asc
      limit 1
    ), 0);
$$;

revoke execute on function public.fn_total_version(uuid) from public, anon;
grant execute on function public.fn_total_version(uuid) to authenticated;

-- ── create_cotizacion_with_versions ──────────────────────────────────────────
create or replace function public.create_cotizacion_with_versions(p_payload jsonb)
returns uuid
language plpgsql
set search_path = public, pg_temp
as $function$
declare
  v_cotizacion_id uuid;
  v_cab jsonb;
  v_ver jsonb;
  v_ver_id uuid;
  v_items jsonb;
  v_override numeric;
begin
  v_cab := p_payload->'cotizacion';
  if v_cab is null then
    raise exception 'Payload debe incluir "cotizacion".';
  end if;

  insert into public.cotizaciones (
    nombre_cotizacion, cliente_nombre, numero_invitados, fecha_evento_estimada,
    ubicacion_evento, comercial_encargado, total_cotizado, estado,
    contacto_telefono, contacto_correo,
    hora_inicio, hora_fin, hora_montaje_inicio, hora_montaje_fin,
    cliente_id, contacto_id
  )
  values (
    v_cab->>'nombre_cotizacion',
    v_cab->>'cliente_nombre',
    (v_cab->>'numero_invitados')::int,
    nullif(v_cab->>'fecha_evento_estimada', '')::date,
    nullif(v_cab->>'ubicacion_evento', ''),
    coalesce(nullif(v_cab->>'comercial_encargado', ''), 'Sin asignar'),
    0, -- se recalcula al final
    coalesce(v_cab->>'estado', 'Pendiente por Aprobación'),
    nullif(v_cab->>'contacto_telefono', ''),
    nullif(v_cab->>'contacto_correo', ''),
    nullif(v_cab->>'hora_inicio', '')::time,
    nullif(v_cab->>'hora_fin', '')::time,
    nullif(v_cab->>'hora_montaje_inicio', '')::time,
    nullif(v_cab->>'hora_montaje_fin', '')::time,
    nullif(v_cab->>'cliente_id', '')::uuid,
    nullif(v_cab->>'contacto_id', '')::uuid
  )
  returning id into v_cotizacion_id;

  insert into public.cotizacion_lugares (
    cotizacion_id, nombre, direccion, ciudad, capacidad_estimada,
    precio_referencia, notas, es_seleccionado, orden
  )
  select
    v_cotizacion_id,
    l.value->>'nombre',
    nullif(l.value->>'direccion', ''),
    nullif(l.value->>'ciudad', ''),
    nullif(l.value->>'capacidad_estimada', '')::int,
    coalesce((l.value->>'precio_referencia')::numeric, 0),
    nullif(l.value->>'notas', ''),
    coalesce((l.value->>'es_seleccionado')::boolean, false),
    l.ordinality::int
  from jsonb_array_elements(coalesce(p_payload->'lugares', '[]'::jsonb))
    with ordinality as l(value, ordinality);

  for v_ver in select * from jsonb_array_elements(coalesce(p_payload->'versiones', '[]'::jsonb))
  loop
    v_override := nullif(v_ver->>'total_override', '')::numeric;
    if v_override is not null and not public.has_role('admin') then
      raise exception 'Solo un administrador puede fijar el total manualmente.'
        using errcode = '42501';
    end if;

    insert into public.cotizacion_versiones (
      cotizacion_id, nombre_opcion, version_index, total, total_override, estado, is_definitiva
    )
    values (
      v_cotizacion_id,
      v_ver->>'nombre_opcion',
      (v_ver->>'version_index')::int,
      0, -- se recalcula abajo
      v_override,
      coalesce(v_ver->>'estado', 'Pendiente por Aprobación'),
      coalesce((v_ver->>'is_definitiva')::boolean, false)
    )
    returning id into v_ver_id;

    v_items := v_ver->'items';

    insert into public.cotizacion_platos (
      cotizacion_id, cotizacion_version_id, plato_id, cantidad, precio_unitario, subtotal
    )
    select
      v_cotizacion_id, v_ver_id,
      (x->>'plato_id')::uuid,
      (x->>'cantidad')::int,
      (x->>'precio_unitario')::numeric,
      (x->>'precio_unitario')::numeric * (x->>'cantidad')::int
    from jsonb_array_elements(coalesce(v_items->'platos', '[]'::jsonb)) as x;

    insert into public.cotizacion_personal_items (
      cotizacion_id, cotizacion_version_id, personal_costo_id, cantidad,
      tarifa_estimada_por_persona, horas, subtotal
    )
    select
      v_cotizacion_id, v_ver_id,
      (x->>'personal_costo_id')::uuid,
      (x->>'cantidad')::int,
      (x->>'tarifa_estimada_por_persona')::numeric,
      nullif(x->>'horas', '')::numeric,
      (x->>'tarifa_estimada_por_persona')::numeric * (x->>'cantidad')::int
        * coalesce(nullif(x->>'horas', '')::numeric, 1)
    from jsonb_array_elements(coalesce(v_items->'personal', '[]'::jsonb)) as x;

    insert into public.cotizacion_transporte_items (
      cotizacion_id, cotizacion_version_id, transporte_id, cantidad,
      tarifa_unitaria, subtotal
    )
    select
      v_cotizacion_id, v_ver_id,
      (x->>'transporte_id')::uuid,
      (x->>'cantidad')::int,
      (x->>'tarifa_unitaria')::numeric,
      (x->>'tarifa_unitaria')::numeric * (x->>'cantidad')::int
    from jsonb_array_elements(coalesce(v_items->'transportes', '[]'::jsonb)) as x;

    insert into public.cotizacion_menaje_items (
      cotizacion_id, cotizacion_version_id, menaje_id, cantidad,
      precio_alquiler, subtotal
    )
    select
      v_cotizacion_id, v_ver_id,
      (x->>'menaje_id')::uuid,
      (x->>'cantidad')::int,
      (x->>'precio_alquiler')::numeric,
      (x->>'precio_alquiler')::numeric * (x->>'cantidad')::int
    from jsonb_array_elements(coalesce(v_items->'menaje', '[]'::jsonb)) as x;

    update public.cotizacion_versiones
    set total = public.fn_total_version(v_ver_id)
    where id = v_ver_id;
  end loop;

  -- Cabecera: total efectivo de la primera opción (o de la definitiva si la hay).
  update public.cotizaciones c
  set total_cotizado = coalesce((
    select coalesce(v.total_override, v.total)
    from public.cotizacion_versiones v
    where v.cotizacion_id = v_cotizacion_id
    order by v.is_definitiva desc, v.version_index asc
    limit 1
  ), 0)
  where c.id = v_cotizacion_id;

  return v_cotizacion_id;
end;
$function$;

-- ── fn_update_version_cotizacion_atomic ──────────────────────────────────────
create or replace function public.fn_update_version_cotizacion_atomic(p_payload jsonb)
returns void
language plpgsql
set search_path = public, pg_temp
as $function$
declare
  v_cotizacion_id uuid;
  v_version_id uuid;
  v_items jsonb;
  v_override numeric;
  v_override_actual numeric;
begin
  v_cotizacion_id := nullif(p_payload->>'cotizacion_id', '')::uuid;
  v_version_id := nullif(p_payload->>'version_id', '')::uuid;
  if v_cotizacion_id is null or v_version_id is null then
    raise exception 'Payload requiere "cotizacion_id" y "version_id"'
      using errcode = '22023';
  end if;

  v_items := p_payload->'items';
  if v_items is null or jsonb_typeof(v_items) != 'object' then
    raise exception 'Payload requiere "items" como objeto con platos/personal/transportes/menaje'
      using errcode = '22023';
  end if;

  select total_override into v_override_actual
  from public.cotizacion_versiones
  where id = v_version_id and cotizacion_id = v_cotizacion_id
  for update;

  if not found then
    raise exception 'Versión % no existe en cotización %', v_version_id, v_cotizacion_id
      using errcode = '22023';
  end if;

  if p_payload ? 'total_override' then
    v_override := nullif(p_payload->>'total_override', '')::numeric;
    if v_override is distinct from v_override_actual and not public.has_role('admin') then
      raise exception 'Solo un administrador puede fijar el total manualmente.'
        using errcode = '42501';
    end if;
  else
    v_override := v_override_actual;
  end if;

  update public.cotizacion_versiones
  set nombre_opcion = case when p_payload ? 'nombre_opcion' then p_payload->>'nombre_opcion' else nombre_opcion end,
      total_override = v_override
  where id = v_version_id;

  delete from public.cotizacion_platos where cotizacion_version_id = v_version_id;
  delete from public.cotizacion_personal_items where cotizacion_version_id = v_version_id;
  delete from public.cotizacion_transporte_items where cotizacion_version_id = v_version_id;
  delete from public.cotizacion_menaje_items where cotizacion_version_id = v_version_id;

  insert into public.cotizacion_platos (
    cotizacion_id, cotizacion_version_id, plato_id, cantidad, precio_unitario, subtotal
  )
  select
    v_cotizacion_id, v_version_id,
    (x->>'plato_id')::uuid,
    (x->>'cantidad')::int,
    (x->>'precio_unitario')::numeric,
    (x->>'precio_unitario')::numeric * (x->>'cantidad')::int
  from jsonb_array_elements(coalesce(v_items->'platos', '[]'::jsonb)) as x;

  insert into public.cotizacion_personal_items (
    cotizacion_id, cotizacion_version_id, personal_costo_id, cantidad,
    tarifa_estimada_por_persona, horas, subtotal
  )
  select
    v_cotizacion_id, v_version_id,
    (x->>'personal_costo_id')::uuid,
    (x->>'cantidad')::int,
    (x->>'tarifa_estimada_por_persona')::numeric,
    nullif(x->>'horas', '')::numeric,
    (x->>'tarifa_estimada_por_persona')::numeric * (x->>'cantidad')::int
      * coalesce(nullif(x->>'horas', '')::numeric, 1)
  from jsonb_array_elements(coalesce(v_items->'personal', '[]'::jsonb)) as x;

  insert into public.cotizacion_transporte_items (
    cotizacion_id, cotizacion_version_id, transporte_id, cantidad,
    tarifa_unitaria, subtotal
  )
  select
    v_cotizacion_id, v_version_id,
    (x->>'transporte_id')::uuid,
    (x->>'cantidad')::int,
    (x->>'tarifa_unitaria')::numeric,
    (x->>'tarifa_unitaria')::numeric * (x->>'cantidad')::int
  from jsonb_array_elements(coalesce(v_items->'transportes', '[]'::jsonb)) as x;

  insert into public.cotizacion_menaje_items (
    cotizacion_id, cotizacion_version_id, menaje_id, cantidad,
    precio_alquiler, subtotal
  )
  select
    v_cotizacion_id, v_version_id,
    (x->>'menaje_id')::uuid,
    (x->>'cantidad')::int,
    (x->>'precio_alquiler')::numeric,
    (x->>'precio_alquiler')::numeric * (x->>'cantidad')::int
  from jsonb_array_elements(coalesce(v_items->'menaje', '[]'::jsonb)) as x;

  update public.cotizacion_versiones
  set total = public.fn_total_version(v_version_id)
  where id = v_version_id;

  -- Si esta versión es la definitiva, la cabecera sigue el total efectivo.
  update public.cotizaciones c
  set total_cotizado = coalesce(v.total_override, v.total)
  from public.cotizacion_versiones v
  where v.id = v_version_id
    and v.cotizacion_id = v_cotizacion_id
    and v.is_definitiva = true
    and c.id = v_cotizacion_id;
end;
$function$;

-- ── ensure_event_from_version ────────────────────────────────────────────────
create or replace function public.ensure_event_from_version(
  p_cotizacion_id uuid,
  p_cotizacion_version_id uuid,
  p_nombre_evento text,
  p_fecha_evento date,
  p_ubicacion text,
  p_descripcion text default null
)
returns uuid
language plpgsql
set search_path = public, pg_temp
as $function$
declare
  v_evento_id uuid;
  v_is_definitiva boolean;
begin
  select e.id into v_evento_id
  from public.eventos e
  join public.cotizacion_versiones cv on cv.id = e.cotizacion_version_id
  where cv.cotizacion_id = p_cotizacion_id
  order by e.created_at asc
  limit 1;

  if v_evento_id is not null then
    return v_evento_id;
  end if;

  select is_definitiva into v_is_definitiva
  from public.cotizacion_versiones
  where id = p_cotizacion_version_id;

  if v_is_definitiva is distinct from true then
    raise exception
      'No se puede crear evento desde una versión que no es definitiva (version_id=%)',
      p_cotizacion_version_id;
  end if;

  if p_fecha_evento is null then
    raise exception 'La cotización no tiene fecha del evento. Agrégala antes de aprobar.'
      using errcode = '22023';
  end if;

  insert into public.eventos (nombre_evento, ubicacion, fecha_evento, descripcion, cotizacion_version_id)
  values (p_nombre_evento, coalesce(p_ubicacion, ''), p_fecha_evento, p_descripcion, p_cotizacion_version_id)
  returning id into v_evento_id;

  insert into public.evento_requerimiento_platos (
    evento_id, plato_id, nombre, precio_unitario, cantidad, subtotal
  )
  select v_evento_id, cp.plato_id, coalesce(pc.nombre, ''),
         coalesce(cp.precio_unitario, 0)::numeric, cp.cantidad, coalesce(cp.subtotal, 0)::numeric
  from public.cotizacion_platos cp
  left join public.platos_catalogo pc on pc.id = cp.plato_id
  where cp.cotizacion_version_id = p_cotizacion_version_id;

  insert into public.evento_requerimiento_transporte (
    evento_id, transporte_id, lugar, tarifa_unitaria, cantidad, subtotal
  )
  select v_evento_id, ct.transporte_id, coalesce(tt.lugar, ''),
         coalesce(ct.tarifa_unitaria, 0)::numeric, ct.cantidad, coalesce(ct.subtotal, 0)::numeric
  from public.cotizacion_transporte_items ct
  left join public.transporte_tarifas tt on tt.id = ct.transporte_id
  where ct.cotizacion_version_id = p_cotizacion_version_id;

  insert into public.evento_requerimiento_personal (
    evento_id, personal_costo_id, rol, tarifa_estimada_por_persona, cantidad, horas, subtotal
  )
  select v_evento_id, cpi.personal_costo_id, coalesce(pcc.rol, ''),
         coalesce(cpi.tarifa_estimada_por_persona, 0), cpi.cantidad, cpi.horas, coalesce(cpi.subtotal, 0)
  from public.cotizacion_personal_items cpi
  left join public.personal_costos_catalogo pcc on pcc.id = cpi.personal_costo_id
  where cpi.cotizacion_version_id = p_cotizacion_version_id;

  insert into public.evento_requerimiento_menaje (
    evento_id, menaje_id, nombre, precio_alquiler, cantidad, subtotal
  )
  select v_evento_id, cmi.menaje_id, coalesce(mc.nombre, ''),
         coalesce(cmi.precio_alquiler, 0), cmi.cantidad, coalesce(cmi.precio_alquiler, 0) * cmi.cantidad
  from public.cotizacion_menaje_items cmi
  left join public.menaje_catalogo mc on mc.id = cmi.menaje_id
  where cmi.cotizacion_version_id = p_cotizacion_version_id;

  return v_evento_id;
end;
$function$;

-- Convención del repo: ninguna función de negocio ejecutable por anon.
revoke execute on function public.create_cotizacion_with_versions(jsonb) from public, anon;
revoke execute on function public.fn_update_version_cotizacion_atomic(jsonb) from public, anon;
revoke execute on function public.ensure_event_from_version(uuid, uuid, text, date, text, text) from public, anon;
grant execute on function public.create_cotizacion_with_versions(jsonb) to authenticated;
grant execute on function public.fn_update_version_cotizacion_atomic(jsonb) to authenticated;
grant execute on function public.ensure_event_from_version(uuid, uuid, text, date, text, text) to authenticated;

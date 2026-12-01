-- F2.4.7 · Transporte calculado en el cotizador. El paso Transporte calcula los tramos (como el
-- evento: F2.4.2–F2.4.6) con el menaje, las porciones, el lugar y las horas de la cotización, y los
-- agrega como ítems de transporte. Cada ítem calculado guarda su cálculo; si el comercial cambia la
-- tarifa, deja el motivo. La tabla plana (transporte_tarifas) queda como respaldo.
--   · cotizacion_transporte_items / evento_requerimiento_transporte: transporte_id pasa a opcional y
--     se agregan descripcion, tipo_tramo, calculo, tarifa_calculada, motivo_ajuste.
--   · Núcleos compartidos: fn_volumen_items (F2.4.2), fn_costeo_transporte (F2.4.6) y
--     fn_plan_transporte (tramos y ventanas sin evento).

alter table public.cotizacion_transporte_items alter column transporte_id drop not null;
alter table public.cotizacion_transporte_items
  add column if not exists descripcion text,
  add column if not exists tipo_tramo text,
  add column if not exists calculo jsonb,
  add column if not exists tarifa_calculada numeric,
  add column if not exists motivo_ajuste text;
alter table public.cotizacion_transporte_items drop constraint if exists cotizacion_transporte_items_origen_chk;
alter table public.cotizacion_transporte_items add constraint cotizacion_transporte_items_origen_chk
  check (transporte_id is not null or descripcion is not null);

alter table public.evento_requerimiento_transporte alter column transporte_id drop not null;
alter table public.evento_requerimiento_transporte
  add column if not exists tipo_tramo text,
  add column if not exists calculo jsonb,
  add column if not exists motivo_ajuste text;

-- Las funciones que guardan y copian los ítems llevan las columnas nuevas.
do $$
declare d text; f text;
begin
  foreach f in array array['public.create_cotizacion_with_versions(jsonb)', 'public.fn_update_version_cotizacion_atomic(jsonb)'] loop
    d := pg_get_functiondef(f::regprocedure);
    d := regexp_replace(d,
      'insert into public\.cotizacion_transporte_items \(\s*cotizacion_id, (cotizacion_version_id), transporte_id, cantidad,\s*tarifa_unitaria, subtotal\s*\)',
      'insert into public.cotizacion_transporte_items (cotizacion_id, \1, transporte_id, cantidad, tarifa_unitaria, subtotal, descripcion, tipo_tramo, calculo, tarifa_calculada, motivo_ajuste)');
    d := regexp_replace(d,
      '\(x->>''transporte_id''\)::uuid,(\s*\(x->>''cantidad''\)::int,\s*\(x->>''tarifa_unitaria''\)::numeric,\s*\(x->>''tarifa_unitaria''\)::numeric \* \(x->>''cantidad''\)::int)(\s*from jsonb_array_elements\(coalesce\(v_items->''transportes'')',
      E'nullif(x->>''transporte_id'', '''')::uuid,\\1,\n      nullif(x->>''descripcion'', ''''), nullif(x->>''tipo_tramo'', ''''), x->''calculo'', nullif(x->>''tarifa_calculada'', '''')::numeric, nullif(x->>''motivo_ajuste'', '''')\\2');
    if position('tarifa_calculada' in d) = 0 or position('nullif(x->>''transporte_id''' in d) = 0 then
      raise exception 'No se pudo ajustar %', f;
    end if;
    execute d;
  end loop;

  d := pg_get_functiondef('public.ensure_event_from_version(uuid, uuid, text, date, text, text)'::regprocedure);
  d := replace(d, 'evento_id, transporte_id, lugar, tarifa_unitaria, cantidad, subtotal',
                  'evento_id, transporte_id, lugar, tarifa_unitaria, cantidad, subtotal, tipo_tramo, calculo, motivo_ajuste');
  d := replace(d, 'v_evento_id, ct.transporte_id, coalesce(tt.lugar, '''')', 'v_evento_id, ct.transporte_id, coalesce(ct.descripcion, tt.lugar, '''')');
  d := regexp_replace(d, '(ct\.cantidad,\s*coalesce\(ct\.subtotal, 0\)::numeric)', '\1, ct.tipo_tramo, ct.calculo, ct.motivo_ajuste');
  if position('ct.motivo_ajuste' in d) = 0 or position('coalesce(ct.descripcion, tt.lugar' in d) = 0 then
    raise exception 'No se pudo ajustar ensure_event_from_version';
  end if;
  execute d;

  d := pg_get_functiondef('public.fn_cotizacion_publica(text)'::regprocedure);
  d := replace(d, '''lugar'', coalesce(tt.lugar, ''Lugar sin especificar'')', '''lugar'', coalesce(t.descripcion, tt.lugar, ''Lugar sin especificar'')');
  if position('coalesce(t.descripcion, tt.lugar' in d) = 0 then raise exception 'No se pudo ajustar fn_cotizacion_publica'; end if;
  execute d;
end $$;

-- F2.4.2 · núcleo del volumen: ítems de bodega [{menaje_id, cantidad}] + porciones de comida.
create or replace function public.fn_volumen_items(p_menaje jsonb, p_porciones numeric)
returns jsonb language plpgsql stable security definer set search_path = public, pg_temp as $$
declare
  v_bodega jsonb; v_cavas int;
  v_por_cava numeric := greatest(public.fn_param_num('transporte_porciones_por_cava', 60), 1);
  v_cava_m3 numeric := public.fn_param_num('transporte_volumen_cava_m3', 0.15);
  v_cava_kg numeric := public.fn_param_num('transporte_peso_cava_kg', 30);
begin
  with items as (
    select (it->>'menaje_id')::uuid menaje_id, sum((it->>'cantidad')::numeric) cantidad
    from jsonb_array_elements(coalesce(p_menaje, '[]'::jsonb)) it
    where it->>'menaje_id' is not null
    group by 1
  ), det as (
    select m.nombre, coalesce(m.categoria, 'menaje') categoria, i.cantidad,
           m.volumen_embalaje_m3::numeric volumen_embalaje_m3, m.peso_embalaje_kg::numeric peso_embalaje_kg,
           (m.volumen_embalaje_m3 is not null and m.volumen_embalaje_m3 > 0) con_ficha,
           case when coalesce(m.unidades_por_embalaje, 0) > 0 then ceil(i.cantidad::numeric / m.unidades_por_embalaje)
                else i.cantidad::numeric end embalajes
    from items i join public.menaje_catalogo m on m.id = i.menaje_id
    where i.cantidad > 0
  )
  select jsonb_build_object(
           'm3', coalesce(round(sum(embalajes * volumen_embalaje_m3) filter (where con_ficha), 2), 0),
           'kg', coalesce(round(sum(embalajes * coalesce(peso_embalaje_kg, 0)) filter (where con_ficha), 1), 0),
           'embalajes', coalesce(sum(embalajes) filter (where con_ficha), 0),
           'por_categoria', coalesce((select jsonb_object_agg(categoria, m3) from (
               select categoria, round(sum(embalajes * volumen_embalaje_m3), 2) m3 from det where con_ficha group by categoria) c), '{}'::jsonb),
           'sin_datos', coalesce(jsonb_agg(jsonb_build_object('nombre', nombre, 'cantidad', cantidad) order by nombre) filter (where not con_ficha), '[]'::jsonb),
           'items', count(*))
    into v_bodega from det;

  v_cavas := ceil(coalesce(p_porciones, 0) / v_por_cava);
  return jsonb_build_object(
    'bodega', v_bodega,
    'alimentos', jsonb_build_object('porciones', coalesce(p_porciones, 0), 'cavas', v_cavas,
                                    'm3', round(v_cavas * v_cava_m3, 2), 'kg', round(v_cavas * v_cava_kg, 1)),
    'total_m3', round((v_bodega->>'m3')::numeric + v_cavas * v_cava_m3, 2),
    'total_kg', round((v_bodega->>'kg')::numeric + v_cavas * v_cava_kg, 1),
    'embalajes', (v_bodega->>'embalajes')::int + v_cavas);
end; $$;
revoke execute on function public.fn_volumen_items(jsonb, numeric) from public, anon;
grant execute on function public.fn_volumen_items(jsonb, numeric) to authenticated;

-- El volumen del evento usa el mismo núcleo.
create or replace function public._fn_volumen_evento(p_evento_id uuid)
returns jsonb language plpgsql stable security definer set search_path = public, pg_temp as $$
declare v_tiene_reserva boolean; v_menaje jsonb; v_porciones numeric;
begin
  select exists (select 1 from public.menaje_reservas r where r.evento_id = p_evento_id and r.estado <> 'cancelado') into v_tiene_reserva;
  if v_tiene_reserva then
    select coalesce(jsonb_agg(jsonb_build_object('menaje_id', ri.menaje_id, 'cantidad', ri.cantidad)), '[]'::jsonb) into v_menaje
    from public.menaje_reservas r join public.menaje_reserva_items ri on ri.reserva_id = r.id
    where r.evento_id = p_evento_id and r.estado <> 'cancelado';
  else
    select coalesce(jsonb_agg(jsonb_build_object('menaje_id', rm.menaje_id, 'cantidad', rm.cantidad)), '[]'::jsonb) into v_menaje
    from public.evento_requerimiento_menaje rm where rm.evento_id = p_evento_id and rm.menaje_id is not null;
  end if;
  select coalesce(sum(rp.cantidad), 0) into v_porciones
  from public.evento_requerimiento_platos rp left join public.platos_catalogo p on p.id = rp.plato_id
  where rp.evento_id = p_evento_id and not coalesce(p.es_reventa, false);
  return public.fn_volumen_items(v_menaje, v_porciones)
         || jsonb_build_object('origen', case when v_tiene_reserva then 'reserva' else 'cotizado' end);
end; $$;
revoke execute on function public._fn_volumen_evento(uuid) from public, anon, authenticated;

-- F2.4.6 · núcleo del costeo (lo usan el tramo del evento y el cotizador).
create or replace function public.fn_costeo_transporte(
  p_km_ida numeric, p_km_total numeric, p_minutos numeric, p_embalajes numeric, p_viajes integer,
  p_peajes numeric, p_salida timestamptz, p_origen_lng double precision, p_lugar_lng double precision
)
returns jsonb language plpgsql stable security definer set search_path = public, pg_temp as $$
declare
  cam record; v_aux numeric; v_horas numeric; v_fin timestamptz; v_nocturno boolean := false; v_m timestamp;
  v_desde int; v_hasta int; v_linea numeric; v_cruza boolean; v_largo boolean; v_margen numeric; v_formula jsonb;
  v_redondeo numeric; v_km numeric; v_salida timestamptz := coalesce(p_salida, now());
begin
  select v.costo_km, v.costo_hora_conductor, v.costo_hora_desgaste into cam
  from public.vehiculos v where v.activo order by (v.tipo = 'propio') desc, v.nombre limit 1;

  v_aux := greatest(public.fn_param_num('transporte_auxiliares', 2), 1);
  v_horas := round(coalesce(p_minutos, 0) / 60.0
           + coalesce(p_embalajes, 0) * (public.fn_param_num('transporte_min_cargue_embalaje', 1)
                                         + public.fn_param_num('transporte_min_descargue_embalaje', 1)) / v_aux / 60.0
           + greatest(coalesce(p_viajes, 1), 1) * public.fn_param_num('transporte_espera_horas', 0.5), 2);

  v_fin := v_salida + make_interval(secs => v_horas * 3600);
  v_desde := public.fn_param_num('transporte_hora_nocturna_desde', 20)::int;
  v_hasta := public.fn_param_num('transporte_hora_nocturna_hasta', 6)::int;
  for v_m in
    select (least(v_salida + make_interval(hours => g), v_fin)) at time zone 'America/Bogota'
    from generate_series(0, ceil(extract(epoch from v_fin - v_salida) / 3600)::int) g
  loop
    if extract(hour from v_m) >= v_desde or extract(hour from v_m) < v_hasta or extract(dow from v_m) = 0
       or exists (select 1 from public.fn_festivos_colombia(extract(year from v_m)::int) f where f.fecha = v_m::date) then
      v_nocturno := true;
    end if;
  end loop;

  v_linea := public.fn_param_num('transporte_longitud_oriente', -75.55);
  v_cruza := p_origen_lng is not null and p_lugar_lng is not null and ((p_origen_lng > v_linea) <> (p_lugar_lng > v_linea));
  v_largo := coalesce(p_km_ida, 0) / greatest(coalesce(p_viajes, 1), 1) > public.fn_param_num('transporte_km_viaje_largo', 60);
  v_margen := case when v_nocturno then public.fn_param_num('transporte_margen_nocturno', 40)
                   when v_cruza or v_largo then public.fn_param_num('transporte_margen_cruce_zona', 70)
                   else public.fn_param_num('transporte_margen_misma_zona', 40) end;
  v_km := case when public.fn_param_num('transporte_cobrar_km_recorrido', 0) = 1 then coalesce(p_km_total, p_km_ida) else p_km_ida end;

  v_formula := public.fn_formula_costo_transporte(
    v_km, v_horas, coalesce(p_peajes, 0), coalesce(cam.costo_km, 456), coalesce(cam.costo_hora_conductor, 11038),
    public.fn_param_num('transporte_costo_hora_auxiliar', 8718), v_aux, coalesce(cam.costo_hora_desgaste, 6700),
    case when v_nocturno then public.fn_param_num('transporte_recargo_mano_obra', 2.5) else 1 end, v_margen);
  v_redondeo := public.fn_param_num('transporte_redondeo', 5000);

  return v_formula || jsonb_build_object(
    'horas', v_horas, 'auxiliares', v_aux, 'km_cobrados', v_km, 'cruza_zona', v_cruza, 'viaje_largo', v_largo,
    'margen_pct', v_margen, 'recargo_mo', v_nocturno,
    'costo_final', round((v_formula->>'costo')::numeric),
    'tarifa_final', case when v_redondeo > 0 then ceil((v_formula->>'tarifa')::numeric / v_redondeo) * v_redondeo
                         else round((v_formula->>'tarifa')::numeric) end);
end; $$;
revoke execute on function public.fn_costeo_transporte(numeric, numeric, numeric, numeric, integer, numeric, timestamptz, double precision, double precision) from public, anon;
grant execute on function public.fn_costeo_transporte(numeric, numeric, numeric, numeric, integer, numeric, timestamptz, double precision, double precision) to authenticated;

create or replace function public._fn_costear_tramo(p_tramo_id uuid)
returns void language plpgsql security definer set search_path = public, pg_temp as $$
declare t record; dep record; c jsonb;
begin
  select * into t from public.evento_tramos where id = p_tramo_id;
  if not found then return; end if;
  if t.estado = 'cancelado' or t.km is null or t.ruta_firma is null or t.ruta_nota is not null then
    update public.evento_tramos set costo = null, tarifa = null, horas = null, costo_detalle = null where id = p_tramo_id;
    return;
  end if;
  select lat, lng into dep from public.depositos where id = coalesce(t.origen_deposito_id, t.destino_deposito_id);
  c := public.fn_costeo_transporte(coalesce(t.km_cargado, t.km), t.km, t.minutos_conduccion, t.embalajes, t.viajes,
                                   t.peajes_valor, t.ventana_inicio - interval '1 hour', dep.lng, t.destino_lng);
  update public.evento_tramos
     set horas = (c->>'horas')::numeric, costo = (c->>'costo_final')::numeric, tarifa = (c->>'tarifa_final')::numeric,
         margen_pct = (c->>'margen_pct')::numeric, recargo_mo = (c->>'recargo_mo')::boolean, costo_detalle = c, updated_at = now()
   where id = p_tramo_id;
end; $$;
revoke execute on function public._fn_costear_tramo(uuid) from public, anon, authenticated;

-- Tramos y ventanas para una cotización (sin evento). Mismas reglas que _fn_generar_tramos.
-- p: {menaje:[{menaje_id,cantidad}], porciones, fecha, hora_inicio, hora_fin, hora_montaje, lugar:{nombre,lat,lng,horario_cargue}}
create or replace function public.fn_plan_transporte(p jsonb)
returns jsonb language plpgsql stable security definer set search_path = public, pg_temp as $$
declare
  vol jsonb; cam record; bod record; coc record; v_fecha date; v_hi time; v_hf time; v_hm time; v_horario jsonb;
  v_inicio timestamptz; v_fin timestamptz; v_montaje timestamptz; v_estimada boolean; w record; v_tramos jsonb := '[]'::jsonb;
  v_lugar text; v_m3 numeric; v_kg numeric; v_emb int; v_cavas int;
  h_ent numeric := public.fn_param_num('transporte_ventana_entrega_horas', 3);
  h_coc_antes numeric := public.fn_param_num('transporte_cocina_llegada_horas_antes', 1);
  h_coc numeric := public.fn_param_num('transporte_ventana_cocina_horas', 2);
  h_rec numeric := public.fn_param_num('transporte_ventana_recogida_horas', 3);
begin
  if not public.has_any_role('{admin,comercial,logistica}'::public.user_role[]) then
    raise exception 'No puedes calcular el transporte.' using errcode = '42501';
  end if;
  vol := public.fn_volumen_items(p->'menaje', nullif(p->>'porciones', '')::numeric);
  select d.lat, d.lng, v.capacidad_m3 * v.factor_llenado util, v.capacidad_kg, v.categoria_peaje into cam
  from public.vehiculos v left join public.depositos d on d.id = v.deposito_base_id
  where v.activo order by (v.tipo = 'propio') desc, v.nombre limit 1;
  select id, nombre, lat, lng into bod from public.depositos where tipo = 'bodega' order by created_at limit 1;
  select id, nombre, lat, lng into coc from public.depositos where tipo = 'cocina' order by created_at limit 1;

  v_fecha := coalesce(nullif(p->>'fecha', '')::date, current_date + 30);
  v_hi := nullif(p->>'hora_inicio', '')::time; v_hf := nullif(p->>'hora_fin', '')::time; v_hm := nullif(p->>'hora_montaje', '')::time;
  v_horario := p->'lugar'->'horario_cargue';
  if jsonb_typeof(v_horario) is distinct from 'object' then v_horario := null; end if;
  v_lugar := coalesce(nullif(p->'lugar'->>'nombre', ''), 'Lugar del evento');
  v_estimada := v_hi is null or nullif(p->>'fecha', '') is null;
  v_inicio := (v_fecha + coalesce(v_hi, time '12:00')) at time zone 'America/Bogota';
  v_fin := (v_fecha + coalesce(v_hf, coalesce(v_hi, time '12:00') + interval '6 hours')) at time zone 'America/Bogota';
  if v_fin <= v_inicio then v_fin := v_fin + interval '1 day'; end if;
  v_montaje := coalesce((v_fecha + v_hm) at time zone 'America/Bogota', v_inicio - interval '3 hours');

  v_m3 := (vol->'bodega'->>'m3')::numeric; v_kg := (vol->'bodega'->>'kg')::numeric; v_emb := (vol->'bodega'->>'embalajes')::int;
  v_cavas := (vol->'alimentos'->>'cavas')::int;

  if coalesce((vol->'bodega'->>'items')::int, 0) > 0 then
    select * into w from public.fn_recortar_ventana(v_montaje - make_interval(secs => h_ent * 3600), v_montaje, v_horario);
    v_tramos := v_tramos || jsonb_build_object('tipo', 'entrega_bodega', 'origen', coalesce(bod.nombre, 'Bodega'), 'destino', v_lugar,
      'deposito_lat', bod.lat, 'deposito_lng', bod.lng, 'ventana_inicio', w.ini, 'ventana_fin', w.fin, 'estimada', v_estimada,
      'volumen_m3', v_m3, 'peso_kg', v_kg, 'embalajes', v_emb,
      'viajes', greatest(case when cam.util > 0 then ceil(v_m3 / cam.util) else 1 end, case when cam.capacidad_kg > 0 then ceil(v_kg / cam.capacidad_kg) else 1 end, 1));
    select * into w from public.fn_recortar_ventana(v_fin, v_fin + make_interval(secs => h_rec * 3600), v_horario);
    v_tramos := v_tramos || jsonb_build_object('tipo', 'recogida', 'origen', v_lugar, 'destino', coalesce(bod.nombre, 'Bodega'),
      'deposito_lat', bod.lat, 'deposito_lng', bod.lng, 'ventana_inicio', w.ini, 'ventana_fin', w.fin, 'estimada', v_estimada,
      'volumen_m3', v_m3, 'peso_kg', v_kg, 'embalajes', v_emb,
      'viajes', greatest(case when cam.util > 0 then ceil(v_m3 / cam.util) else 1 end, case when cam.capacidad_kg > 0 then ceil(v_kg / cam.capacidad_kg) else 1 end, 1));
  end if;
  if v_cavas > 0 then
    select * into w from public.fn_recortar_ventana(v_inicio - make_interval(secs => (h_coc_antes + h_coc) * 3600),
                                                    v_inicio - make_interval(secs => h_coc_antes * 3600), v_horario);
    v_tramos := v_tramos || jsonb_build_object('tipo', 'entrega_cocina', 'origen', coalesce(coc.nombre, 'Cocina'), 'destino', v_lugar,
      'deposito_lat', coc.lat, 'deposito_lng', coc.lng, 'ventana_inicio', w.ini, 'ventana_fin', w.fin, 'estimada', v_estimada,
      'volumen_m3', (vol->'alimentos'->>'m3')::numeric, 'peso_kg', (vol->'alimentos'->>'kg')::numeric, 'embalajes', v_cavas,
      'viajes', greatest(case when cam.util > 0 then ceil((vol->'alimentos'->>'m3')::numeric / cam.util) else 1 end, 1));
  end if;

  return jsonb_build_object(
    'tramos', v_tramos, 'volumen', vol,
    'base_lat', cam.lat, 'base_lng', cam.lng, 'categoria_peaje', coalesce(cam.categoria_peaje, 3),
    'incluir_base', public.fn_param_num('transporte_salida_desde_base', 0) = 1);
end; $$;
revoke execute on function public.fn_plan_transporte(jsonb) from public, anon;
grant execute on function public.fn_plan_transporte(jsonb) to authenticated;

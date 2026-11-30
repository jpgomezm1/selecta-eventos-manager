-- Al crear la cotización, los lugares guardan también sus coordenadas
-- (backlog F0.6.3). Se inyecta en create_cotizacion_with_versions. Idempotente.
do $mig$
declare
  v_def text;
  a1 text := E'    precio_referencia, notas, es_seleccionado, orden\n  )';
  b1 text := E'    precio_referencia, notas, es_seleccionado, orden,\n    lat, lng, place_id, direccion_normalizada\n  )';
  a2 text := E'    l.ordinality::int\n  from jsonb_array_elements(coalesce(p_payload->''lugares''';
  b2 text := E'    l.ordinality::int,\n    nullif(l.value->>''lat'', '''')::double precision,\n    nullif(l.value->>''lng'', '''')::double precision,\n    nullif(l.value->>''place_id'', ''''),\n    nullif(l.value->>''direccion_normalizada'', '''')\n  from jsonb_array_elements(coalesce(p_payload->''lugares''';
begin
  select pg_get_functiondef(p.oid) into v_def
  from pg_proc p join pg_namespace n on n.oid = p.pronamespace
  where n.nspname = 'public' and p.proname = 'create_cotizacion_with_versions';
  if position('direccion_normalizada' in v_def) > 0 then return; end if;
  if position(a1 in v_def) = 0 or position(a2 in v_def) = 0 then
    raise exception 'No se encontró el punto de inserción en create_cotizacion_with_versions';
  end if;
  execute replace(replace(v_def, a1, b1), a2, b2);
end
$mig$;

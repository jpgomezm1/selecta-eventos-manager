-- La FK cotizaciones.aceptada_version_id → cotizacion_versiones (20261130001700)
-- abrió un segundo camino entre las dos tablas y PostgREST dejó de resolver los
-- embeds `cotizacion_versiones(cotizaciones(...))` (PGRST201): el detalle del
-- evento no cargaba. La columna se queda; la escribe solo fn_aceptar_propuesta,
-- que ya valida que la versión pertenece a la cotización.
alter table public.cotizaciones drop constraint if exists cotizaciones_aceptada_version_id_fkey;
notify pgrst, 'reload schema';

-- cotizacion_aceptaciones (cotizacion_id → cotizaciones, version_id → versiones)
-- también hacía de tabla puente entre las dos: se quita la FK de versión.
alter table public.cotizacion_aceptaciones drop constraint if exists cotizacion_aceptaciones_version_id_fkey;
notify pgrst, 'reload schema';

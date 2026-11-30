-- La FK cotizaciones.aceptada_version_id → cotizacion_versiones (20261130001700)
-- abrió un segundo camino entre las dos tablas y PostgREST dejó de resolver los
-- embeds `cotizacion_versiones(cotizaciones(...))` (PGRST201): el detalle del
-- evento no cargaba. La columna se queda; la escribe solo fn_aceptar_propuesta,
-- que ya valida que la versión pertenece a la cotización.
alter table public.cotizaciones drop constraint if exists cotizaciones_aceptada_version_id_fkey;
notify pgrst, 'reload schema';

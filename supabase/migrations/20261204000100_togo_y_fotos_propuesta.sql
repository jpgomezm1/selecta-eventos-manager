-- Selecta To Go y banco de fotos de la propuesta (2026-12-04).
--
-- · cotizaciones.plantilla_propuesta acepta 'togo' (pedido para llevar).
-- · cotizaciones.imagen_portada / imagen_seccion: foto del banco propio
--   (/propuestas/<plantilla>/opciones/<n>.jpg) elegida para la propuesta. NULL = la de la plantilla.
-- · fn_cotizacion_publica devuelve además las dos fotos.
-- · Categoría "Selecta To Go" en el catálogo: la crea el insert de productos (no hay tabla de categorías).
--
-- Idempotente: se puede correr dos veces.

-- ── 1. Plantilla To Go ─────────────────────────────────────────────────────
alter table public.cotizaciones drop constraint if exists cotizaciones_plantilla_propuesta_chk;
alter table public.cotizaciones add constraint cotizaciones_plantilla_propuesta_chk
  check (plantilla_propuesta is null or plantilla_propuesta in ('boda', 'corporativo', 'social', 'coctel', 'togo'));

-- ── 2. Fotos elegidas ──────────────────────────────────────────────────────
alter table public.cotizaciones
  add column if not exists imagen_portada text,
  add column if not exists imagen_seccion text;

alter table public.cotizaciones drop constraint if exists cotizaciones_imagenes_propuesta_chk;
alter table public.cotizaciones add constraint cotizaciones_imagenes_propuesta_chk check (
  (imagen_portada is null or imagen_portada ~ '^/propuestas/[a-z]+/(opciones/[0-9]+|portada|seccion)\.jpg$')
  and (imagen_seccion is null or imagen_seccion ~ '^/propuestas/[a-z]+/(opciones/[0-9]+|portada|seccion)\.jpg$')
);

comment on column public.cotizaciones.imagen_portada is
  'Portada de la propuesta elegida del banco (public/propuestas). NULL = la de la plantilla.';
comment on column public.cotizaciones.imagen_seccion is
  'Foto de sección de la propuesta elegida del banco (public/propuestas). NULL = la de la plantilla.';

-- ── 3. La propuesta pública recibe las fotos ───────────────────────────────
do $mig$
declare
  v_def text;
  v_ancla text := E'''plantilla_propuesta'', c.plantilla_propuesta,';
begin
  select pg_get_functiondef('public.fn_cotizacion_publica(text)'::regprocedure) into v_def;
  if position('imagen_portada' in v_def) = 0 then
    if position(v_ancla in v_def) = 0 then
      raise exception 'No se encontró el punto de inserción en fn_cotizacion_publica';
    end if;
    v_def := replace(v_def, v_ancla, v_ancla ||
      E' ''imagen_portada'', c.imagen_portada, ''imagen_seccion'', c.imagen_seccion,');
    execute v_def;
  end if;
  select pg_get_functiondef('public.fn_cotizacion_publica(text)'::regprocedure) into v_def;
  if position('imagen_seccion' in v_def) = 0 then
    raise exception 'No se pudo ajustar fn_cotizacion_publica';
  end if;
end
$mig$;

revoke execute on function public.fn_cotizacion_publica(text) from public;
grant execute on function public.fn_cotizacion_publica(text) to anon, authenticated;

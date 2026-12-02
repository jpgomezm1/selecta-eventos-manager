-- Propuesta pública con cuatro plantillas (boda, corporativo, social, cóctel).
--
-- · cotizaciones.plantilla_propuesta: la plantilla que eligió el comercial a mano.
--   NULL = automática según tipo_evento (boda/otro → boda, corporativo, social, coctel).
-- · fn_cotizacion_publica devuelve además tipo_evento, plantilla_propuesta y vence_at
--   (para la validez real), y la categoría de cada plato (Entrada, Fuerte, Pasaboca,
--   Bebida, Guarnición) para armar la carta, la cuadrícula de pasabocas y la barra.
--
-- Idempotente: se puede correr dos veces.

-- ── 1. Columna ─────────────────────────────────────────────────────────────
alter table public.cotizaciones
  add column if not exists plantilla_propuesta text;

alter table public.cotizaciones drop constraint if exists cotizaciones_plantilla_propuesta_chk;
alter table public.cotizaciones add constraint cotizaciones_plantilla_propuesta_chk
  check (plantilla_propuesta is null or plantilla_propuesta in ('boda', 'corporativo', 'social', 'coctel'));

comment on column public.cotizaciones.plantilla_propuesta is
  'Plantilla de la propuesta pública elegida a mano. NULL = según tipo_evento.';

-- ── 2. La propuesta pública recibe los datos nuevos ────────────────────────
do $mig$
declare
  v_def text;
  v_ancla text := E'''estado'', c.estado, ''created_at'', c.created_at,';
  v_ancla_plato text := E'''nombre'', coalesce(pc.nombre, ''Plato sin nombre''),';
begin
  select pg_get_functiondef('public.fn_cotizacion_publica(text)'::regprocedure) into v_def;

  if position('plantilla_propuesta' in v_def) = 0 then
    if position(v_ancla in v_def) = 0 then
      raise exception 'No se encontró el punto de inserción (cotización) en fn_cotizacion_publica';
    end if;
    v_def := replace(v_def, v_ancla, v_ancla ||
      E'\n        ''tipo_evento'', c.tipo_evento, ''plantilla_propuesta'', c.plantilla_propuesta, ''vence_at'', c.vence_at,');
  end if;

  if position('pc.categoria' in v_def) = 0 then
    if position(v_ancla_plato in v_def) = 0 then
      raise exception 'No se encontró el punto de inserción (platos) en fn_cotizacion_publica';
    end if;
    v_def := replace(v_def, v_ancla_plato, v_ancla_plato || E' ''categoria'', pc.categoria,');
  end if;

  if position('plantilla_propuesta' in v_def) = 0 or position('pc.categoria' in v_def) = 0 then
    raise exception 'No se pudo ajustar fn_cotizacion_publica';
  end if;
  execute v_def;
end
$mig$;

-- create or replace conserva los permisos, pero se dejan explícitos.
revoke execute on function public.fn_cotizacion_publica(text) from public;
grant execute on function public.fn_cotizacion_publica(text) to anon, authenticated;

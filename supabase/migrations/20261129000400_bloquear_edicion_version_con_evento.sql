-- Bloquear la edición de una versión que ya generó un evento (backlog F0.2.9).
--
-- Editar la versión aprobada cambiaba la cotización pero no el evento: cocina,
-- compras y bodega seguían trabajando con los requerimientos viejos. Hasta que
-- exista el "cambio tardío" (F1.2), que regenera los requerimientos y avisa a
-- las áreas, el servidor rechaza esa edición con un mensaje claro.
--
-- Se inyecta la verificación en fn_update_version_cotizacion_atomic justo
-- después de bloquear la versión. Idempotente: si ya está, no hace nada.

do $mig$
declare
  v_def text;
  v_ancla text := E'  if p_payload ? ''total_override'' then';
  v_check text := E'  -- F0.2.9 · versión con evento: no se edita directo\n'
    || E'  if exists (select 1 from public.eventos where cotizacion_version_id = v_version_id) then\n'
    || E'    raise exception ''Esta opción ya fue aprobada y tiene un evento en marcha. Editarla aquí dejaría a cocina, compras y bodega con datos viejos; los cambios de un evento aprobado se piden a Catalina o Sandra.''\n'
    || E'      using errcode = ''22023'';\n'
    || E'  end if;\n\n';
begin
  select pg_get_functiondef(p.oid) into v_def
  from pg_proc p join pg_namespace n on n.oid = p.pronamespace
  where n.nspname = 'public' and p.proname = 'fn_update_version_cotizacion_atomic';

  if v_def is null then
    raise exception 'No existe fn_update_version_cotizacion_atomic';
  end if;
  if position('F0.2.9' in v_def) > 0 then
    return;
  end if;
  if position(v_ancla in v_def) = 0 then
    raise exception 'No se encontró el punto de inserción en fn_update_version_cotizacion_atomic';
  end if;

  execute replace(v_def, v_ancla, v_check || v_ancla);
end
$mig$;

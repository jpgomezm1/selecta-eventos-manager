-- Tour con la simulación (2026-12-09): al cambiar los invitados, las sillas
-- cargadas en la categoría "Mobiliario" (Tiffany, Cross) no subían: la regla
-- solo miraba la categoría. Una silla es por invitado aunque esté en Mobiliario.
do $do$
declare v_def text; v_nuevo text;
begin
  v_def := pg_get_functiondef('public._fn_menaje_por_invitados'::regproc);
  v_nuevo := replace(v_def,
    'and public._fn_menaje_es_por_invitado(mc.categoria)',
    'and (public._fn_menaje_es_por_invitado(mc.categoria) or mc.nombre ~* ''^\s*sillas?\M'')');
  if v_nuevo = v_def then raise exception 'El reemplazo no aplicó en _fn_menaje_por_invitados'; end if;
  execute v_nuevo;
end $do$;

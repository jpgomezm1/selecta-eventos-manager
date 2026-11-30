-- El plan de cuotas cobra lo que de verdad paga el cliente: en los modos de
-- IVA "sumado" (visible o solo indicado), total + IVA. En "incluido" y
-- "no_aplica", el total tal cual. Inyección idempotente en fn_generar_cuotas_evento.
do $mig$
declare
  v_def text;
  v_ancla text := E'  v_total := coalesce(ev.total_cotizado, 0);';
  v_nuevo text := E'  v_total := coalesce(ev.total_cotizado, 0);\n'
    || E'  -- IVA según el modo de la cotización\n'
    || E'  select case when coalesce(co.modo_iva, ''sumado_indicado'') in (''sumado_visible'', ''sumado_indicado'')\n'
    || E'              then round(v_total * (1 + coalesce((public.get_parametro(''iva_pct'', jsonb_build_object(''emisora_id'', co.empresa_emisora_id)))::numeric, 19) / 100))\n'
    || E'              else v_total end\n'
    || E'    into v_total\n'
    || E'  from public.eventos e2\n'
    || E'  join public.cotizacion_versiones v2 on v2.id = e2.cotizacion_version_id\n'
    || E'  join public.cotizaciones co on co.id = v2.cotizacion_id\n'
    || E'  where e2.id = p_evento_id;';
begin
  select pg_get_functiondef('public.fn_generar_cuotas_evento(uuid)'::regprocedure) into v_def;
  if position('IVA según el modo de la cotización' in v_def) > 0 then return; end if;
  if position(v_ancla in v_def) = 0 then
    raise exception 'No se encontró el punto de inserción en fn_generar_cuotas_evento';
  end if;
  execute replace(v_def, v_ancla, v_nuevo);
end
$mig$;

-- Tour con la simulación (2026-12-09): el estado de resultados decía "Sin gastos
-- generales registrados" en diciembre, con arriendo ($20,5 M), administrativos,
-- oficina y aseo llegados por el correo. Solo contaba las cuentas creadas a mano
-- (origen 'gasto'). Ahora cuentan también las facturas del correo cuya categoría
-- es de la empresa y no de un evento. Las categorías de evento sin evento
-- (decoración, menaje, transporte…) siguen fuera: son de eventos fuera de la app.
do $do$
declare v_def text; v_nuevo text;
begin
  v_def := pg_get_functiondef('public.fn_datos_resultados'::regproc);
  v_nuevo := replace(v_def,
    'where c.origen = ''gasto'' and c.evento_id is null',
    'where (c.origen = ''gasto'' or (c.origen = ''factura_compra'' and c.categoria in (''Arriendo'', ''Servicios públicos'', ''Internet y telefonía'', ''Oficina'', ''Gastos administrativos'', ''Aseo y dotación'', ''Otros''))) and c.evento_id is null');
  if v_nuevo = v_def then raise exception 'El reemplazo no aplicó en fn_datos_resultados'; end if;
  execute v_nuevo;
end $do$;

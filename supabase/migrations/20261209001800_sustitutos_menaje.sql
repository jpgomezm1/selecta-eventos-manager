-- Tour con la simulación (2026-12-09), bodega de menaje (Cena benéfica):
-- 1) Para la servilleta de lino beige sugería "Servilleta vinotinto (manchadas)":
--    lo dañado (manchadas, malas, rotos, post eventos) ya no se propone como sustituto.
-- 2) Al usar un sustituto (16 Tiffany blancas por doradas) nadie se enteraba:
--    ahora le llega un aviso al comercial de la cotización.
do $do$
declare v_def text; v_nuevo text;
begin
  v_def := pg_get_functiondef('public.fn_faltantes_solicitud'::regproc);
  v_nuevo := replace(v_def,
    'and m.id <> o.id and m.activo' || chr(10),
    'and m.id <> o.id and m.activo and m.nombre !~* ''(manchad|\mmal[ao]s\M|post evento|\mrot[oa]s\M|dañad)''' || chr(10));
  if v_nuevo = v_def then raise exception 'El reemplazo no aplicó en fn_faltantes_solicitud'; end if;
  execute v_nuevo;

  v_def := pg_get_functiondef('public.fn_agregar_sustituto_menaje'::regproc);
  v_nuevo := replace(v_def,
    'return public._fn_reservar_menaje_evento(p_evento_id, false);',
    'insert into public.notificaciones (user_id, titulo, cuerpo, enlace)
  select co.comercial_id, ''Cambio de menaje por faltante'',
         format(''%s (%s): %s %s en lugar de %s. Si el cliente debe saberlo, avísale.'', e.nombre_evento, to_char(e.fecha_evento, ''DD/MM''),
                p_cantidad, (select nombre from public.menaje_catalogo where id = p_sustituto), (select nombre from public.menaje_catalogo where id = p_original)),
         ''/eventos/'' || e.id || ''?tab=menaje''
    from public.eventos e
    join public.cotizacion_versiones cv on cv.id = e.cotizacion_version_id
    join public.cotizaciones co on co.id = cv.cotizacion_id
   where e.id = p_evento_id and co.comercial_id is not null and co.comercial_id is distinct from auth.uid();
  return public._fn_reservar_menaje_evento(p_evento_id, false);');
  if v_nuevo = v_def then raise exception 'El reemplazo no aplicó en fn_agregar_sustituto_menaje'; end if;
  execute v_nuevo;
end $do$;

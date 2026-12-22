-- QA2 hallazgo 33: el avance del evento se armaba en el navegador con las tablas
-- que cada rol puede leer; Personal y Finanzas no ven menaje_movimientos y veían
-- "Menaje despachado: pendiente" mientras Logística lo veía hecho. Ahora sale de
-- una función con permisos de dueña: todos ven lo mismo.
create or replace function public.fn_checklist_eventos(p_eventos uuid[])
returns jsonb language plpgsql stable security definer set search_path to 'public', 'pg_temp' as $$
begin
  if not public.has_any_role_ver('{admin,comercial,operaciones,cocina,finanzas,compras,produccion,bodega,logistica,personal,bodega_alimentos,gerencia}'::public.user_role[]) then
    raise exception 'No tienes permiso para ver el avance de los eventos.' using errcode = '42501';
  end if;
  return coalesce((
    select jsonb_agg(jsonb_build_object(
      'evento_id', e.id,
      'personal_asignado', (select count(*) from public.evento_personal p where p.evento_id = e.id),
      'personal_requerido', (select coalesce(sum(r.cantidad), 0) from public.evento_requerimiento_personal r where r.evento_id = e.id),
      'menaje_reserva', (select jsonb_build_object('estado', m.estado, 'faltantes', m.faltantes)
                         from public.menaje_reservas m where m.evento_id = e.id order by m.created_at desc limit 1),
      'transporte_orden', (select jsonb_build_object('estado', t.estado)
                           from public.transporte_ordenes t where t.evento_id = e.id order by t.created_at desc limit 1),
      'fecha_evento', e.fecha_evento,
      'estado_liquidacion', e.estado_liquidacion,
      'estado', e.estado,
      'facturacion_definida', e.facturacion_definida_en is not null,
      'menaje_despachado', exists (select 1 from public.menaje_movimientos mm
                                   where mm.evento_id = e.id and mm.tipo = 'salida' and mm.estado <> 'anulado'),
      'tramos_total', (select count(*) from public.evento_tramos t where t.evento_id = e.id and t.estado <> 'cancelado'),
      'tramos_programados', (select count(*) from public.evento_tramos t where t.evento_id = e.id and t.estado in ('programado', 'realizado'))
    ))
    from public.eventos e where e.id = any(p_eventos)
  ), '[]'::jsonb);
end $$;
revoke execute on function public.fn_checklist_eventos(uuid[]) from public, anon;
grant execute on function public.fn_checklist_eventos(uuid[]) to authenticated;

-- QA2 hallazgo 21: cada solicitud de aprobación dice de qué cliente y evento es,
-- sea de un evento, una cotización o una opción (precio especial).
create or replace function public.fn_contexto_aprobaciones(p_ids uuid[])
returns jsonb language sql stable security definer set search_path to 'public', 'pg_temp' as $$
  select coalesce(jsonb_object_agg(a.id, jsonb_build_object(
    'titulo', coalesce(e.nombre_evento, c.nombre_cotizacion),
    'opcion', v.nombre_opcion,
    'cliente', coalesce(cl.nombre, c.cliente_nombre),
    'fecha', coalesce(e.fecha_evento, c.fecha_evento_estimada),
    'enlace', case when e.id is not null then '/eventos/' || e.id when c.id is not null then '/cotizaciones/' || c.id end
  )), '{}'::jsonb)
  from public.aprobaciones a
  left join public.eventos e on a.entidad = 'evento' and e.id = a.entidad_id
  left join public.cotizacion_versiones v on v.id = case when a.entidad = 'evento' then e.cotizacion_version_id
                                                          when a.entidad = 'cotizacion_version' then a.entidad_id end
  left join public.cotizaciones c on c.id = case when a.entidad = 'cotizacion' then a.entidad_id else v.cotizacion_id end
  left join public.clientes cl on cl.id = c.cliente_id
  where a.id = any(p_ids)
    and public.has_any_role_ver('{admin,comercial,finanzas,gerencia,operaciones,compras,logistica,bodega,personal,produccion}'::public.user_role[]);
$$;
revoke execute on function public.fn_contexto_aprobaciones(uuid[]) from public, anon;
grant execute on function public.fn_contexto_aprobaciones(uuid[]) to authenticated;

-- QA2 hallazgo 29: un pedido no nace "para" una fecha que ya pasó.
do $$
declare v_def text; v_new text;
begin
  v_def := pg_get_functiondef('public.fn_generar_pedidos_compra(uuid[], boolean)'::regprocedure);
  v_new := replace(v_def, 'values (r.proveedor_id, r.fecha) returning id into v_pedido;',
                          'values (r.proveedor_id, greatest(r.fecha, current_date)) returning id into v_pedido;');
  if v_new = v_def then raise exception 'fn_generar_pedidos_compra: no aplicó'; end if;
  execute v_new;
end $$;

-- QA2 hallazgo 37: al sumar piezas a una reserva (envío urgente) el mensaje hablaba del total
-- ("54 de 60") y la pantalla de lo que se suma ("14 de 20"). Ahora dice cuánto se puede sumar.
do $$
declare v_def text; v_new text;
begin
  v_def := pg_get_functiondef('public.trg_menaje_reserva_items_validar()'::regprocedure);
  v_new := replace(v_def,
    '  if new.cantidad > v_stock - v_otros then
    raise exception',
    '  if new.cantidad > v_stock - v_otros and tg_op = ''UPDATE'' and coalesce(old.cantidad, 0) > 0 and new.cantidad > old.cantidad then
    raise exception ''Solo se pueden sumar % "%" más para esas fechas (se pidieron %): el evento ya tiene % reservadas y hay % en total, contando alistamiento, regreso y lavado.'',
      greatest(v_stock - v_otros - old.cantidad, 0), v_nombre, new.cantidad - old.cantidad, old.cantidad, greatest(v_stock - v_otros, 0)
      using errcode = ''22023'';
  end if;
  if new.cantidad > v_stock - v_otros then
    raise exception');
  if v_new = v_def then raise exception 'trg_menaje_reserva_items_validar: no aplicó'; end if;
  execute v_new;
end $$;

-- QA2 hallazgo 36: no se marca una llegada o salida a una hora que todavía no ha llegado
-- (con eso se calculan los pagos). 15 minutos de margen por relojes distintos.
do $$
declare v_def text; v_new text;
begin
  v_def := pg_get_functiondef('public.fn_marcar_capitan(uuid, text, time without time zone)'::regprocedure);
  v_new := replace(v_def,
    '  insert into public.evento_personal_marcas (evento_personal_id, tipo, origen, marcado_at, validacion, registrado_por)',
    '  if v_ts > now() + interval ''15 minutes'' then
    raise exception ''Esa hora todavía no ha llegado (% del %). Registra la % cuando pase.'',
      to_char(v_ts at time zone ''America/Bogota'', ''HH24:MI''), to_char(v_ts at time zone ''America/Bogota'', ''DD/MM''),
      case when p_tipo = ''entrada'' then ''llegada'' else ''salida'' end
      using errcode = ''22023'';
  end if;

  insert into public.evento_personal_marcas (evento_personal_id, tipo, origen, marcado_at, validacion, registrado_por)');
  if v_new = v_def then raise exception 'fn_marcar_capitan: no aplicó'; end if;
  execute v_new;
end $$;

-- QA2 hallazgo 16: los eventos próximos del resumen de Gerencia muestran el valor actual
-- (con cambios y consumos), el mismo de Gerencia → Eventos, no el total cotizado original.
do $$
declare v_def text; v_new text;
begin
  v_def := pg_get_functiondef('public.fn_panorama_gerencia(integer)'::regprocedure);
  v_new := replace(v_def,
    '''invitados'', e.numero_invitados, ''valor'', c.total_cotizado, ''estado'', e.estado)',
    '''invitados'', e.numero_invitados, ''valor'', coalesce((public._fn_rentabilidad_evento(e.id)->>''ventas'')::numeric, c.total_cotizado), ''estado'', e.estado)');
  if v_new = v_def then raise exception 'fn_panorama_gerencia: no aplicó'; end if;
  execute v_new;
end $$;

-- QA2 hallazgo 34: los bartenders están con rol "Otro"; el cupo de barman solo sugería meseros.
insert into public.cargo_rol_equivalencias (personal_costo_id, rol)
select '5c08240c-66de-4149-87df-e4965f1b16f7', 'Otro'
where not exists (select 1 from public.cargo_rol_equivalencias
                  where personal_costo_id = '5c08240c-66de-4149-87df-e4965f1b16f7' and rol = 'Otro');

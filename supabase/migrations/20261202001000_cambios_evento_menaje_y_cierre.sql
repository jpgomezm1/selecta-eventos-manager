-- Recorrido completo 2026-12-02: arreglos de dinero y menaje.
--  1. El menaje por persona (platos, copas, cubiertos, sillas…) sube o baja con los invitados al cambiar el
--     evento; la reserva se ajusta y bodega recibe el aviso. Si bodega ya despachó, lo que sube sale como
--     envío adicional (bodega_envios_urgentes, causa 'cambio_invitados').
--  2. El cargo de un cambio antes de congelar es 'cambio_evento' ("Cambio del evento"); después de congelar
--     sigue siendo 'cambio_tardio'. El precio del cambio incluye el alquiler del menaje que sube.
--  3. El impacto lee la solicitud de compra nueva (solicitudes_compra), no la orden vieja.
--  4. Plan de pagos: cuota 'cierre' con lo que se cobra de más al cierre (cambios, menaje roto, IVA),
--     recalculada sola. Así el plan no dice "pagado" mientras la prefactura tiene saldo.
--  5. Rentabilidad (SQL) y estado de resultados suman el menaje perdido, como el cierre.

-- ── Tipos nuevos ──────────────────────────────────────────────────────────────────────────────────
alter table public.evento_cargos_adicionales drop constraint if exists evento_cargos_tipo_check;
alter table public.evento_cargos_adicionales add constraint evento_cargos_tipo_check
  check (tipo = any (array['plato', 'menaje', 'hora_extra', 'invitados', 'libre', 'cambio_tardio', 'cambio_evento']));

alter table public.bodega_envios_urgentes drop constraint if exists bodega_envios_urgentes_causa_check;
alter table public.bodega_envios_urgentes add constraint bodega_envios_urgentes_causa_check
  check (causa = any (array['error_despacho', 'pedido_cliente', 'cambio_invitados', 'otro']));

alter table public.evento_cuotas drop constraint if exists evento_cuotas_tipo_check;
alter table public.evento_cuotas add constraint evento_cuotas_tipo_check
  check (tipo = any (array['anticipo', 'saldo', 'cuota', 'credito', 'cierre']));

-- ── 1. Menaje por persona ─────────────────────────────────────────────────────────────────────────
-- Categorías que van por invitado. Lo demás (mesas, decoración, estructuras…) no cambia con los invitados.
create or replace function public._fn_menaje_por_invitados(p_evento_id uuid, p_nuevos int)
returns table (menaje_id uuid, nombre text, antes int, despues int, precio numeric)
language sql stable security definer set search_path = public, pg_temp
as $$
  select rm.menaje_id, rm.nombre, rm.cantidad::int,
         greatest(ceil(rm.cantidad::numeric * p_nuevos / nullif(e.numero_invitados, 0)), 0)::int,
         coalesce(rm.precio_alquiler, 0)
  from public.eventos e
  join public.evento_requerimiento_menaje rm on rm.evento_id = e.id
  join public.menaje_catalogo mc on mc.id = rm.menaje_id
  where e.id = p_evento_id
    and coalesce(e.numero_invitados, 0) > 0
    and p_nuevos is not null and p_nuevos <> e.numero_invitados
    and mc.categoria in ('Platos', 'Vajilla', 'Cristalería', 'Vasos', 'Cubertería', 'Cubiertos', 'Sillas')
    and rm.cantidad > 0;
$$;
revoke execute on function public._fn_menaje_por_invitados(uuid, int) from public, anon, authenticated;

-- ── 2 y 3. Impacto del cambio ─────────────────────────────────────────────────────────────────────
create or replace function public.fn_impacto_cambio_evento(p_evento_id uuid, p_cambio jsonb)
returns jsonb
language plpgsql stable security definer set search_path = public, pg_temp
as $function$
declare
  e record;
  v_lineas jsonb := '[]'::jsonb;
  v_menaje jsonb := '[]'::jsonb;
  v_dprecio numeric := 0;
  v_dcosto numeric := 0;
  r record;
  v_oc text;
  v_nuevos int;
begin
  select * into e from public.eventos where id = p_evento_id;
  if not found then raise exception 'El evento no existe.' using errcode = '22023'; end if;
  v_nuevos := coalesce((p_cambio->>'invitados')::int, e.numero_invitados);

  for r in
    select x.plato_id, greatest(x.cantidad, 0) as nueva,
           coalesce(rp.cantidad, 0) as actual,
           coalesce(rp.precio_unitario, pc.precio, 0) as precio,
           coalesce(rp.nombre, pc.nombre) as nombre
    from jsonb_to_recordset(coalesce(p_cambio->'platos', '[]'::jsonb)) as x(plato_id uuid, cantidad int)
    left join public.evento_requerimiento_platos rp on rp.evento_id = p_evento_id and rp.plato_id = x.plato_id
    left join public.platos_catalogo pc on pc.id = x.plato_id
  loop
    if r.nueva <> r.actual then
      v_lineas := v_lineas || jsonb_build_object('plato_id', r.plato_id, 'nombre', r.nombre, 'antes', r.actual, 'despues', r.nueva,
        'precio', r.precio, 'delta_precio', (r.nueva - r.actual) * r.precio,
        'delta_costo', round((r.nueva - r.actual) * public.fn_costo_porcion_plato(r.plato_id)));
      v_dprecio := v_dprecio + (r.nueva - r.actual) * r.precio;
      v_dcosto := v_dcosto + round((r.nueva - r.actual) * public.fn_costo_porcion_plato(r.plato_id));
    end if;
  end loop;

  for r in select * from public._fn_menaje_por_invitados(p_evento_id, v_nuevos) m where m.despues <> m.antes loop
    v_menaje := v_menaje || jsonb_build_object('menaje_id', r.menaje_id, 'nombre', r.nombre, 'antes', r.antes,
      'despues', r.despues, 'precio', r.precio, 'delta_precio', (r.despues - r.antes) * r.precio);
    v_dprecio := v_dprecio + (r.despues - r.antes) * r.precio;
  end loop;

  select case when bool_and(s.estado = 'atendida') then 'atendida'
              when bool_or(s.estado = 'pendiente') then 'pendiente'
              else 'en_compra' end
    into v_oc
  from public.solicitudes_compra s where s.evento_id = p_evento_id and s.estado <> 'cancelada';

  return jsonb_build_object(
    'estado_evento', e.estado,
    'dias_al_evento', e.fecha_evento - current_date,
    'requiere_aprobacion', e.estado = 'congelado',
    'invitados_antes', e.numero_invitados,
    'invitados_despues', v_nuevos,
    'horario_antes', concat_ws('–', to_char(e.hora_inicio, 'HH24:MI'), to_char(e.hora_fin, 'HH24:MI')),
    'horario_despues', concat_ws('–', coalesce(p_cambio->>'hora_inicio', to_char(e.hora_inicio, 'HH24:MI')), coalesce(p_cambio->>'hora_fin', to_char(e.hora_fin, 'HH24:MI'))),
    'lineas', v_lineas,
    'menaje', v_menaje,
    'menaje_despachado', exists (select 1 from public.bodega_solicitudes b where b.evento_id = p_evento_id and b.estado = 'despachada'),
    'delta_precio', v_dprecio,
    'delta_costo', v_dcosto,
    'orden_compra', coalesce(v_oc, 'sin_orden'),
    'produccion_iniciada', current_date >= e.fecha_evento - 2
  );
end;
$function$;

-- ── 1 y 2. Aplicar el cambio ──────────────────────────────────────────────────────────────────────
create or replace function public.fn_aplicar_cambio_evento(p_evento_id uuid, p_cambio jsonb, p_motivo text)
returns void
language plpgsql security definer set search_path = public, pg_temp
as $function$
declare
  e record;
  v_imp jsonb;
  v_snapshot jsonb;
  r record;
  v_resumen text;
  v_reserva uuid;
  v_despachado boolean;
  v_extra jsonb := '[]'::jsonb;
  v_sin_stock text[] := '{}';
  v_tardio boolean;
begin
  select * into e from public.eventos where id = p_evento_id for update;
  v_imp := public.fn_impacto_cambio_evento(p_evento_id, p_cambio);
  v_tardio := e.estado not in ('tentativo', 'confirmado');

  select jsonb_build_object(
    'invitados', e.numero_invitados,
    'hora_inicio', e.hora_inicio, 'hora_fin', e.hora_fin,
    'platos', coalesce((select jsonb_agg(jsonb_build_object('plato_id', plato_id, 'nombre', nombre, 'cantidad', cantidad, 'precio_unitario', precio_unitario))
                        from public.evento_requerimiento_platos where evento_id = p_evento_id), '[]'::jsonb),
    'menaje', coalesce((select jsonb_agg(jsonb_build_object('menaje_id', menaje_id, 'nombre', nombre, 'cantidad', cantidad))
                        from public.evento_requerimiento_menaje where evento_id = p_evento_id), '[]'::jsonb)
  ) into v_snapshot;
  insert into public.evento_versiones (evento_id, numero, snapshot, cambio, impacto, motivo)
  values (p_evento_id, coalesce((select max(numero) from public.evento_versiones where evento_id = p_evento_id), 0) + 1,
          v_snapshot, p_cambio, v_imp, p_motivo);

  for r in
    select x.plato_id, greatest(x.cantidad, 0) as cantidad, pc.nombre, pc.precio
    from jsonb_to_recordset(coalesce(p_cambio->'platos', '[]'::jsonb)) as x(plato_id uuid, cantidad int)
    left join public.platos_catalogo pc on pc.id = x.plato_id
  loop
    if r.cantidad = 0 then
      delete from public.evento_requerimiento_platos where evento_id = p_evento_id and plato_id = r.plato_id;
    elsif exists (select 1 from public.evento_requerimiento_platos where evento_id = p_evento_id and plato_id = r.plato_id) then
      update public.evento_requerimiento_platos set cantidad = r.cantidad, subtotal = r.cantidad * precio_unitario
      where evento_id = p_evento_id and plato_id = r.plato_id;
    else
      insert into public.evento_requerimiento_platos (evento_id, plato_id, nombre, precio_unitario, cantidad, subtotal)
      values (p_evento_id, r.plato_id, r.nombre, coalesce(r.precio, 0), r.cantidad, r.cantidad * coalesce(r.precio, 0));
    end if;
  end loop;

  -- Menaje por persona: requerimiento, reserva y, si ya salió, envío adicional.
  select id into v_reserva from public.menaje_reservas
  where evento_id = p_evento_id and estado in ('borrador', 'confirmado') order by created_at desc limit 1;
  v_despachado := exists (select 1 from public.bodega_solicitudes b where b.evento_id = p_evento_id and b.estado = 'despachada');
  for r in select (m->>'menaje_id')::uuid menaje_id, m->>'nombre' nombre, (m->>'antes')::int antes, (m->>'despues')::int despues
           from jsonb_array_elements(coalesce(v_imp->'menaje', '[]'::jsonb)) m
  loop
    update public.evento_requerimiento_menaje set cantidad = r.despues, subtotal = r.despues * coalesce(precio_alquiler, 0)
    where evento_id = p_evento_id and menaje_id = r.menaje_id;
    if v_reserva is not null then
      begin
        update public.menaje_reserva_items set cantidad = greatest(r.despues, 1)
        where reserva_id = v_reserva and menaje_id = r.menaje_id;
      exception when others then
        -- No alcanza el inventario para esas fechas: se deja la reserva como estaba y se avisa.
        v_sin_stock := v_sin_stock || format('%s (se piden %s)', r.nombre, r.despues);
      end;
    end if;
    if v_despachado and r.despues > r.antes then
      v_extra := v_extra || jsonb_build_object('menaje_id', r.menaje_id, 'nombre', r.nombre, 'cantidad', r.despues - r.antes);
    end if;
  end loop;
  if jsonb_array_length(v_extra) > 0 then
    insert into public.bodega_envios_urgentes (evento_id, items, causa, estado)
    values (p_evento_id, v_extra, 'cambio_invitados', 'pendiente');
  end if;

  update public.eventos set
    numero_invitados = coalesce((p_cambio->>'invitados')::int, numero_invitados),
    hora_inicio = coalesce(nullif(p_cambio->>'hora_inicio', '')::time, hora_inicio),
    hora_fin = coalesce(nullif(p_cambio->>'hora_fin', '')::time, hora_fin),
    updated_at = now()
  where id = p_evento_id;

  if (v_imp->>'delta_precio')::numeric > 0 then
    insert into public.evento_cargos_adicionales (evento_id, tipo, concepto, cantidad, precio_unitario, notas)
    values (p_evento_id,
            case when v_tardio then 'cambio_tardio' else 'cambio_evento' end,
            case when v_tardio then 'Cambio tardío: ' else 'Cambio del evento: ' end || coalesce(p_motivo, 'ajuste del cliente'),
            1, (v_imp->>'delta_precio')::numeric,
            'Generado al aplicar el cambio del evento');
  end if;

  update public.evento_orden_compra set estado = 'borrador', updated_at = now()
  where evento_id = p_evento_id and estado = 'aprobada';

  v_resumen := concat_ws(' · ',
    case when v_imp->>'invitados_antes' is distinct from v_imp->>'invitados_despues'
         then format('invitados %s → %s', v_imp->>'invitados_antes', v_imp->>'invitados_despues') end,
    case when v_imp->>'horario_antes' is distinct from v_imp->>'horario_despues'
         then format('horario %s → %s', v_imp->>'horario_antes', v_imp->>'horario_despues') end,
    (select string_agg(format('%s %s → %s', l->>'nombre', l->>'antes', l->>'despues'), ', ')
     from jsonb_array_elements(v_imp->'lineas') l),
    (select 'menaje: ' || string_agg(format('%s %s → %s', l->>'nombre', l->>'antes', l->>'despues'), ', ')
     from jsonb_array_elements(coalesce(v_imp->'menaje', '[]'::jsonb)) l));
  insert into public.notificaciones (user_id, titulo, cuerpo, enlace)
  select distinct ur.user_id, 'Cambio en un evento',
         format('%s (%s): %s', e.nombre_evento, to_char(e.fecha_evento, 'DD/MM'), coalesce(nullif(v_resumen, ''), 'sin cambios de cantidades')),
         '/eventos/' || p_evento_id
  from public.user_roles ur
  where ur.role in ('compras', 'produccion', 'bodega', 'logistica', 'personal');

  -- Bodega: aviso propio con lo que hay que hacer con el menaje.
  if jsonb_array_length(coalesce(v_imp->'menaje', '[]'::jsonb)) > 0 then
    insert into public.notificaciones (user_id, titulo, cuerpo, enlace)
    select distinct ur.user_id,
           case when jsonb_array_length(v_extra) > 0 then 'Envío adicional de menaje' else 'Cambió el menaje de un evento' end,
           format('%s (%s): %s%s', e.nombre_evento, to_char(e.fecha_evento, 'DD/MM'),
                  (select string_agg(format('%s %s → %s', l->>'nombre', l->>'antes', l->>'despues'), ', ')
                   from jsonb_array_elements(v_imp->'menaje') l),
                  case when cardinality(v_sin_stock) > 0 then '. No alcanza el inventario: ' || array_to_string(v_sin_stock, ', ') else '' end),
           '/bodega'
    from public.user_roles ur where ur.role in ('bodega', 'admin');
  end if;
end;
$function$;

-- ── 4. Cuota de cierre ────────────────────────────────────────────────────────────────────────────
create or replace function public._fn_cuota_cierre(p_evento_id uuid)
returns void
language plpgsql security definer set search_path = public, pg_temp
as $$
declare
  e record;
  v_obj numeric;
  v_base numeric;
  v_dif numeric;
  v_id uuid;
begin
  select id, fecha_evento into e from public.eventos where id = p_evento_id;
  if not found then return; end if;
  -- Sin plan de pagos no hay cuota de cierre (eventos viejos o sin cotización).
  if not exists (select 1 from public.evento_cuotas where evento_id = p_evento_id and tipo <> 'cierre' and estado <> 'anulada') then
    return;
  end if;
  v_obj := coalesce((public.fn_reporte_facturacion_evento(p_evento_id)->'prefactura'->>'total')::numeric, 0);
  select coalesce(sum(monto), 0) into v_base from public.evento_cuotas
  where evento_id = p_evento_id and tipo <> 'cierre' and estado <> 'anulada';
  v_dif := round(v_obj - v_base);
  select id into v_id from public.evento_cuotas
  where evento_id = p_evento_id and tipo = 'cierre' and estado <> 'anulada' order by created_at desc limit 1;

  if v_dif > 1 then
    if v_id is null then
      insert into public.evento_cuotas (evento_id, tipo, monto, fecha_limite)
      values (p_evento_id, 'cierre', v_dif, greatest(e.fecha_evento + 8, current_date));
    elsif not exists (select 1 from public.factura_abonos a where a.cuota_id = v_id) then
      update public.evento_cuotas set monto = v_dif where id = v_id and monto <> v_dif;
    end if;
  elsif v_id is not null and not exists (select 1 from public.factura_abonos a where a.cuota_id = v_id) then
    delete from public.evento_cuotas where id = v_id;
  end if;
end;
$$;
revoke execute on function public._fn_cuota_cierre(uuid) from public, anon, authenticated;

create or replace function public.trg_cuota_cierre()
returns trigger
language plpgsql security definer set search_path = public, pg_temp
as $$
begin
  -- Nunca bloquea la operación que lo dispara: si algo falla, la cuota se recalcula en el siguiente cambio.
  begin
    perform public._fn_cuota_cierre(coalesce(new.evento_id, old.evento_id));
  exception when others then
    raise warning 'No se pudo recalcular la cuota de cierre: %', sqlerrm;
  end;
  return coalesce(new, old);
end;
$$;
revoke execute on function public.trg_cuota_cierre() from public, anon, authenticated;

drop trigger if exists cargos_cuota_cierre on public.evento_cargos_adicionales;
create trigger cargos_cuota_cierre after insert or update or delete on public.evento_cargos_adicionales
  for each row execute function public.trg_cuota_cierre();

drop trigger if exists devolucion_cuota_cierre on public.menaje_movimientos;
create trigger devolucion_cuota_cierre after insert or update of estado on public.menaje_movimientos
  for each row when (new.estado = 'confirmado' and new.evento_id is not null)
  execute function public.trg_cuota_cierre();

drop trigger if exists exoneracion_cuota_cierre on public.menaje_exoneraciones;
create trigger exoneracion_cuota_cierre after insert or update or delete on public.menaje_exoneraciones
  for each row execute function public.trg_cuota_cierre();

-- Regenerar el plan (cambio de cliente, de total…) no debe borrar la cuota de cierre.
do $do$
declare d text;
begin
  d := pg_get_functiondef('public.fn_generar_cuotas_evento(uuid)'::regprocedure);
  d := replace(d,
    $r$where q.evento_id = p_evento_id and q.estado in ('pendiente', 'vencida')$r$,
    $r$where q.evento_id = p_evento_id and q.estado in ('pendiente', 'vencida') and q.tipo <> 'cierre'$r$);
  d := replace(d,
    $r$if exists (select 1 from public.evento_cuotas where evento_id = p_evento_id and estado <> 'anulada') then$r$,
    $r$if exists (select 1 from public.evento_cuotas where evento_id = p_evento_id and estado <> 'anulada' and tipo <> 'cierre') then$r$);
  if position($r$q.tipo <> 'cierre'$r$ in d) = 0 or position($r$estado <> 'anulada' and tipo <> 'cierre'$r$ in d) = 0 then
    raise exception 'No se pudo ajustar fn_generar_cuotas_evento';
  end if;
  execute d;

  -- ── 5. Rentabilidad SQL = cierre (suma el menaje perdido) ──
  d := pg_get_functiondef('public._fn_rentabilidad_evento(uuid)'::regprocedure);
  d := replace(d,
    $r$v_ventas := v_cotizado - v_no_desp + v_consumos;$r$,
    $r$v_ventas := v_cotizado - v_no_desp + v_consumos
              + coalesce((public.fn_reporte_facturacion_evento(p_evento_id)->>'menaje_perdido')::numeric, 0);$r$);
  if position('menaje_perdido' in d) = 0 then raise exception 'No se pudo ajustar _fn_rentabilidad_evento'; end if;
  execute d;

  d := pg_get_functiondef((select p.oid from pg_proc p join pg_namespace n on n.oid = p.pronamespace
                           where n.nspname = 'public' and p.proname = 'fn_datos_resultados' limit 1));
  d := replace(d,
    $r$'plato_id', c.plato_id, 'cantidad', c.cantidad, 'subtotal', c.subtotal$r$,
    $r$'plato_id', c.plato_id, 'tipo', c.tipo, 'cantidad', c.cantidad, 'subtotal', c.subtotal$r$);
  d := replace(d,
    $r$'menaje_no_despachado', coalesce((public.fn_reporte_facturacion_evento(e.id)->>'menaje_no_despachado')::numeric, 0),$r$,
    $r$'menaje_no_despachado', coalesce((public.fn_reporte_facturacion_evento(e.id)->>'menaje_no_despachado')::numeric, 0),
    'menaje_perdido', coalesce((public.fn_reporte_facturacion_evento(e.id)->>'menaje_perdido')::numeric, 0),$r$);
  if position($r$'tipo', c.tipo$r$ in d) = 0 or position($r$'menaje_perdido'$r$ in d) = 0 then
    raise exception 'No se pudo ajustar fn_datos_resultados';
  end if;
  execute d;
end $do$;

-- Eventos con cargos o devoluciones previas: calcular su cuota de cierre una vez.
do $do$
declare r record;
begin
  for r in select distinct evento_id from public.evento_cargos_adicionales
           union select distinct evento_id from public.menaje_movimientos where tipo = 'ingreso' and estado = 'confirmado' and evento_id is not null
  loop
    perform public._fn_cuota_cierre(r.evento_id);
  end loop;
end $do$;

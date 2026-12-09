-- Recorrido R13 (etapas 10-11) · bodega y menaje.
do $$
declare d text; n text;
begin
  -- #88 El impacto del cambio dice si el menaje que sube no alcanza (antes se aprobaba y bodega se enteraba después).
  d := pg_get_functiondef('public.fn_impacto_cambio_evento'::regproc);
  n := replace(d, $a$    v_menaje := v_menaje || jsonb_build_object('menaje_id', r.menaje_id, 'nombre', r.nombre, 'antes', r.antes,
      'despues', r.despues, 'precio', r.precio, 'delta_precio', (r.despues - r.antes) * r.precio);$a$,
  $b$    v_menaje := v_menaje || jsonb_build_object('menaje_id', r.menaje_id, 'nombre', r.nombre, 'antes', r.antes,
      'despues', r.despues, 'precio', r.precio, 'delta_precio', (r.despues - r.antes) * r.precio,
      'faltan', case when r.despues > r.antes then (
        select greatest(r.despues - coalesce(ri.cantidad, 0)
                 - greatest(m.stock_total - m.fuera_bodega
                     - public._fn_menaje_reservado(m.id, coalesce(rv.fecha_inicio, e.fecha_evento), coalesce(rv.fecha_fin, e.fecha_evento), public.fn_dias_lavado(m.id)), 0), 0)
        from public.menaje_catalogo m
        left join lateral (select id, fecha_inicio, fecha_fin from public.menaje_reservas
                           where evento_id = p_evento_id and estado in ('borrador', 'confirmado') order by created_at limit 1) rv on true
        left join public.menaje_reserva_items ri on ri.reserva_id = rv.id and ri.menaje_id = m.id
        where m.id = r.menaje_id) else 0 end);$b$);
  if n = d then raise exception 'fn_impacto_cambio_evento: el reemplazo no aplicó'; end if;
  execute n;

  -- #91 Un solo aviso a logística por cambio: si ya salió "Revisar el plan de transporte" (hay ruta aprobada), no se
  -- manda además "Cambió la carga"; y los viajes no cuentan el tramo urgente (decía "viajes 3 → 4").
  d := pg_get_functiondef('public.fn_aplicar_cambio_evento'::regproc);
  n := replace(d, $a$from public.evento_tramos where evento_id = p_evento_id and estado <> 'cancelado'$a$,
                  $b$from public.evento_tramos where evento_id = p_evento_id and estado <> 'cancelado' and tipo <> 'urgente'$b$);
  n := replace(n, $a$    insert into public.notificaciones (user_id, titulo, cuerpo, enlace)
    select distinct ur.user_id, 'Cambió la carga de un evento',$a$,
  $b$    if not exists (select 1 from public.notificaciones where titulo = 'Revisar el plan de transporte' and created_at >= now()) then
    insert into public.notificaciones (user_id, titulo, cuerpo, enlace)
    select distinct ur.user_id, 'Cambió la carga de un evento',$b$);
  if n = d or position('Revisar el plan de transporte'' and created_at >= now()' in n) = 0 then raise exception 'fn_aplicar_cambio_evento: el reemplazo no aplicó'; end if;
  -- cerrar el if: el insert termina en el primer ";" después del título
  n := regexp_replace(n, $r$(if not exists \(select 1 from public\.notificaciones where titulo = 'Revisar el plan de transporte' and created_at >= now\(\)\) then\s+insert into public\.notificaciones[^;]*;)$r$, E'\\1\n    end if;');
  if position(E';\n    end if;' in n) = 0 then raise exception 'fn_aplicar_cambio_evento: no se cerró el if'; end if;
  execute n;

  -- #94/#96 El tramo urgente va con la entrega del evento si el evento aún no llega (antes quedaba para "ya"),
  -- y despachar no lo da por hecho: queda pendiente para que logística lo ponga en una ruta con conductor y costo.
  d := pg_get_functiondef('public._fn_generar_tramos'::regproc);
  n := replace(d, $a$            u.created_at, u.created_at + interval '2 hours', 1, u.id,
            case when u.estado = 'enviado' then 'realizado' else 'pendiente' end);$a$,
  $b$            greatest(u.created_at, coalesce((select min(t2.ventana_inicio) from public.evento_tramos t2
                where t2.evento_id = p_evento_id and t2.tipo = 'entrega_bodega' and t2.estado <> 'cancelado'), u.created_at)),
            greatest(u.created_at, coalesce((select min(t2.ventana_inicio) from public.evento_tramos t2
                where t2.evento_id = p_evento_id and t2.tipo = 'entrega_bodega' and t2.estado <> 'cancelado'), u.created_at)) + interval '2 hours',
            1, u.id, 'pendiente');$b$);
  if n = d then raise exception '_fn_generar_tramos: el reemplazo no aplicó'; end if;
  execute n;

  -- #95 Lo que no salió en el envío urgente avisa a admin, logística y al comercial del evento.
  d := pg_get_functiondef('public.fn_despachar_envio_urgente'::regproc);
  n := replace(d, $a$  perform public._fn_generar_tramos(u.evento_id);
  update public.evento_tramos set estado = 'realizado', updated_at = now() where envio_urgente_id = u.id and estado = 'pendiente';$a$,
  $b$  perform public._fn_generar_tramos(u.evento_id);
  if exists (select 1 from _envio where cantidad < pedida) then
    perform public._fn_avisar_roles(array['admin', 'logistica'], 'Envío urgente incompleto',
      format('%s (%s): no salió %s. Hay que conseguirlo o avisar al cliente.', e.nombre_evento, to_char(e.fecha_evento, 'DD/MM'),
             (select string_agg(format('%s de %s', pedida - cantidad, nombre), ', ') from _envio where cantidad < pedida)),
      '/eventos/' || e.id);
    insert into public.notificaciones (user_id, titulo, cuerpo, enlace)
    select c.comercial_id, 'Envío urgente incompleto',
           format('%s: no salió %s.', e.nombre_evento, (select string_agg(format('%s de %s', pedida - cantidad, nombre), ', ') from _envio where cantidad < pedida)),
           '/eventos/' || e.id
    from public.eventos ev join public.cotizacion_versiones v on v.id = ev.cotizacion_version_id join public.cotizaciones c on c.id = v.cotizacion_id
    where ev.id = e.id and c.comercial_id is not null;
  end if;$b$);
  if n = d then raise exception 'fn_despachar_envio_urgente: el reemplazo no aplicó'; end if;
  execute n;

  -- #102 Lo que vuelve del evento no se cuenta antes del día del evento.
  d := pg_get_functiondef('public.fn_registrar_conteo'::regproc);
  n := replace(d, $a$  if exists (select 1 from public.bodega_conteos where remision_id = p_remision_id and tipo = p_tipo) then$a$,
  $b$  if (select ev.fecha_evento from public.bodega_remisiones rr join public.eventos ev on ev.id = rr.evento_id where rr.id = p_remision_id)
       > ((now() at time zone 'America/Bogota') - interval '5 hours')::date then
    raise exception 'El evento es el %: lo que vuelve se cuenta cuando regrese.',
      (select to_char(ev.fecha_evento, 'DD/MM') from public.bodega_remisiones rr join public.eventos ev on ev.id = rr.evento_id where rr.id = p_remision_id)
      using errcode = '22023';
  end if;
  if exists (select 1 from public.bodega_conteos where remision_id = p_remision_id and tipo = p_tipo) then$b$);
  if n = d then raise exception 'fn_registrar_conteo: el reemplazo no aplicó'; end if;
  execute n;
end $$;

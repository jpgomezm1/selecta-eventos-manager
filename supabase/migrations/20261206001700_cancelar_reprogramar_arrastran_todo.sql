-- Diagnóstico 08 · E4 y E5 (ola A4): cancelar y reprogramar arrastran a todas las áreas y avisan.
--
-- Cancelar (trg_evento_al_cancelar), además de reservas, órdenes de compra y cuotas:
--   · logística: tramos pendientes o programados → cancelados (fn_marcar_revision_plan marca el plan del
--     día); paradas de rutas aprobadas o en curso → omitidas "Evento cancelado", la ruta queda por
--     revisar y el conductor recibe el aviso.
--   · bodega: envíos urgentes pendientes cancelados; traslados directos con otro evento se borran (ese
--     otro evento vuelve a necesitar sus piezas desde bodega).
--   · transporte heredado: órdenes en borrador o programadas → canceladas.
--   · avisos en la campana a cada área que tenía algo: logística, conductores, bodega, compras (las
--     solicitudes ya en compra no se cancelan solas), cocina y bodega de alimentos si era en ≤ 10 días,
--     personal (cuántas personas estaban asignadas) y finanzas (si el cliente ya pagó algo: qué hacer
--     con ese dinero sigue siendo decisión de negocio).
--
-- Reprogramar:
--   · un evento congelado ya no se mueve directo: pide aprobación (tipo "reprogramar") con el impacto;
--     al aprobarla se aplica. Tentativo y confirmado se mueven de una.
--   · el menaje se valida con la misma regla de la disponibilidad (alistamiento, lavado y traslados),
--     no con un rango simple.
--   · se mueven reservas de menaje, cuotas (menos el anticipo), solicitudes de compra pendientes y las
--     ventanas manuales de los tramos; las demás ventanas se recalculan. Las paradas de rutas ya
--     aprobadas para la fecha vieja quedan omitidas y esas rutas por revisar. Los traslados directos
--     con otros eventos se borran.
--   · se avisa a logística, bodega, compras, cocina, personal (con cuántos asignados tienen otro evento
--     ese día) y conductores.

alter table public.aprobaciones drop constraint aprobaciones_tipo_check;
alter table public.aprobaciones add constraint aprobaciones_tipo_check check (tipo = any (array[
  'condiciones_pago', 'levantar_bloqueo_despacho', 'credito_sobre_cupo', 'descuento', 'cambio_tardio', 'override_total',
  'no_cobrar_faltante', 'pausar_cobranza', 'cambio_emisora', 'aprobar_vencida', 'reprogramar']));

-- Aviso en la campana a todos los usuarios de unos roles (menos quien hace la acción).
create or replace function public._fn_avisar_roles(p_roles text[], p_titulo text, p_cuerpo text, p_enlace text)
 returns void language sql security definer set search_path to 'public', 'pg_temp'
as $function$
  insert into public.notificaciones (user_id, titulo, cuerpo, enlace)
  select distinct ur.user_id, p_titulo, p_cuerpo, p_enlace
  from public.user_roles ur
  where ur.role::text = any (p_roles) and ur.user_id is distinct from auth.uid();
$function$;
revoke execute on function public._fn_avisar_roles(text[], text, text, text) from public, anon, authenticated;

-- Saca de las rutas aprobadas o en curso las paradas pendientes de un evento: quedan omitidas con la nota,
-- la ruta queda por revisar y su conductor recibe un aviso. Devuelve cuántas paradas tocó.
create or replace function public._fn_sacar_evento_de_rutas(p_evento_id uuid, p_nota text)
 returns integer language plpgsql security definer set search_path to 'public', 'pg_temp'
as $function$
declare v_n int; v_evento text; r record;
begin
  select nombre_evento into v_evento from public.eventos where id = p_evento_id;
  for r in
    select distinct ru.id, ru.fecha, v.conductor_user_id
    from public.ruta_paradas p
    join public.evento_tramos t on t.id = p.tramo_id
    join public.rutas ru on ru.id = p.ruta_id
    left join public.vehiculos v on v.id = ru.vehiculo_id
    where t.evento_id = p_evento_id and ru.estado in ('aprobada', 'en_curso') and p.estado in ('pendiente', 'en_ruta')
  loop
    update public.rutas
       set requiere_revision = true,
           motivo_revision = left(concat_ws(' · ', nullif(motivo_revision, ''), format('%s: %s', coalesce(v_evento, 'Evento'), lower(p_nota))), 500)
     where id = r.id;
    if r.conductor_user_id is not null then
      insert into public.notificaciones (user_id, titulo, cuerpo, enlace)
      values (r.conductor_user_id, 'Cambió tu ruta',
              format('%s (%s): %s. Esa parada ya no va.', coalesce(v_evento, 'Un evento'), to_char(r.fecha, 'DD/MM'), lower(p_nota)), '/mi-ruta');
    end if;
  end loop;

  update public.ruta_paradas p
     set estado = 'omitida', nota = concat_ws(' · ', nullif(p.nota, ''), p_nota)
    from public.evento_tramos t, public.rutas ru
   where p.tramo_id = t.id and t.evento_id = p_evento_id and ru.id = p.ruta_id
     and ru.estado in ('aprobada', 'en_curso') and p.estado in ('pendiente', 'en_ruta');
  get diagnostics v_n = row_count;
  return v_n;
end;
$function$;
revoke execute on function public._fn_sacar_evento_de_rutas(uuid, text) from public, anon, authenticated;

create or replace function public.trg_evento_al_cancelar()
 returns trigger
 language plpgsql
 security definer
 set search_path to 'public', 'pg_temp'
as $function$
declare
  v_enlace text := '/eventos/' || new.id;
  v_nombre text := coalesce(new.nombre_evento, 'Un evento');
  v_fecha text := to_char(new.fecha_evento, 'DD/MM');
  v_tramos int; v_paradas int; v_reservas int; v_traslados text; v_urgentes int;
  v_sol_pend int; v_sol_curso int; v_oc int; v_personal int; v_pagado numeric;
begin
  if not (new.estado = 'cancelado' and old.estado <> 'cancelado') then return null; end if;

  update public.menaje_reservas set estado = 'cancelado', updated_at = now()
  where evento_id = new.id and estado in ('borrador', 'confirmado');
  get diagnostics v_reservas = row_count;
  update public.evento_orden_compra set estado = 'cancelada', updated_at = now()
  where evento_id = new.id and estado in ('borrador', 'aprobada');
  get diagnostics v_oc = row_count;
  update public.evento_cuotas q set estado = 'anulada'
  where q.evento_id = new.id and q.estado in ('pendiente', 'vencida')
    and not exists (select 1 from public.factura_abonos a where a.cuota_id = q.id);

  -- Logística
  v_paradas := public._fn_sacar_evento_de_rutas(new.id, 'Evento cancelado');
  update public.evento_tramos set estado = 'cancelado', updated_at = now()
  where evento_id = new.id and estado in ('pendiente', 'programado');
  get diagnostics v_tramos = row_count;
  update public.transporte_ordenes set estado = 'cancelado'
  where evento_id = new.id and estado in ('borrador', 'programado');

  -- Bodega
  update public.bodega_envios_urgentes set estado = 'cancelado'
  where evento_id = new.id and estado = 'pendiente';
  get diagnostics v_urgentes = row_count;
  select string_agg(format('%s × %s con %s', t.cantidad, m.nombre, coalesce(o.nombre_evento, 'otro evento')), ', ')
    into v_traslados
  from public.menaje_traslados t
  join public.menaje_catalogo m on m.id = t.menaje_id
  left join public.eventos o on o.id = case when t.desde_evento_id = new.id then t.hacia_evento_id else t.desde_evento_id end
  where new.id in (t.desde_evento_id, t.hacia_evento_id);
  delete from public.menaje_traslados where new.id in (desde_evento_id, hacia_evento_id);

  -- Compras (las pendientes las cancela trg_evento_solicitud_compra)
  select count(*) filter (where estado = 'pendiente'), count(*) filter (where estado = 'en_compra')
    into v_sol_pend, v_sol_curso
  from public.solicitudes_compra where evento_id = new.id;

  select count(*) into v_personal from public.evento_personal where evento_id = new.id;
  select coalesce(sum(a.monto), 0) into v_pagado
  from public.factura_abonos a
  left join public.evento_cuotas q on q.id = a.cuota_id
  left join public.facturas_venta f on f.id = a.factura_id
  where coalesce(q.evento_id, f.evento_id) = new.id;

  if v_tramos > 0 or v_paradas > 0 then
    perform public._fn_avisar_roles(array['logistica'], 'Evento cancelado',
      format('%s (%s): se cancelaron %s %s%s.', v_nombre, v_fecha, v_tramos, case when v_tramos = 1 then 'tramo' else 'tramos' end,
             case when v_paradas > 0 then format(' y se sacaron %s %s de rutas aprobadas: revisar el plan', v_paradas, case when v_paradas = 1 then 'parada' else 'paradas' end) else '' end),
      '/logistica');
  end if;
  if v_reservas > 0 or v_urgentes > 0 or v_traslados is not null then
    perform public._fn_avisar_roles(array['bodega'], 'Evento cancelado',
      format('%s (%s): se liberó el menaje reservado%s.', v_nombre, v_fecha,
             case when v_traslados is not null then format('. Se quitaron los traslados directos (%s): ese evento necesita esas piezas desde bodega', v_traslados) else '' end),
      v_enlace);
  end if;
  if v_sol_pend > 0 or v_sol_curso > 0 or v_oc > 0 then
    perform public._fn_avisar_roles(array['compras'], 'Evento cancelado',
      format('%s (%s): se cancelaron las solicitudes de compra pendientes.%s', v_nombre, v_fecha,
             case when v_sol_curso = 1 then ' 1 ya estaba en compra: revisar si se puede cancelar con el proveedor o usar en otro evento.'
                  when v_sol_curso > 1 then format(' %s ya estaban en compra: revisar si se pueden cancelar con el proveedor o usar en otro evento.', v_sol_curso) else '' end),
      '/compras');
  end if;
  if new.fecha_evento - current_date between 0 and 10 then
    perform public._fn_avisar_roles(array['produccion', 'bodega_alimentos'], 'Evento cancelado',
      format('%s (%s) se canceló: ya no se produce ni se despacha.', v_nombre, v_fecha), '/cocina');
  end if;
  if v_personal > 0 then
    perform public._fn_avisar_roles(array['personal'], 'Evento cancelado',
      format('%s (%s): %s. El link del turno ya dice que se canceló; avisarles igual.', v_nombre, v_fecha,
             case when v_personal = 1 then '1 persona estaba asignada' else v_personal || ' personas estaban asignadas' end),
      '/personal/asignacion');
  end if;
  if v_pagado > 0 then
    perform public._fn_avisar_roles(array['finanzas', 'admin'], 'Evento cancelado con pagos recibidos',
      format('%s (%s): el cliente ya pagó %s. Definir si se devuelve, se retiene o se abona a otro evento.', v_nombre, v_fecha,
             '$' || replace(to_char(v_pagado, 'FM999,999,999,990'), ',', '.')),
      v_enlace);
  end if;
  return null;
end;
$function$;

-- Lo que falta de menaje si el evento se mueve p_delta días (misma regla que la disponibilidad).
-- Los traslados directos del evento no cuentan: al reprogramar se borran.
create or replace function public._fn_faltantes_reprogramar(p_evento_id uuid, p_delta int)
 returns text language plpgsql security definer set search_path to 'public', 'pg_temp'
as $function$
declare v text;
begin
  begin
    delete from public.menaje_traslados where p_evento_id in (desde_evento_id, hacia_evento_id);
    select string_agg(format('%s (faltan %s)', x.nombre, x.necesita - x.libre), ', ' order by x.nombre) into v
    from (
      select mc.nombre, sum(ri.cantidad)::int necesita,
             greatest(mc.stock_total - mc.fuera_bodega, 0)
               - public._fn_menaje_reservado(mc.id, min(r.fecha_inicio) + p_delta, max(r.fecha_fin) + p_delta,
                                             public.fn_dias_lavado(mc.id), p_evento_id) libre
      from public.menaje_reservas r
      join public.menaje_reserva_items ri on ri.reserva_id = r.id
      join public.menaje_catalogo mc on mc.id = ri.menaje_id
      where r.evento_id = p_evento_id and r.estado in ('borrador', 'confirmado')
      group by mc.id, mc.nombre, mc.stock_total, mc.fuera_bodega
    ) x
    where x.necesita > x.libre;
    raise exception using errcode = 'P0099';  -- deshace el borrado de prueba
  exception when sqlstate 'P0099' then null;
  end;
  return v;
end;
$function$;
revoke execute on function public._fn_faltantes_reprogramar(uuid, int) from public, anon, authenticated;

-- Impacto de mover el evento, para la aprobación y para el aviso.
create or replace function public._fn_impacto_reprogramar(p_evento_id uuid, p_nueva_fecha date)
 returns jsonb language plpgsql security definer set search_path to 'public', 'pg_temp'
as $function$
declare e record; v_falta text; v_asig int; v_cruce int; v_rutas int; v_tras int;
begin
  select * into e from public.eventos where id = p_evento_id;
  v_falta := public._fn_faltantes_reprogramar(p_evento_id, p_nueva_fecha - e.fecha_evento);
  select count(*), count(*) filter (where exists (
           select 1 from public.evento_personal y join public.eventos e2 on e2.id = y.evento_id
           where y.personal_id = x.personal_id and e2.id <> p_evento_id and e2.fecha_evento = p_nueva_fecha and e2.estado <> 'cancelado'))
    into v_asig, v_cruce
  from public.evento_personal x where x.evento_id = p_evento_id;
  select count(distinct p.ruta_id) into v_rutas
  from public.ruta_paradas p join public.evento_tramos t on t.id = p.tramo_id join public.rutas ru on ru.id = p.ruta_id
  where t.evento_id = p_evento_id and ru.estado in ('aprobada', 'en_curso') and p.estado in ('pendiente', 'en_ruta');
  select count(*) into v_tras from public.menaje_traslados where p_evento_id in (desde_evento_id, hacia_evento_id);
  return jsonb_build_object(
    'evento', e.nombre_evento,
    'fecha_actual', to_char(e.fecha_evento, 'DD/MM/YYYY'),
    'fecha_nueva', to_char(p_nueva_fecha, 'DD/MM/YYYY'),
    'menaje', coalesce('No alcanza: ' || v_falta, 'Alcanza'),
    'personal_asignado', v_asig,
    'con_otro_evento_ese_dia', v_cruce,
    'rutas_aprobadas_que_cambian', v_rutas,
    'traslados_directos_que_se_quitan', v_tras);
end;
$function$;
revoke execute on function public._fn_impacto_reprogramar(uuid, date) from public, anon, authenticated;

-- Núcleo: mueve el evento y todo lo que cuelga de él. Sin chequeo de rol (lo llaman la RPC y la aprobación).
create or replace function public._fn_reprogramar_evento(p_evento_id uuid, p_nueva_fecha date, p_motivo text)
 returns void language plpgsql security definer set search_path to 'public', 'pg_temp'
as $function$
declare
  e record; v_delta int; v_falta text; v_imp jsonb; v_paradas int; v_reservas int; v_sol int; v_tramos int;
  v_traslados text; v_enlace text := '/eventos/' || p_evento_id; v_txt text;
begin
  select * into e from public.eventos where id = p_evento_id for update;
  if not found then raise exception 'El evento no existe.' using errcode = '22023'; end if;
  if e.estado not in ('tentativo', 'confirmado', 'congelado') then
    raise exception 'Un evento en estado "%" no se reprograma.', e.estado using errcode = '22023';
  end if;
  if p_nueva_fecha < current_date then raise exception 'La nueva fecha ya pasó.' using errcode = '22023'; end if;
  v_delta := p_nueva_fecha - e.fecha_evento;
  if v_delta = 0 then return; end if;

  v_falta := public._fn_faltantes_reprogramar(p_evento_id, v_delta);
  if v_falta is not null then
    raise exception 'En la nueva fecha no alcanza el menaje: %.', v_falta using errcode = '22023';
  end if;
  v_imp := public._fn_impacto_reprogramar(p_evento_id, p_nueva_fecha);

  -- Menaje: traslados directos fuera, reservas a la fecha nueva.
  select string_agg(format('%s × %s con %s', t.cantidad, m.nombre, coalesce(o.nombre_evento, 'otro evento')), ', ')
    into v_traslados
  from public.menaje_traslados t
  join public.menaje_catalogo m on m.id = t.menaje_id
  left join public.eventos o on o.id = case when t.desde_evento_id = p_evento_id then t.hacia_evento_id else t.desde_evento_id end
  where p_evento_id in (t.desde_evento_id, t.hacia_evento_id);
  delete from public.menaje_traslados where p_evento_id in (desde_evento_id, hacia_evento_id);
  update public.menaje_reservas
     set fecha_inicio = fecha_inicio + v_delta, fecha_fin = fecha_fin + v_delta, updated_at = now()
   where evento_id = p_evento_id and estado in ('borrador', 'confirmado');
  get diagnostics v_reservas = row_count;

  -- Pagos y compras
  update public.evento_cuotas set fecha_limite = fecha_limite + v_delta
  where evento_id = p_evento_id and estado in ('pendiente', 'vencida') and tipo <> 'anticipo';
  update public.solicitudes_compra set fecha_requerida = fecha_requerida + v_delta, updated_at = now()
  where evento_id = p_evento_id and estado = 'pendiente' and fecha_requerida is not null;
  get diagnostics v_sol = row_count;

  -- Logística: fuera de las rutas de la fecha vieja; las ventanas manuales se corren, las demás se recalculan.
  v_paradas := public._fn_sacar_evento_de_rutas(p_evento_id, 'Evento reprogramado al ' || to_char(p_nueva_fecha, 'DD/MM'));
  update public.evento_tramos
     set estado = 'pendiente',
         ventana_inicio = case when ventana_manual then ventana_inicio + make_interval(days => v_delta) else ventana_inicio end,
         ventana_fin = case when ventana_manual then ventana_fin + make_interval(days => v_delta) else ventana_fin end,
         updated_at = now()
   where evento_id = p_evento_id and estado in ('pendiente', 'programado');
  get diagnostics v_tramos = row_count;

  update public.eventos set fecha_evento = p_nueva_fecha, updated_at = now() where id = p_evento_id;
  if v_tramos > 0 then perform public._fn_generar_tramos(p_evento_id); end if;

  insert into public.evento_estado_log (evento_id, de, a, motivo)
  values (p_evento_id, e.estado, e.estado,
          format('Reprogramado del %s al %s: %s', to_char(e.fecha_evento, 'DD/MM/YYYY'), to_char(p_nueva_fecha, 'DD/MM/YYYY'), p_motivo));

  v_txt := format('%s pasó del %s al %s', coalesce(e.nombre_evento, 'Un evento'), to_char(e.fecha_evento, 'DD/MM'), to_char(p_nueva_fecha, 'DD/MM'));
  if v_tramos > 0 or v_paradas > 0 then
    perform public._fn_avisar_roles(array['logistica'], 'Evento reprogramado',
      v_txt || case when v_paradas > 0 then format('. Se sacaron %s %s de rutas ya aprobadas: revisar el plan de las dos fechas.', v_paradas, case when v_paradas = 1 then 'parada' else 'paradas' end)
                    else '. Los tramos quedaron en la fecha nueva.' end,
      '/logistica');
  end if;
  if v_reservas > 0 or v_traslados is not null then
    perform public._fn_avisar_roles(array['bodega'], 'Evento reprogramado',
      v_txt || '. La reserva de menaje se movió' ||
      case when v_traslados is not null then format('; se quitaron los traslados directos (%s)', v_traslados) else '' end || '.',
      v_enlace);
  end if;
  if v_sol > 0 or e.estado = 'congelado' then
    perform public._fn_avisar_roles(array['compras'], 'Evento reprogramado',
      v_txt || '. Las solicitudes de compra pendientes se movieron; revisar lo que ya está pedido.', '/compras');
  end if;
  if least(e.fecha_evento, p_nueva_fecha) - current_date <= 10 then
    perform public._fn_avisar_roles(array['produccion', 'bodega_alimentos'], 'Evento reprogramado', v_txt || '. Cambia el día de producción.', '/cocina');
  end if;
  if (v_imp->>'personal_asignado')::int > 0 then
    perform public._fn_avisar_roles(array['personal'], 'Evento reprogramado',
      v_txt || format('. %s%s: confirmar que pueden ir.',
        case when (v_imp->>'personal_asignado')::int = 1 then '1 persona asignada' else (v_imp->>'personal_asignado') || ' personas asignadas' end,
        case when (v_imp->>'con_otro_evento_ese_dia')::int > 0 then format(', %s con otro evento ese día', v_imp->>'con_otro_evento_ese_dia') else '' end),
      '/personal/asignacion');
  end if;
end;
$function$;
revoke execute on function public._fn_reprogramar_evento(uuid, date, text) from public, anon, authenticated;

drop function public.fn_reprogramar_evento(uuid, date, text);
create function public.fn_reprogramar_evento(p_evento_id uuid, p_nueva_fecha date, p_motivo text)
 returns text language plpgsql security definer set search_path to 'public', 'pg_temp'
as $function$
declare e record;
begin
  if not public.has_any_role('{admin,comercial}'::public.user_role[]) then
    raise exception 'Solo comercial o administración reprograman eventos.' using errcode = '42501';
  end if;
  if coalesce(trim(p_motivo), '') = '' then raise exception 'Reprogramar exige un motivo.' using errcode = '22023'; end if;
  select * into e from public.eventos where id = p_evento_id;
  if not found then raise exception 'El evento no existe.' using errcode = '22023'; end if;
  if p_nueva_fecha < current_date then raise exception 'La nueva fecha ya pasó.' using errcode = '22023'; end if;
  if p_nueva_fecha = e.fecha_evento then return 'sin_cambio'; end if;

  if e.estado = 'congelado' then
    -- Con el evento congelado ya hay compras, personal y transporte comprometidos: pasa por aprobación.
    if public._fn_faltantes_reprogramar(p_evento_id, p_nueva_fecha - e.fecha_evento) is not null then
      raise exception 'En la nueva fecha no alcanza el menaje: %.',
        public._fn_faltantes_reprogramar(p_evento_id, p_nueva_fecha - e.fecha_evento) using errcode = '22023';
    end if;
    perform public.fn_solicitar_aprobacion('reprogramar', 'evento', p_evento_id, p_motivo,
      jsonb_build_object('nueva_fecha', p_nueva_fecha), public._fn_impacto_reprogramar(p_evento_id, p_nueva_fecha));
    return 'pendiente';
  end if;
  perform public._fn_reprogramar_evento(p_evento_id, p_nueva_fecha, p_motivo);
  return 'aplicado';
end;
$function$;
revoke execute on function public.fn_reprogramar_evento(uuid, date, text) from public, anon;
grant execute on function public.fn_reprogramar_evento(uuid, date, text) to authenticated;

-- La aprobación aplica la reprogramación (vuelve a validar: si ya no alcanza el menaje, falla y queda pendiente).
do $$
declare d text; n text;
begin
  d := pg_get_functiondef('public.fn_resolver_aprobacion(uuid, text, text)'::regprocedure);
  n := replace(d,
$q$  if p_decision = 'aprobada' and a.tipo = 'cambio_tardio' then$q$,
$q$  if p_decision = 'aprobada' and a.tipo = 'reprogramar' then
    perform public._fn_reprogramar_evento(a.entidad_id, (a.payload->>'nueva_fecha')::date, a.motivo);
  end if;

  if p_decision = 'aprobada' and a.tipo = 'cambio_tardio' then$q$);
  if n = d or position('_fn_reprogramar_evento' in n) = 0 then
    raise exception 'No se aplicó el cambio en fn_resolver_aprobacion';
  end if;
  execute n;
end $$;

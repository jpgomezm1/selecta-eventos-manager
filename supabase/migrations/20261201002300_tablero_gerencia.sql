-- F3.4 · Tablero de gerencia.
--  F3.4.1 · cinco números de la semana (ventas confirmadas, margen real de eventos cerrados, cartera vencida,
--           uso de camiones, menaje perdido) + aprobaciones pendientes con antigüedad + alertas.
--  F3.4.2 · indicadores de eficiencia de las últimas 4 semanas.
--  F3.4.3 · se guardan en `indicadores_semana` y los refresca pg_cron cada hora: el tablero solo lee.
--  F3.4.4 · el lunes 7 a. m. el cron dispara el correo a gerencia (edge function reporte-gerencia).
-- El margen por evento replica en SQL `calcularRentabilidad` (src/lib/rentabilidadEvento.ts): si uno cambia,
-- cambiar el otro.

-- Núcleos sin chequeo de rol (para el cron); las funciones públicas siguen con su chequeo.
do $do$
declare d text;
begin
  d := pg_get_functiondef('public.fn_costo_alimentos_evento(uuid)'::regprocedure);
  d := replace(d, 'public.fn_costo_alimentos_evento(', 'public._fn_costo_alimentos_core(');
  d := regexp_replace(d, 'where public\.has_any_role\(''\{[^}]*\}''::public\.user_role\[\]\)\s*;', ';');
  if position('has_any_role' in d) > 0 then raise exception 'No se pudo crear _fn_costo_alimentos_core'; end if;
  execute d;

  d := pg_get_functiondef('public.fn_costo_transporte_evento(uuid)'::regprocedure);
  d := replace(d, 'public.fn_costo_transporte_evento(', 'public._fn_costo_transporte_core(');
  d := regexp_replace(d, 'where public\.has_any_role\(''\{[^}]*\}''::public\.user_role\[\]\)\s*;', ';');
  if position('has_any_role' in d) > 0 then raise exception 'No se pudo crear _fn_costo_transporte_core'; end if;
  execute d;
end $do$;
revoke execute on function public._fn_costo_alimentos_core(uuid) from public, anon, authenticated;
revoke execute on function public._fn_costo_transporte_core(uuid) from public, anon, authenticated;

-- Costo por porción con sub-recetas (igual que construirCostoPorPlato).
create or replace function public._fn_costo_porcion(p_plato_id uuid, p_nivel int default 0)
returns numeric language plpgsql stable security definer set search_path = public, pg_temp as $$
declare v_ing numeric; v_sub numeric := 0; v_porc numeric; s record;
begin
  if p_plato_id is null or p_nivel > 8 then return 0; end if;
  select coalesce(sum(pi.cantidad * coalesce(i.costo_por_unidad, 0)), 0) into v_ing
  from public.plato_ingredientes pi left join public.ingredientes_catalogo i on i.id = pi.ingrediente_id where pi.plato_id = p_plato_id;
  for s in select subreceta_id, cantidad from public.plato_subrecetas where plato_id = p_plato_id loop
    v_sub := v_sub + s.cantidad * public._fn_costo_porcion(s.subreceta_id, p_nivel + 1);
  end loop;
  select case when porciones_receta > 0 then porciones_receta else 1 end into v_porc from public.platos_catalogo where id = p_plato_id;
  return (v_ing + v_sub) / coalesce(v_porc, 1);
end; $$;
revoke execute on function public._fn_costo_porcion(uuid, int) from public, anon, authenticated;

-- Rentabilidad de un evento (réplica de calcularRentabilidad).
create or replace function public._fn_rentabilidad_evento(p_evento_id uuid)
returns jsonb language plpgsql stable security definer set search_path = public, pg_temp as $$
declare
  e record; v_platos numeric; v_personal_req numeric; v_menaje_req numeric; v_transp_req numeric; v_lugar numeric;
  v_cotizado numeric; v_suma numeric; v_no_desp numeric; v_consumos numeric; v_ventas numeric;
  v_alim_teo numeric; v_ajuste numeric := 0; v_personal numeric; v_sin_liquidar int; v_manuales numeric;
  v_transp numeric; v_transp_manual boolean; v_menaje_manual boolean; v_imprev numeric; v_costo numeric; c record; v_faltan int := 0; v_n_platos int;
begin
  select ev.*, co.id cot_id, co.total_cotizado into e
  from public.eventos ev left join public.cotizacion_versiones cv on cv.id = ev.cotizacion_version_id
  left join public.cotizaciones co on co.id = cv.cotizacion_id where ev.id = p_evento_id;
  if not found then return null; end if;

  select coalesce(sum(subtotal), 0), count(*) into v_platos, v_n_platos from public.evento_requerimiento_platos where evento_id = p_evento_id;
  select coalesce(sum(subtotal), 0) into v_personal_req from public.evento_requerimiento_personal where evento_id = p_evento_id;
  select coalesce(sum(subtotal), 0) into v_menaje_req from public.evento_requerimiento_menaje where evento_id = p_evento_id;
  select coalesce(sum(subtotal), 0) into v_transp_req from public.evento_requerimiento_transporte where evento_id = p_evento_id;
  select coalesce((select precio_referencia from public.cotizacion_lugares where cotizacion_id = e.cot_id order by es_seleccionado desc, orden limit 1), 0) into v_lugar;
  v_suma := v_platos + v_personal_req + v_menaje_req + v_transp_req + v_lugar;
  v_cotizado := case when coalesce(e.total_cotizado, 0) > 0 then e.total_cotizado else v_suma end;
  v_no_desp := coalesce((public.fn_reporte_facturacion_evento(p_evento_id)->>'menaje_no_despachado')::numeric, 0);
  select coalesce(sum(subtotal), 0) into v_consumos from public.evento_cargos_adicionales where evento_id = p_evento_id;
  v_ventas := v_cotizado - v_no_desp + v_consumos;

  select coalesce(sum(x.cantidad * public._fn_costo_porcion(x.plato_id)), 0) into v_alim_teo
  from (select plato_id, cantidad from public.evento_requerimiento_platos where evento_id = p_evento_id
        union all select plato_id, cantidad from public.evento_cargos_adicionales where evento_id = p_evento_id and plato_id is not null) x;
  select * into c from public._fn_costo_alimentos_core(p_evento_id) limit 1;
  if found and coalesce(c.insumos_con_compra, 0) > 0 then v_ajuste := coalesce(c.costo_real, 0) - coalesce(c.costo_teorico, 0); end if;

  select coalesce(sum(pago_calculado), 0), count(*) filter (where pago_calculado is null) into v_personal, v_sin_liquidar
  from public.evento_personal where evento_id = p_evento_id;
  select coalesce(sum(monto), 0), bool_or(categoria = 'Transporte y fletes' and monto > 0), bool_or(categoria = 'Alquiler de menaje' and monto > 0)
    into v_manuales, v_transp_manual, v_menaje_manual
  from public.evento_costos where evento_id = p_evento_id;
  v_transp := case when coalesce(v_transp_manual, false) then 0
                   else greatest(0, coalesce((public._fn_costo_transporte_core(p_evento_id)->>'costo')::numeric, 0)) end;

  v_imprev := (v_alim_teo + v_ajuste + v_personal + v_transp + v_manuales) * least(greatest(coalesce(e.imprevisto_pct, 0), 0), 100) / 100;
  v_costo := v_alim_teo + v_ajuste + v_personal + v_transp + v_manuales + v_imprev;

  if v_n_platos > 0 and v_alim_teo = 0 then v_faltan := v_faltan + 1; end if;
  if (v_personal_req > 0 and v_personal = 0 and v_sin_liquidar = 0) or v_sin_liquidar > 0 then v_faltan := v_faltan + 1; end if;
  if v_transp_req > 0 and not coalesce(v_transp_manual, false) and v_transp = 0 then v_faltan := v_faltan + 1; end if;
  if v_menaje_req > 0 and not coalesce(v_menaje_manual, false) then v_faltan := v_faltan + 1; end if;

  return jsonb_build_object('ventas', round(v_ventas), 'costo', round(v_costo), 'margen', round(v_ventas - v_costo),
    'margen_pct', case when v_ventas > 0 then round((v_ventas - v_costo) / v_ventas * 100, 1) end,
    'alimentos_teorico', round(v_alim_teo), 'ajuste_compras', round(v_ajuste), 'costos_faltantes', v_faltan);
end; $$;
revoke execute on function public._fn_rentabilidad_evento(uuid) from public, anon, authenticated;

insert into public.parametros (clave, valor, alcance, area, descripcion, unidad, valor_por_defecto)
select 'reporte_gerencia_destinatarios', '""'::jsonb, 'global', 'Finanzas',
       'Correos que reciben el reporte de gerencia del lunes 7 a. m., separados por coma (vacío = no se envía)', 'correos', '""'::jsonb
where not exists (select 1 from public.parametros where clave = 'reporte_gerencia_destinatarios' and alcance = 'global');

create table if not exists public.indicadores_semana (
  semana date primary key,               -- lunes de la semana
  datos jsonb not null,
  calculado_at timestamptz not null default now(),
  enviado_at timestamptz
);
alter table public.indicadores_semana enable row level security;
drop policy if exists leer on public.indicadores_semana;
create policy leer on public.indicadores_semana for select using (public.has_any_role('{admin,finanzas}'::public.user_role[]));

-- Calcula los indicadores de la semana que empieza en p_lunes.
create or replace function public._fn_calcular_indicadores(p_lunes date)
returns jsonb language plpgsql stable security definer set search_path = public, pg_temp as $$
declare
  v_dom date := p_lunes + 6; v_ini4 date := p_lunes - 21; v_hoy date := (now() at time zone 'America/Bogota')::date;
  v_ventas jsonb; v_margen jsonb; v_cartera jsonb; v_camiones jsonb; v_menaje jsonb; v_aprob jsonb; v_efic jsonb; v_alertas text[] := '{}';
  v_n_cam int; v_jornada numeric := public.fn_param_num('jornada_max_horas', 12);
begin
  -- 1 · ventas confirmadas: cotizaciones aceptadas en la semana.
  select jsonb_build_object('monto', coalesce(sum(total_cotizado), 0), 'cotizaciones', count(*)) into v_ventas
  from public.cotizaciones where aceptada_at is not null and (aceptada_at at time zone 'America/Bogota')::date between p_lunes and v_dom;

  -- 2 · margen real de los eventos cerrados (eventos de las últimas 4 semanas ya cerrados).
  with r as (
    select e.id, e.nombre_evento, public._fn_rentabilidad_evento(e.id) x from public.eventos e
    where e.fecha_evento between v_ini4 and v_dom and e.estado in ('cerrado_operativo', 'facturado', 'pagado')
  )
  select jsonb_build_object('eventos', count(*), 'ventas', coalesce(sum((x->>'ventas')::numeric), 0),
           'margen', coalesce(sum((x->>'margen')::numeric), 0),
           'pct', case when sum((x->>'ventas')::numeric) > 0 then round(sum((x->>'margen')::numeric) / sum((x->>'ventas')::numeric) * 100, 1) end,
           'bajo_umbral', coalesce(jsonb_agg(jsonb_build_object('evento', nombre_evento, 'pct', x->'margen_pct'))
                            filter (where (x->>'margen_pct')::numeric < 20), '[]'::jsonb))
    into v_margen from r;

  -- 3 · cartera vencida (foto de hoy).
  select jsonb_build_object('monto', coalesce(sum(saldo), 0), 'facturas', count(*), 'mas_de_30', coalesce(sum(saldo) filter (where dias_mora > 30), 0))
    into v_cartera from public.v_cartera_facturas where not anulada and saldo > 0 and dias_mora > 0;

  -- 4 · uso de camiones: horas de ruta de la flota propia / horas disponibles (camiones × 7 días × jornada).
  select count(*) into v_n_cam from public.vehiculos where activo and tipo = 'propio';
  select jsonb_build_object(
      'horas', coalesce(sum(horas) filter (where not es_apoyo), 0),
      'disponibles', v_n_cam * 7 * v_jornada,
      'pct', case when v_n_cam > 0 then round(coalesce(sum(horas) filter (where not es_apoyo), 0) / (v_n_cam * 7 * v_jornada) * 100, 1) end,
      'rutas', count(*) filter (where not es_apoyo), 'apoyos', count(*) filter (where es_apoyo))
    into v_camiones from public.rutas where fecha between p_lunes and v_dom and estado <> 'cancelada';

  -- 5 · menaje perdido y roto en los conteos de bodega de la semana (a costo de reposición).
  select jsonb_build_object(
      'perdido_valor', coalesce(sum(ci.perdidos * coalesce(m.costo_reposicion, 0)), 0), 'perdidos', coalesce(sum(ci.perdidos), 0),
      'roto_valor', coalesce(sum(ci.rotos * coalesce(m.costo_reposicion, 0)), 0), 'rotos', coalesce(sum(ci.rotos), 0))
    into v_menaje
  from public.bodega_conteos bc join public.bodega_conteo_items ci on ci.conteo_id = bc.id join public.menaje_catalogo m on m.id = ci.menaje_id
  where (coalesce(bc.contado_at, bc.created_at) at time zone 'America/Bogota')::date between p_lunes and v_dom;

  -- Aprobaciones pendientes con antigüedad.
  select coalesce(jsonb_agg(jsonb_build_object('tipo', tipo, 'motivo', motivo, 'dias', (v_hoy - (solicitado_at at time zone 'America/Bogota')::date))
           order by solicitado_at), '[]'::jsonb)
    into v_aprob from public.aprobaciones where estado = 'pendiente';

  -- F3.4.2 · eficiencia, últimas 4 semanas.
  select jsonb_build_object(
    'desde', v_ini4, 'hasta', v_dom,
    'costo_real_vs_teorico', (
      select jsonb_build_object('teorico', coalesce(sum(c.costo_teorico), 0), 'real', coalesce(sum(c.costo_real), 0), 'eventos', count(*))
      from public.eventos e cross join lateral public._fn_costo_alimentos_core(e.id) c
      where e.fecha_evento between v_ini4 and v_dom and e.estado not in ('tentativo', 'cancelado') and c.insumos_con_compra > 0),
    'compras_urgencia', (
      select jsonb_build_object('cantidad', coalesce(sum(n), 0), 'monto', coalesce(sum(monto), 0),
               'por_causa', coalesce(jsonb_object_agg(causa, n), '{}'::jsonb))
      from (select causa, count(*) n, sum(monto) monto from public.evento_compras_emergencia
            where (created_at at time zone 'America/Bogota')::date between v_ini4 and v_dom group by causa) x),
    'envios_urgentes', (
      select jsonb_build_object('cantidad', count(*), 'error_despacho', count(*) filter (where causa = 'error_despacho'),
               'pedido_cliente', count(*) filter (where causa = 'pedido_cliente'), 'otro', count(*) filter (where causa = 'otro'))
      from public.bodega_envios_urgentes where estado <> 'cancelado' and (created_at at time zone 'America/Bogota')::date between v_ini4 and v_dom),
    'horas_extra', (
      select jsonb_build_object(
        'cobradas', coalesce((select sum(ca.subtotal) from public.evento_cargos_adicionales ca join public.eventos e on e.id = ca.evento_id
                              where ca.tipo = 'hora_extra' and e.fecha_evento between v_ini4 and v_dom), 0),
        'pagadas', coalesce((select sum(ep.pago_extra) from public.evento_personal ep join public.eventos e on e.id = ep.evento_id
                             where e.fecha_evento between v_ini4 and v_dom), 0))),
    'cambios_tardios', (
      select jsonb_build_object('cantidad', count(*), 'eventos', count(distinct entidad_id),
               'aprobados', count(*) filter (where estado = 'aprobada'), 'rechazados', count(*) filter (where estado = 'rechazada'))
      from public.aprobaciones where tipo = 'cambio_tardio' and (solicitado_at at time zone 'America/Bogota')::date between v_ini4 and v_dom),
    'entregas', (
      select jsonb_build_object('total', count(*), 'a_tiempo', count(*) filter (where rp.llegada_real <= t.ventana_fin))
      from public.ruta_paradas rp join public.rutas ru on ru.id = rp.ruta_id join public.evento_tramos t on t.id = rp.tramo_id
      where rp.tipo in ('entrega_bodega', 'entrega_cocina', 'urgente') and rp.llegada_real is not null and ru.fecha between v_ini4 and v_dom),
    'apoyo', (
      select jsonb_build_object('rutas', count(*) filter (where es_apoyo), 'de', count(*), 'costo', coalesce(sum(costo) filter (where es_apoyo), 0),
               'sin_contratar', count(*) filter (where es_apoyo and apoyo_cxp_id is null and fecha <= v_hoy))
      from public.rutas where fecha between v_ini4 and v_dom and estado <> 'cancelada')
  ) into v_efic;

  -- Alertas.
  if (v_cartera->>'mas_de_30')::numeric > 0 then
    v_alertas := v_alertas || format('Cartera con más de 30 días de mora: $%s', replace(to_char((v_cartera->>'mas_de_30')::numeric, 'FM999,999,999,999'), ',', '.'));
  end if;
  if jsonb_array_length(v_margen->'bajo_umbral') > 0 then
    v_alertas := v_alertas || format('%s evento(s) cerrado(s) con margen bajo el 20 %%', jsonb_array_length(v_margen->'bajo_umbral'));
  end if;
  if exists (select 1 from jsonb_array_elements(v_aprob) a where (a->>'dias')::int >= 2) then
    v_alertas := v_alertas || format('%s aprobación(es) esperando 2 días o más', (select count(*) from jsonb_array_elements(v_aprob) a where (a->>'dias')::int >= 2));
  end if;
  if (v_camiones->>'pct')::numeric >= 90 then v_alertas := v_alertas || 'Camiones por encima del 90 % de uso'; end if;
  if (v_efic->'apoyo'->>'sin_contratar')::int > 0 then
    v_alertas := v_alertas || format('%s vehículo(s) de apoyo sin registrar la contratación', v_efic->'apoyo'->>'sin_contratar');
  end if;
  if (v_menaje->>'perdido_valor')::numeric > 0 then
    v_alertas := v_alertas || format('Menaje perdido en la semana: $%s', replace(to_char((v_menaje->>'perdido_valor')::numeric, 'FM999,999,999,999'), ',', '.'));
  end if;

  return jsonb_build_object('semana', p_lunes, 'hasta', v_dom,
    'ventas_confirmadas', v_ventas, 'margen_cerrados', v_margen, 'cartera_vencida', v_cartera,
    'uso_camiones', v_camiones, 'menaje_perdido', v_menaje, 'aprobaciones', v_aprob,
    'eficiencia', v_efic, 'alertas', to_jsonb(v_alertas));
end; $$;
revoke execute on function public._fn_calcular_indicadores(date) from public, anon, authenticated;

-- Refresca la semana actual y la anterior (cron cada hora).
create or replace function public._fn_refrescar_indicadores()
returns void language plpgsql security definer set search_path = public, pg_temp as $$
declare v_lunes date := date_trunc('week', (now() at time zone 'America/Bogota'))::date; s date;
begin
  foreach s in array array[v_lunes, v_lunes - 7] loop
    insert into public.indicadores_semana (semana, datos, calculado_at) values (s, public._fn_calcular_indicadores(s), now())
    on conflict (semana) do update set datos = excluded.datos, calculado_at = excluded.calculado_at;
  end loop;
end; $$;
revoke execute on function public._fn_refrescar_indicadores() from public, anon, authenticated;

-- Lo que lee el tablero: la semana pedida (si no está guardada, se calcula y se guarda) + la anterior para comparar.
create or replace function public.fn_indicadores_gerencia(p_lunes date, p_refrescar boolean default false)
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare v_lunes date := date_trunc('week', p_lunes)::date; s date; v jsonb := '{}'::jsonb;
begin
  if not public.has_any_role('{admin,finanzas}'::public.user_role[]) then
    raise exception 'Solo administración y finanzas ven el tablero de gerencia.' using errcode = '42501';
  end if;
  foreach s in array array[v_lunes, v_lunes - 7] loop
    if p_refrescar or not exists (select 1 from public.indicadores_semana where semana = s) then
      insert into public.indicadores_semana (semana, datos, calculado_at) values (s, public._fn_calcular_indicadores(s), now())
      on conflict (semana) do update set datos = excluded.datos, calculado_at = excluded.calculado_at;
    end if;
  end loop;
  select jsonb_build_object(
    'actual', (select datos || jsonb_build_object('calculado_at', calculado_at) from public.indicadores_semana where semana = v_lunes),
    'anterior', (select datos from public.indicadores_semana where semana = v_lunes - 7))
  into v;
  return v;
end; $$;
revoke execute on function public.fn_indicadores_gerencia(date, boolean) from public, anon;
grant execute on function public.fn_indicadores_gerencia(date, boolean) to authenticated;

-- F3.4.4 · lo que necesita el correo (lo llama la edge function con la service role).
create or replace function public.fn_reporte_gerencia_datos()
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare v_lunes date := date_trunc('week', (now() at time zone 'America/Bogota'))::date - 7;
begin
  perform public._fn_refrescar_indicadores();
  return jsonb_build_object(
    'semana', (select datos from public.indicadores_semana where semana = v_lunes),
    'destinatarios', (select valor #>> '{}' from public.parametros where clave = 'reporte_gerencia_destinatarios' and alcance = 'global'));
end; $$;
revoke execute on function public.fn_reporte_gerencia_datos() from public, anon, authenticated;
grant execute on function public.fn_reporte_gerencia_datos() to service_role;

create or replace function public.fn_marcar_reporte_gerencia()
returns void language sql security definer set search_path = public, pg_temp as $$
  update public.indicadores_semana set enviado_at = now()
  where semana = date_trunc('week', (now() at time zone 'America/Bogota'))::date - 7;
$$;
revoke execute on function public.fn_marcar_reporte_gerencia() from public, anon, authenticated;
grant execute on function public.fn_marcar_reporte_gerencia() to service_role;

create or replace function public.fn_disparar_reporte_gerencia()
returns void language plpgsql security definer set search_path = public, extensions, vault, pg_temp as $$
declare v_key text;
begin
  if coalesce((select trim(valor #>> '{}') from public.parametros where clave = 'reporte_gerencia_destinatarios' and alcance = 'global'), '') = '' then
    return;
  end if;
  select decrypted_secret into v_key from vault.decrypted_secrets where name = 'service_role_key';
  if v_key is null or v_key = 'PENDIENTE' then return; end if;
  perform net.http_post(
    url := 'https://xvvbxyjcieckbbdcuoge.supabase.co/functions/v1/reporte-gerencia',
    headers := jsonb_build_object('Content-Type', 'application/json', 'Authorization', 'Bearer ' || v_key),
    body := '{}'::jsonb, timeout_milliseconds := 60000);
end; $$;
revoke execute on function public.fn_disparar_reporte_gerencia() from public, anon, authenticated;

select cron.unschedule(jobid) from cron.job where jobname in ('refrescar-indicadores', 'reporte-gerencia');
select cron.schedule('refrescar-indicadores', '20 * * * *', 'select public._fn_refrescar_indicadores()');
select cron.schedule('reporte-gerencia', '0 12 * * 1', 'select public.fn_disparar_reporte_gerencia()');   -- lunes 7:00 Colombia

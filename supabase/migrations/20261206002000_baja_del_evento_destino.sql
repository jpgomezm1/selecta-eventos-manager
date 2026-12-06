-- Cuando el cliente baja invitados o platos y el evento ya tiene plan de pagos, quien pide el cambio
-- elige qué se hace con la diferencia (decisión de JP, 2026-12-06):
--   retener     · no se devuelve: se cobra lo acordado (como hasta hoy, pero ahora queda escrito).
--   descontar   · se descuenta de lo que falta por pagar de este evento.
--   saldo_favor · lo ya pagado de más pasa como pago a otro evento del mismo cliente.
--   devolver    · lo ya pagado de más se le devuelve: finanzas lo ve en el flujo de caja hasta marcarlo hecho.
-- En las tres últimas la baja queda como un cargo negativo (tipo baja_evento) para que la prefactura y el
-- margen den el precio nuevo, y las cuotas bajan de la última a la primera: primero lo que falta por pagar
-- y, si no alcanza, lo ya pagado.

alter table public.evento_cargos_adicionales drop constraint if exists evento_cargos_tipo_check;
alter table public.evento_cargos_adicionales add constraint evento_cargos_tipo_check
  check (tipo = any (array['plato', 'menaje', 'hora_extra', 'invitados', 'libre', 'cambio_tardio', 'cambio_evento', 'baja_evento']));
alter table public.evento_cargos_adicionales drop constraint if exists evento_cargos_adicionales_precio_unitario_check;
alter table public.evento_cargos_adicionales add constraint evento_cargos_adicionales_precio_unitario_check
  check (precio_unitario >= 0 or tipo = 'baja_evento');

create table if not exists public.evento_ajustes_baja (
  id uuid primary key default gen_random_uuid(),
  evento_id uuid not null references public.eventos(id) on delete cascade,
  destino text not null check (destino in ('retener', 'descontar', 'saldo_favor', 'devolver')),
  monto numeric not null,
  pagado_afectado numeric not null default 0,
  evento_destino_id uuid references public.eventos(id) on delete set null,
  estado text not null default 'aplicado' check (estado in ('aplicado', 'por_devolver', 'devuelto')),
  motivo text,
  creado_por uuid default auth.uid(),
  created_at timestamptz not null default now(),
  devuelto_at timestamptz,
  devuelto_por uuid
);
create index if not exists evento_ajustes_baja_evento_idx on public.evento_ajustes_baja(evento_id);
alter table public.evento_ajustes_baja enable row level security;
drop policy if exists leer on public.evento_ajustes_baja;
create policy leer on public.evento_ajustes_baja for select to authenticated
  using (public.has_any_role_ver('{admin,comercial,finanzas}'::public.user_role[]));

-- Datos para decidir: diferencia con IVA, lo pagado, lo que falta y otros eventos del cliente.
create or replace function public._fn_datos_baja(p_evento_id uuid, p_delta numeric)
 returns jsonb
 language plpgsql
 stable security definer
 set search_path to 'public', 'pg_temp'
as $function$
declare v_pre jsonb; v_dif numeric; v_cuotas numeric; v_pagado numeric; v_cli uuid;
begin
  v_pre := public.fn_reporte_facturacion_evento(p_evento_id)->'prefactura';
  v_dif := round(abs(p_delta) * case when coalesce(v_pre->>'modo_iva', 'sumado_indicado') in ('sumado_visible', 'sumado_indicado')
                                     then 1 + coalesce((v_pre->>'iva_pct')::numeric, 19) / 100 else 1 end);
  select coalesce(sum(q.monto), 0), coalesce(sum((select coalesce(sum(a.monto), 0) from public.factura_abonos a where a.cuota_id = q.id)), 0)
    into v_cuotas, v_pagado
  from public.evento_cuotas q where q.evento_id = p_evento_id and q.estado <> 'anulada';
  -- Lo que de verdad baja en las cuotas: no más de lo que sobra frente al total nuevo.
  v_dif := least(v_dif, greatest(v_cuotas - (coalesce((v_pre->>'total')::numeric, v_cuotas) - v_dif), 0));
  select co.cliente_id into v_cli from public.eventos e
  join public.cotizacion_versiones cv on cv.id = e.cotizacion_version_id
  join public.cotizaciones co on co.id = cv.cotizacion_id where e.id = p_evento_id;
  return jsonb_build_object(
    'tiene_cuotas', v_cuotas > 0,
    'diferencia', v_dif,
    'pagado', v_pagado,
    'por_pagar', greatest(v_cuotas - v_pagado, 0),
    'pagado_de_mas', greatest(v_dif - greatest(v_cuotas - v_pagado, 0), 0),
    'facturado', exists (select 1 from public.facturas_venta f where f.evento_id = p_evento_id and not f.anulada),
    'eventos_destino', coalesce((
      select jsonb_agg(jsonb_build_object('id', x.id, 'nombre', x.nombre_evento, 'fecha', x.fecha_evento, 'por_pagar', x.por_pagar)
                       order by x.fecha_evento)
      from (select e2.id, e2.nombre_evento, e2.fecha_evento,
                   (select coalesce(sum(q.monto - (select coalesce(sum(a.monto), 0) from public.factura_abonos a where a.cuota_id = q.id)), 0)
                    from public.evento_cuotas q where q.evento_id = e2.id and q.estado in ('pendiente', 'vencida')) por_pagar
            from public.eventos e2
            join public.cotizacion_versiones cv on cv.id = e2.cotizacion_version_id
            join public.cotizaciones co on co.id = cv.cotizacion_id
            where v_cli is not null and co.cliente_id = v_cli and e2.id <> p_evento_id and e2.estado::text <> 'cancelado') x
      where x.por_pagar > 0), '[]'::jsonb));
end;
$function$;
revoke execute on function public._fn_datos_baja(uuid, numeric) from public, anon, authenticated;

create or replace function public.fn_opciones_baja_evento(p_evento_id uuid, p_delta numeric)
 returns jsonb
 language plpgsql
 stable security definer
 set search_path to 'public', 'pg_temp'
as $function$
begin
  if not public.has_any_role('{admin,comercial}'::public.user_role[]) then
    raise exception 'Solo comercial o administración cambian un evento.' using errcode = '42501';
  end if;
  return public._fn_datos_baja(p_evento_id, p_delta);
end;
$function$;
revoke execute on function public.fn_opciones_baja_evento(uuid, numeric) from public, anon;
grant execute on function public.fn_opciones_baja_evento(uuid, numeric) to authenticated;

-- Valida que la opción elegida se pueda aplicar. Devuelve los datos de la baja.
create or replace function public._fn_validar_baja(p_evento_id uuid, p_delta numeric, p_destino text, p_evento_destino uuid)
 returns jsonb
 language plpgsql
 stable security definer
 set search_path to 'public', 'pg_temp'
as $function$
declare d jsonb; v_x numeric; v_dest numeric;
begin
  d := public._fn_datos_baja(p_evento_id, p_delta);
  if not (d->>'tiene_cuotas')::boolean then return d; end if;
  if p_destino is null or p_destino not in ('retener', 'descontar', 'saldo_favor', 'devolver') then
    raise exception 'El evento baja de precio: elige qué se hace con la diferencia.' using errcode = '22023';
  end if;
  v_x := (d->>'pagado_de_mas')::numeric;
  if p_destino = 'descontar' and v_x >= 1 then
    raise exception 'Lo que falta por pagar (%) no alcanza para descontar toda la diferencia (%). Elige saldo a favor o devolver.',
      '$' || replace(to_char((d->>'por_pagar')::numeric, 'FM999,999,999,990'), ',', '.'),
      '$' || replace(to_char((d->>'diferencia')::numeric, 'FM999,999,999,990'), ',', '.') using errcode = '22023';
  end if;
  if p_destino = 'saldo_favor' and v_x >= 1 then
    select (x->>'por_pagar')::numeric into v_dest from jsonb_array_elements(d->'eventos_destino') x where (x->>'id')::uuid = p_evento_destino;
    if v_dest is null then
      raise exception 'Elige otro evento del mismo cliente con saldo por pagar.' using errcode = '22023';
    end if;
    if v_dest + 0.5 < v_x then
      raise exception 'Ese evento solo tiene % por pagar y hay que pasar %.',
        '$' || replace(to_char(v_dest, 'FM999,999,999,990'), ',', '.'),
        '$' || replace(to_char(v_x, 'FM999,999,999,990'), ',', '.') using errcode = '22023';
    end if;
  end if;
  return d;
end;
$function$;
revoke execute on function public._fn_validar_baja(uuid, numeric, text, uuid) from public, anon, authenticated;

-- Pasa p_monto de un pago a las cuotas por pagar de otro evento (partiéndolo si hace falta).
create or replace function public._fn_mover_abono(p_abono_id uuid, p_monto numeric, p_evento_destino uuid)
 returns void
 language plpgsql
 security definer
 set search_path to 'public', 'pg_temp'
as $function$
declare ab record; t record; v_left numeric := p_monto; v_pieza numeric; v_grupo uuid; v_saldo numeric; v_actual numeric;
begin
  select * into ab from public.factura_abonos where id = p_abono_id for update;
  if ab.factura_id is not null then
    raise exception 'Parte de lo pagado ya está en una factura de venta: finanzas debe hacer la nota crédito antes de pasarlo a otro evento.' using errcode = '22023';
  end if;
  v_grupo := coalesce(ab.pago_grupo, gen_random_uuid());
  for t in select q.id, q.monto - (select coalesce(sum(a.monto), 0) from public.factura_abonos a where a.cuota_id = q.id) saldo
           from public.evento_cuotas q where q.evento_id = p_evento_destino and q.estado in ('pendiente', 'vencida')
           order by q.fecha_limite, q.created_at loop
    exit when v_left < 0.5;
    v_saldo := t.saldo;
    continue when v_saldo < 0.5;
    v_pieza := least(v_left, v_saldo);
    select monto into v_actual from public.factura_abonos where id = p_abono_id;
    if v_pieza >= v_actual - 0.5 then
      update public.factura_abonos set cuota_id = t.id, pago_grupo = v_grupo,
             notas = trim(coalesce(notas, '') || ' (pasado de otro evento por baja)') where id = p_abono_id;
    else
      update public.factura_abonos set monto = monto - v_pieza, pago_grupo = v_grupo where id = p_abono_id;
      insert into public.factura_abonos (cuota_id, fecha, monto, metodo, referencia, soporte_url, registrado_por, notas,
                                         tipo, certificado_path, pago_grupo, base, tarifa)
      values (t.id, ab.fecha, v_pieza, ab.metodo, ab.referencia, ab.soporte_url, ab.registrado_por,
              trim(coalesce(ab.notas, '') || ' (pasado de otro evento por baja)'), ab.tipo, ab.certificado_path, v_grupo, ab.base, ab.tarifa);
    end if;
    v_left := v_left - v_pieza;
  end loop;
  if v_left >= 0.5 then
    raise exception 'El evento destino no tiene saldo suficiente por pagar.' using errcode = '22023';
  end if;
end;
$function$;
revoke execute on function public._fn_mover_abono(uuid, numeric, uuid) from public, anon, authenticated;

create or replace function public._fn_aplicar_baja_evento(p_evento_id uuid, p_delta numeric, p_destino text, p_evento_destino uuid, p_motivo text)
 returns void
 language plpgsql
 security definer
 set search_path to 'public', 'pg_temp'
as $function$
declare d jsonb; v_antes numeric; v_despues numeric; v_cuotas numeric; v_r numeric; v_rest numeric; v_x numeric := 0;
        c record; ab record; v_quita numeric; v_m numeric; v_nombre text; v_dest_nombre text; v_txt text; v_fmt text;
begin
  d := public._fn_validar_baja(p_evento_id, p_delta, p_destino, p_evento_destino);
  if not (d->>'tiene_cuotas')::boolean then return; end if;
  select nombre_evento into v_nombre from public.eventos where id = p_evento_id;

  if p_destino = 'retener' then
    insert into public.evento_ajustes_baja (evento_id, destino, monto, motivo)
    values (p_evento_id, 'retener', (d->>'diferencia')::numeric, p_motivo);
    return;
  end if;

  v_antes := coalesce((public.fn_reporte_facturacion_evento(p_evento_id)->'prefactura'->>'total')::numeric, 0);
  insert into public.evento_cargos_adicionales (evento_id, tipo, concepto, cantidad, precio_unitario, notas)
  values (p_evento_id, 'baja_evento', 'Baja del evento: ' || coalesce(p_motivo, 'ajuste del cliente'), 1, -abs(p_delta),
          'Generado al aplicar el cambio del evento');
  v_despues := coalesce((public.fn_reporte_facturacion_evento(p_evento_id)->'prefactura'->>'total')::numeric, 0);
  select coalesce(sum(monto), 0) into v_cuotas from public.evento_cuotas where evento_id = p_evento_id and estado <> 'anulada';
  v_r := least(round(v_antes - v_despues), greatest(round(v_cuotas - v_despues), 0));
  v_rest := v_r;

  -- 1. Lo que falta por pagar, de la última cuota a la primera.
  for c in select q.id, q.monto, (select coalesce(sum(a.monto), 0) from public.factura_abonos a where a.cuota_id = q.id) pagado
           from public.evento_cuotas q where q.evento_id = p_evento_id and q.estado <> 'anulada'
           order by q.fecha_limite desc, q.created_at desc loop
    exit when v_rest < 0.5;
    v_quita := least(c.monto - c.pagado, v_rest);
    continue when v_quita < 0.5;
    if c.pagado < 0.5 and v_quita >= c.monto - 0.5 then
      update public.evento_cuotas set estado = 'anulada' where id = c.id;
    else
      update public.evento_cuotas set monto = monto - v_quita where id = c.id;
    end if;
    v_rest := v_rest - v_quita;
  end loop;

  -- 2. Lo ya pagado de más (saldo a favor o devolución).
  v_x := greatest(v_rest, 0);
  if v_x >= 0.5 then
    if p_destino = 'descontar' then
      raise exception 'Lo que falta por pagar no alcanza para descontar toda la diferencia. Elige saldo a favor o devolver.' using errcode = '22023';
    end if;
    for c in select q.id, q.monto from public.evento_cuotas q
             where q.evento_id = p_evento_id and q.estado <> 'anulada' and q.monto > 0
             order by q.fecha_limite desc, q.created_at desc loop
      exit when v_rest < 0.5;
      v_quita := least(c.monto, v_rest);
      update public.evento_cuotas set monto = monto - v_quita where id = c.id;
      if p_destino = 'saldo_favor' then
        v_m := v_quita;
        for ab in select id, monto from public.factura_abonos where cuota_id = c.id order by fecha desc, created_at desc loop
          exit when v_m < 0.5;
          perform public._fn_mover_abono(ab.id, least(ab.monto, v_m), p_evento_destino);
          v_m := v_m - least(ab.monto, v_m);
        end loop;
      end if;
      v_rest := v_rest - v_quita;
    end loop;
  end if;

  -- Estado de las cuotas tocadas.
  update public.evento_cuotas q set estado = case
      when coalesce((select sum(monto) from public.factura_abonos a where a.cuota_id = q.id), 0) >= q.monto - 0.5 then 'pagada'
      when q.fecha_limite < current_date then 'vencida' else 'pendiente' end
  where q.evento_id in (p_evento_id, p_evento_destino) and q.estado <> 'anulada';

  insert into public.evento_ajustes_baja (evento_id, destino, monto, pagado_afectado, evento_destino_id, estado, motivo)
  values (p_evento_id, p_destino, v_r, v_x, case when p_destino = 'saldo_favor' and v_x >= 0.5 then p_evento_destino end,
          case when p_destino = 'devolver' and v_x >= 0.5 then 'por_devolver' else 'aplicado' end, p_motivo);

  select nombre_evento into v_dest_nombre from public.eventos where id = p_evento_destino;
  v_fmt := '$' || replace(to_char(v_x, 'FM999,999,999,990'), ',', '.');
  v_txt := format('%s bajó %s.', v_nombre, '$' || replace(to_char(v_r, 'FM999,999,999,990'), ',', '.'))
    || case
         when v_x < 0.5 then ' Se descontó de lo que faltaba por pagar.'
         when p_destino = 'saldo_favor' then format(' %s ya pagados pasaron como pago a %s.', v_fmt, v_dest_nombre)
         else format(' Hay que devolverle %s al cliente: márcalo en el plan de pagos cuando se haga.', v_fmt) end
    || case when (d->>'facturado')::boolean then ' El evento ya tiene factura: hay que hacer la nota crédito.' else '' end;
  perform public._fn_avisar_roles(array['finanzas', 'admin'],
    case when p_destino = 'devolver' and v_x >= 0.5 then 'Devolución pendiente a un cliente' else 'Un evento bajó de precio' end,
    v_txt, '/eventos/' || p_evento_id);
end;
$function$;
revoke execute on function public._fn_aplicar_baja_evento(uuid, numeric, text, uuid, text) from public, anon, authenticated;

create or replace function public.fn_marcar_devolucion(p_ajuste_id uuid)
 returns void
 language plpgsql
 security definer
 set search_path to 'public', 'pg_temp'
as $function$
begin
  if not public.has_any_role('{admin,finanzas}'::public.user_role[]) then
    raise exception 'Solo finanzas marca una devolución como hecha.' using errcode = '42501';
  end if;
  update public.evento_ajustes_baja set estado = 'devuelto', devuelto_at = now(), devuelto_por = auth.uid()
  where id = p_ajuste_id and estado = 'por_devolver';
  if not found then raise exception 'Esa devolución no está pendiente.' using errcode = '22023'; end if;
end;
$function$;
revoke execute on function public.fn_marcar_devolucion(uuid) from public, anon;
grant execute on function public.fn_marcar_devolucion(uuid) to authenticated;

do $$
declare d text; n text;
begin
  -- Aplicar: si baja, decide con la opción que viene en el cambio.
  d := pg_get_functiondef('public.fn_aplicar_cambio_evento(uuid, jsonb, text)'::regprocedure);
  n := replace(d,
$q$            'Generado al aplicar el cambio del evento');
  end if;$q$,
$q$            'Generado al aplicar el cambio del evento');
  elsif (v_imp->>'delta_precio')::numeric < 0 then
    perform public._fn_aplicar_baja_evento(p_evento_id, (v_imp->>'delta_precio')::numeric, p_cambio->>'destino_diferencia',
                                           nullif(p_cambio->>'evento_destino_id', '')::uuid, p_motivo);
  end if;$q$);
  if n = d then raise exception 'No se aplicó el cambio en fn_aplicar_cambio_evento'; end if;
  execute n;

  -- Pedir: valida la opción antes de aplicar o mandar a aprobación, y la muestra en el impacto.
  d := pg_get_functiondef('public.fn_solicitar_cambio_evento(uuid, jsonb, text)'::regprocedure);
  n := replace(d,
$q$  if e.estado in ('tentativo', 'confirmado') then$q$,
$q$  v_imp := public.fn_impacto_cambio_evento(p_evento_id, p_cambio);
  if (v_imp->>'delta_precio')::numeric < 0 then
    perform public._fn_validar_baja(p_evento_id, (v_imp->>'delta_precio')::numeric, p_cambio->>'destino_diferencia',
                                    nullif(p_cambio->>'evento_destino_id', '')::uuid);
  end if;
  if e.estado in ('tentativo', 'confirmado') then$q$);
  n := replace(n, $q$declare
  e record;
begin$q$, $q$declare
  e record;
  v_imp jsonb;
begin$q$);
  n := replace(n,
$q$    perform public.fn_solicitar_aprobacion('cambio_tardio', 'evento', p_evento_id, p_motivo, p_cambio,
                                          public.fn_impacto_cambio_evento(p_evento_id, p_cambio));$q$,
$q$    perform public.fn_solicitar_aprobacion('cambio_tardio', 'evento', p_evento_id, p_motivo, p_cambio,
      v_imp || case p_cambio->>'destino_diferencia'
                 when 'retener' then '{"diferencia": "No se devuelve"}'::jsonb
                 when 'descontar' then '{"diferencia": "Se descuenta de lo que falta por pagar"}'::jsonb
                 when 'saldo_favor' then jsonb_build_object('diferencia', 'Saldo a favor en '
                   || coalesce((select nombre_evento from public.eventos where id = nullif(p_cambio->>'evento_destino_id', '')::uuid), 'otro evento'))
                 when 'devolver' then '{"diferencia": "Se le devuelve al cliente"}'::jsonb
                 else '{}'::jsonb end);$q$);
  if position('_fn_validar_baja' in n) = 0 or position('v_imp jsonb;' in n) = 0 or position('No se devuelve' in n) = 0 then
    raise exception 'No se aplicó el cambio en fn_solicitar_cambio_evento';
  end if;
  execute n;

  -- Flujo de caja: devoluciones por hacer.
  d := pg_get_functiondef('public.fn_flujo_caja()'::regprocedure);
  n := replace(d,
$q$  ), todos as (
    select * from cuotas where monto > 0$q$,
$q$  ), devoluciones as (
    select 'pago' tipo, 'devolucion' fuente, v_hoy fecha, j.created_at::date vence, j.pagado_afectado monto,
           concat_ws(' · ', 'Devolución al cliente', e.nombre_evento) descripcion,
           coalesce(e.empresa_emisora_id, co.empresa_emisora_id) empresa_id
    from public.evento_ajustes_baja j join public.eventos e on e.id = j.evento_id
    left join public.cotizacion_versiones cv on cv.id = e.cotizacion_version_id
    left join public.cotizaciones co on co.id = cv.cotizacion_id
    where j.estado = 'por_devolver'
  ), todos as (
    select * from cuotas where monto > 0 union all select * from devoluciones$q$);
  if n = d then raise exception 'No se aplicó el cambio en fn_flujo_caja'; end if;
  execute n;
end $$;

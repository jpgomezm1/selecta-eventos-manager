-- Cuando el cliente sube invitados o platos, quien pide el cambio elige cómo se cobra la diferencia
-- (decisión de JP, 2026-12-06):
--   cierre       · se cobra al cierre (como hasta hoy; es la opción por defecto).
--   sumar_cuota  · se suma a la próxima cuota pendiente (sin factura).
--   cuota_aparte · cuota nueva que vence saldo_dias_antes (3) días antes del evento.
--   cortesia     · no se cobra: no hay cargo; en el margen sale como descuento.
-- La decisión queda en evento_ajustes_baja (ahora guarda subidas y bajas; columna sentido).

alter table public.evento_ajustes_baja add column if not exists sentido text not null default 'baja'
  check (sentido in ('baja', 'alza'));
alter table public.evento_ajustes_baja drop constraint if exists evento_ajustes_baja_destino_check;
alter table public.evento_ajustes_baja add constraint evento_ajustes_baja_destino_check
  check (destino in ('retener', 'descontar', 'saldo_favor', 'devolver', 'cierre', 'sumar_cuota', 'cuota_aparte', 'cortesia'));
comment on table public.evento_ajustes_baja is
  'Qué se decidió con la diferencia de precio cuando un evento cambia: bajas (retener, descontar, saldo_favor, devolver) y subidas (cierre, sumar_cuota, cuota_aparte, cortesia).';

-- Diferencia con IVA según el modo de la prefactura.
create or replace function public._fn_con_iva_evento(p_evento_id uuid, p_valor numeric)
 returns numeric language plpgsql stable security definer set search_path to 'public', 'pg_temp'
as $function$
declare v_pre jsonb;
begin
  v_pre := public.fn_reporte_facturacion_evento(p_evento_id)->'prefactura';
  return round(p_valor * case when coalesce(v_pre->>'modo_iva', 'sumado_indicado') in ('sumado_visible', 'sumado_indicado')
                              then 1 + coalesce((v_pre->>'iva_pct')::numeric, 19) / 100 else 1 end);
end;
$function$;
revoke execute on function public._fn_con_iva_evento(uuid, numeric) from public, anon, authenticated;

create or replace function public._fn_proxima_cuota_evento(p_evento_id uuid)
 returns uuid language sql stable security definer set search_path to 'public', 'pg_temp'
as $function$
  select id from public.evento_cuotas
  where evento_id = p_evento_id and tipo <> 'cierre' and estado in ('pendiente', 'vencida') and factura_id is null
  order by fecha_limite, created_at limit 1;
$function$;
revoke execute on function public._fn_proxima_cuota_evento(uuid) from public, anon, authenticated;

create or replace function public.fn_opciones_alza_evento(p_evento_id uuid, p_delta numeric)
 returns jsonb language plpgsql stable security definer set search_path to 'public', 'pg_temp'
as $function$
declare v_q uuid; q record; v_fecha date;
begin
  if not public.has_any_role('{admin,comercial}'::public.user_role[]) then
    raise exception 'Solo comercial o administración cambian un evento.' using errcode = '42501';
  end if;
  v_q := public._fn_proxima_cuota_evento(p_evento_id);
  select tipo, fecha_limite, monto into q from public.evento_cuotas where id = v_q;
  select greatest(fecha_evento - coalesce((public.get_parametro('saldo_dias_antes'))::int, 3), current_date)
    into v_fecha from public.eventos where id = p_evento_id;
  return jsonb_build_object(
    'diferencia', public._fn_con_iva_evento(p_evento_id, abs(p_delta)),
    'tiene_cuotas', exists (select 1 from public.evento_cuotas where evento_id = p_evento_id and estado <> 'anulada'),
    'proxima_cuota', case when v_q is null then null
                          else jsonb_build_object('tipo', q.tipo, 'fecha', q.fecha_limite, 'monto', q.monto) end,
    'fecha_cuota_aparte', v_fecha);
end;
$function$;
revoke execute on function public.fn_opciones_alza_evento(uuid, numeric) from public, anon;
grant execute on function public.fn_opciones_alza_evento(uuid, numeric) to authenticated;

create or replace function public._fn_validar_alza(p_evento_id uuid, p_destino text)
 returns void language plpgsql stable security definer set search_path to 'public', 'pg_temp'
as $function$
begin
  if coalesce(p_destino, 'cierre') not in ('cierre', 'sumar_cuota', 'cuota_aparte', 'cortesia') then
    raise exception 'El evento sube de precio: elige cómo se cobra la diferencia.' using errcode = '22023';
  end if;
  if p_destino = 'sumar_cuota' and public._fn_proxima_cuota_evento(p_evento_id) is null then
    raise exception 'No hay una cuota pendiente sin factura: elige cobrarlo al cierre o en una cuota aparte.' using errcode = '22023';
  end if;
  if p_destino in ('sumar_cuota', 'cuota_aparte')
     and not exists (select 1 from public.evento_cuotas where evento_id = p_evento_id and estado <> 'anulada') then
    raise exception 'El evento no tiene plan de pagos: la diferencia se cobra al cierre.' using errcode = '22023';
  end if;
end;
$function$;
revoke execute on function public._fn_validar_alza(uuid, text) from public, anon, authenticated;

create or replace function public._fn_aplicar_alza_evento(p_evento_id uuid, p_delta numeric, p_destino text, p_motivo text, p_tardio boolean)
 returns void language plpgsql security definer set search_path to 'public', 'pg_temp'
as $function$
declare v_destino text := coalesce(nullif(p_destino, ''), 'cierre'); v_antes numeric; v_dif numeric; v_q uuid;
        v_fecha date; e record; v_fmt text; v_txt text;
begin
  perform public._fn_validar_alza(p_evento_id, v_destino);
  select nombre_evento, fecha_evento into e from public.eventos where id = p_evento_id;

  if v_destino = 'cortesia' then
    v_dif := public._fn_con_iva_evento(p_evento_id, p_delta);
  else
    v_antes := coalesce((public.fn_reporte_facturacion_evento(p_evento_id)->'prefactura'->>'total')::numeric, 0);
    insert into public.evento_cargos_adicionales (evento_id, tipo, concepto, cantidad, precio_unitario, notas)
    values (p_evento_id,
            case when p_tardio then 'cambio_tardio' else 'cambio_evento' end,
            case when p_tardio then 'Cambio tardío: ' else 'Cambio del evento: ' end || coalesce(p_motivo, 'ajuste del cliente'),
            1, p_delta, 'Generado al aplicar el cambio del evento');
    v_dif := round(coalesce((public.fn_reporte_facturacion_evento(p_evento_id)->'prefactura'->>'total')::numeric, 0) - v_antes);
  end if;

  if v_destino = 'sumar_cuota' then
    v_q := public._fn_proxima_cuota_evento(p_evento_id);
    update public.evento_cuotas set monto = monto + v_dif, estado = case when estado = 'pagada' then 'pendiente' else estado end
    where id = v_q;
    perform public._fn_cuota_cierre(p_evento_id);
  elsif v_destino = 'cuota_aparte' then
    v_fecha := greatest(e.fecha_evento - coalesce((public.get_parametro('saldo_dias_antes'))::int, 3), current_date);
    insert into public.evento_cuotas (evento_id, tipo, monto, fecha_limite) values (p_evento_id, 'cuota', v_dif, v_fecha);
    perform public._fn_cuota_cierre(p_evento_id);
  end if;

  insert into public.evento_ajustes_baja (evento_id, sentido, destino, monto, motivo)
  values (p_evento_id, 'alza', v_destino, v_dif, p_motivo);

  if v_destino <> 'cierre' then
    v_fmt := '$' || replace(to_char(v_dif, 'FM999,999,999,990'), ',', '.');
    v_txt := format('%s subió %s. ', e.nombre_evento, v_fmt) || case v_destino
      when 'sumar_cuota' then 'Se sumó a la próxima cuota pendiente.'
      when 'cuota_aparte' then format('Se cobra en una cuota aparte que vence el %s.', to_char(v_fecha, 'DD/MM/YYYY'))
      else 'Es cortesía: no se le cobra al cliente.' end;
    perform public._fn_avisar_roles(array['finanzas', 'admin'],
      case when v_destino = 'cortesia' then 'Cortesía en un evento' else 'Cambió el plan de pagos de un evento' end,
      v_txt, '/eventos/' || p_evento_id);
  end if;
end;
$function$;
revoke execute on function public._fn_aplicar_alza_evento(uuid, numeric, text, text, boolean) from public, anon, authenticated;

do $$
declare d text; n text;
begin
  d := pg_get_functiondef('public.fn_aplicar_cambio_evento(uuid, jsonb, text)'::regprocedure);
  n := replace(d,
$q$  if (v_imp->>'delta_precio')::numeric > 0 then
    insert into public.evento_cargos_adicionales (evento_id, tipo, concepto, cantidad, precio_unitario, notas)
    values (p_evento_id,
            case when v_tardio then 'cambio_tardio' else 'cambio_evento' end,
            case when v_tardio then 'Cambio tardío: ' else 'Cambio del evento: ' end || coalesce(p_motivo, 'ajuste del cliente'),
            1, (v_imp->>'delta_precio')::numeric,
            'Generado al aplicar el cambio del evento');
  elsif$q$,
$q$  if (v_imp->>'delta_precio')::numeric > 0 then
    perform public._fn_aplicar_alza_evento(p_evento_id, (v_imp->>'delta_precio')::numeric, p_cambio->>'destino_diferencia',
                                           p_motivo, v_tardio);
  elsif$q$);
  if n = d then raise exception 'No se aplicó el cambio en fn_aplicar_cambio_evento'; end if;
  execute n;

  d := pg_get_functiondef('public.fn_solicitar_cambio_evento(uuid, jsonb, text)'::regprocedure);
  n := replace(d,
$q$                                    nullif(p_cambio->>'evento_destino_id', '')::uuid);
  end if;$q$,
$q$                                    nullif(p_cambio->>'evento_destino_id', '')::uuid);
  elsif (v_imp->>'delta_precio')::numeric > 0 then
    perform public._fn_validar_alza(p_evento_id, nullif(p_cambio->>'destino_diferencia', ''));
  end if;$q$);
  n := replace(n,
$q$                 when 'devolver' then '{"diferencia": "Se le devuelve al cliente"}'::jsonb$q$,
$q$                 when 'devolver' then '{"diferencia": "Se le devuelve al cliente"}'::jsonb
                 when 'cierre' then '{"diferencia": "Se cobra al cierre"}'::jsonb
                 when 'sumar_cuota' then '{"diferencia": "Se suma a la próxima cuota pendiente"}'::jsonb
                 when 'cuota_aparte' then '{"diferencia": "Se cobra en una cuota aparte antes del evento"}'::jsonb
                 when 'cortesia' then '{"diferencia": "Cortesía: no se cobra"}'::jsonb$q$);
  if position('_fn_validar_alza' in n) = 0 or position('Cortesía: no se cobra' in n) = 0 then
    raise exception 'No se aplicó el cambio en fn_solicitar_cambio_evento';
  end if;
  execute n;
end $$;

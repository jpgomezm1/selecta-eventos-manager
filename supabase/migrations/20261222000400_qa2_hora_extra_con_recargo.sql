-- QA2 hallazgo 5: la hora extra se le cobraba al cliente a tarifa plana aunque
-- cayera de noche, domingo o festivo (al personal sí se le paga el recargo).
-- Se cobra con la misma regla de la cotización (recargos_reglas por modalidad),
-- sobre la ventana real de la hora extra: del fin cotizado del turno hasta la salida.

create or replace function public._fn_recargo_horas_extra(p_ini timestamptz, p_horas numeric, p_modalidad text, p_precio numeric)
returns numeric language plpgsql stable security definer set search_path to 'public', 'pg_temp' as $$
declare h record; regla record; v_h numeric; v_total numeric := 0;
begin
  if p_ini is null or coalesce(p_horas, 0) <= 0 or coalesce(p_precio, 0) <= 0 then return 0; end if;
  select * into h from public.fn_horas_recargo(p_ini, p_ini + make_interval(secs => p_horas * 3600));
  for regla in select * from public.recargos_reglas where modalidad_cobro = p_modalidad and activo loop
    v_h := case regla.tipo when 'nocturno' then h.nocturnas when 'dominical' then h.dominicales else h.festivas end;
    if v_h > 0 then v_total := v_total + round(v_h * p_precio * regla.pct / 100); end if;
  end loop;
  return v_total;
end $$;
revoke execute on function public._fn_recargo_horas_extra(timestamptz, numeric, text, numeric) from public, anon, authenticated;

do $mig$
declare d text; n text;
begin
  d := pg_get_functiondef('public.fn_aplicar_horas_extra'::regproc);
  n := replace(d, 'select cupo_id, personal_costo_id, max(cargo) cargo, sum(horas_extra) horas, max(precio_hora_cliente) precio
    from _hx where cupo_id is not null group by cupo_id, personal_costo_id',
'select x.cupo_id, x.personal_costo_id, max(x.cargo) cargo, sum(x.horas_extra) horas, max(x.precio_hora_cliente) precio,
           sum(public._fn_recargo_horas_extra(x.fin_cotizado, x.horas_extra, pcc.modalidad_cobro, x.precio_hora_cliente)) recargo
    from _hx x left join public.personal_costos_catalogo pcc on pcc.id = x.personal_costo_id
    where x.cupo_id is not null group by x.cupo_id, x.personal_costo_id');
  n := replace(n, 'values (p_evento_id, ''hora_extra'', r.personal_costo_id, r.cupo_id, ''Hora extra · '' || r.cargo, r.horas, r.precio,
                ''Calculado con la salida real del personal'');',
'values (p_evento_id, ''hora_extra'', r.personal_costo_id, r.cupo_id, ''Hora extra · '' || r.cargo, r.horas,
                round(r.precio + coalesce(r.recargo, 0) / r.horas),
                ''Calculado con la salida real del personal'' || case when coalesce(r.recargo, 0) > 0
                  then format('' · incluye recargo de ley de $%s (nocturno, dominical o festivo)'', replace(to_char(r.recargo, ''FM999,999,999,990''), '','', ''.'')) else '''' end);');
  n := replace(n, 'update public.evento_cargos_adicionales set cantidad = r.horas, precio_unitario = r.precio where id = v_id;',
'update public.evento_cargos_adicionales set cantidad = r.horas, precio_unitario = round(r.precio + coalesce(r.recargo, 0) / r.horas),
               notas = ''Calculado con la salida real del personal'' || case when coalesce(r.recargo, 0) > 0
                 then format('' · incluye recargo de ley de $%s (nocturno, dominical o festivo)'', replace(to_char(r.recargo, ''FM999,999,999,990''), '','', ''.'')) else '''' end
        where id = v_id;');
  n := replace(n, 'v_total := v_total + r.horas * r.precio;', 'v_total := v_total + r.horas * round(r.precio + coalesce(r.recargo, 0) / r.horas);');
  if n = d or n not like '%_fn_recargo_horas_extra%' or n not like '%round(r.precio + coalesce(r.recargo, 0) / r.horas),%' or n not like '%v_total := v_total + r.horas * round%' then
    raise exception 'fn_aplicar_horas_extra: no se aplicaron los reemplazos';
  end if;
  execute n;
end $mig$;

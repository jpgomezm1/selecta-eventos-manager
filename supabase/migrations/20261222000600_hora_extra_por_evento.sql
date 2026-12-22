-- Decisión de JP (22-dic, QA2 hallazgo 5): la hora extra de los cargos que se
-- cobran por evento (capitán, montaje, desmontaje…) se le cobra al cliente a
-- tarifa ÷ 9 h, como las jornadas, más el recargo de ley si cae de noche,
-- domingo o festivo (con las reglas del personal por hora: por_evento no tiene
-- reglas propias y no se le crean para no tocar la nómina).
-- Solo cambia el precio al cliente (fn_precio_hora_extra lo usan consumos y
-- horas extra); lo que se le paga a la persona sigue igual.

create or replace function public.fn_precio_hora_extra(p_cargo_id uuid)
returns numeric language sql stable security definer set search_path to 'public', 'pg_temp' as $$
  select case modalidad_cobro
           when 'por_hora' then tarifa
           when 'jornada_9h' then round(tarifa / 9)
           when 'jornada_10h' then round(tarifa / 10)
           when 'jornada_hasta_10h' then round(tarifa / 10)
           when 'jornada_nocturna' then round(tarifa / 9)
           when 'por_evento' then round(tarifa / 9)
           else null
         end
  from public.personal_costos_catalogo where id = p_cargo_id;
$$;

create or replace function public._fn_recargo_horas_extra(p_ini timestamptz, p_horas numeric, p_modalidad text, p_precio numeric)
returns numeric language plpgsql stable security definer set search_path to 'public', 'pg_temp' as $$
declare h record; regla record; v_h numeric; v_total numeric := 0;
begin
  if p_ini is null or coalesce(p_horas, 0) <= 0 or coalesce(p_precio, 0) <= 0 then return 0; end if;
  select * into h from public.fn_horas_recargo(p_ini, p_ini + make_interval(secs => p_horas * 3600));
  for regla in select * from public.recargos_reglas
               where modalidad_cobro = case when p_modalidad = 'por_evento' then 'por_hora' else p_modalidad end and activo loop
    v_h := case regla.tipo when 'nocturno' then h.nocturnas when 'dominical' then h.dominicales else h.festivas end;
    if v_h > 0 then v_total := v_total + round(v_h * p_precio * regla.pct / 100); end if;
  end loop;
  return v_total;
end $$;
revoke execute on function public._fn_recargo_horas_extra(timestamptz, numeric, text, numeric) from public, anon, authenticated;

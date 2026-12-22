-- Decisión de JP (21-dic): el recargo de ley del personal se cobra al cliente con el mismo %
-- que se le paga al personal (recargos_reglas), sobre la tarifa de catálogo.
-- Solo cargos con horas (por hora): el turno termina al cierre del evento y empieza
-- las horas cotizadas antes (igual que _fn_horario_cupo). Nocturno y dominical/festivo se suman.
alter table public.cotizacion_personal_items
  add column if not exists recargo numeric not null default 0,
  add column if not exists recargo_detalle jsonb not null default '[]'::jsonb;

-- Núcleo puro: recargo de una línea con la fecha y el horario dados.
create or replace function public._fn_recargo_personal_cotizado(
  p_fecha date, p_hora_inicio time, p_hora_fin time,
  p_modalidad text, p_tarifa numeric, p_cantidad numeric, p_horas numeric)
returns jsonb language plpgsql stable security definer set search_path = public, pg_temp as $$
declare v_fin timestamp; v_ini timestamp; h record; regla record; v_h numeric; v_val numeric;
  r jsonb := '[]'::jsonb; v_total numeric := 0;
begin
  if p_fecha is null or p_hora_fin is null or coalesce(p_horas, 0) <= 0 or coalesce(p_tarifa, 0) <= 0
     or coalesce(p_cantidad, 0) <= 0 then
    return jsonb_build_object('total', 0, 'detalle', '[]'::jsonb);
  end if;
  v_fin := (p_fecha + case when p_hora_inicio is not null and p_hora_fin <= p_hora_inicio then 1 else 0 end) + p_hora_fin;
  v_ini := v_fin - make_interval(secs => p_horas * 3600);
  select * into h from public.fn_horas_recargo(v_ini at time zone 'America/Bogota', v_fin at time zone 'America/Bogota');
  for regla in select * from public.recargos_reglas where modalidad_cobro = p_modalidad and activo order by tipo loop
    v_h := case regla.tipo when 'nocturno' then h.nocturnas when 'dominical' then h.dominicales else h.festivas end;
    if v_h > 0 then
      v_val := round(v_h * p_tarifa * regla.pct / 100 * p_cantidad);
      r := r || jsonb_build_object('tipo', regla.tipo, 'horas', v_h, 'pct', regla.pct, 'valor', v_val);
      v_total := v_total + v_val;
    end if;
  end loop;
  return jsonb_build_object('total', v_total, 'detalle', r);
end $$;
revoke execute on function public._fn_recargo_personal_cotizado(date, time, time, text, numeric, numeric, numeric) from public, anon, authenticated;

-- Para el cotizador en vivo: [{i, personal_costo_id, cantidad, horas, tarifa}] → [{i, personal_costo_id, total, detalle}].
create or replace function public.fn_recargo_personal_cotizacion(p_fecha date, p_hora_inicio time, p_hora_fin time, p_items jsonb)
returns jsonb language plpgsql stable security definer set search_path = public, pg_temp as $$
begin
  if auth.uid() is null then raise exception 'Inicia sesión.' using errcode = '42501'; end if;
  return coalesce((
    select jsonb_agg(jsonb_build_object('i', x->'i', 'personal_costo_id', x->>'personal_costo_id')
             || public._fn_recargo_personal_cotizado(p_fecha, p_hora_inicio, p_hora_fin, pcc.modalidad_cobro,
                  (x->>'tarifa')::numeric, (x->>'cantidad')::numeric, nullif(x->>'horas', '')::numeric))
    from jsonb_array_elements(coalesce(p_items, '[]'::jsonb)) x
    join public.personal_costos_catalogo pcc on pcc.id = (x->>'personal_costo_id')::uuid), '[]'::jsonb);
end $$;
revoke execute on function public.fn_recargo_personal_cotizacion(date, time, time, jsonb) from public, anon;
grant execute on function public.fn_recargo_personal_cotizacion(date, time, time, jsonb) to authenticated;

-- Cada línea guardada lleva su recargo y el subtotal lo incluye.
create or replace function public.tg_recargo_personal_cotizado()
returns trigger language plpgsql security definer set search_path = public, pg_temp as $$
declare c record; v_mod text; j jsonb;
begin
  select fecha_evento_estimada, hora_inicio, hora_fin into c from public.cotizaciones where id = new.cotizacion_id;
  select modalidad_cobro into v_mod from public.personal_costos_catalogo where id = new.personal_costo_id;
  j := public._fn_recargo_personal_cotizado(c.fecha_evento_estimada, c.hora_inicio, c.hora_fin, v_mod,
         new.tarifa_estimada_por_persona, new.cantidad, new.horas);
  new.recargo := (j->>'total')::numeric;
  new.recargo_detalle := j->'detalle';
  new.subtotal := coalesce(new.tarifa_estimada_por_persona, 0) * coalesce(new.cantidad, 0) * coalesce(nullif(new.horas, 0), 1) + new.recargo;
  return new;
end $$;
revoke execute on function public.tg_recargo_personal_cotizado() from public, anon, authenticated;
drop trigger if exists recargo_personal_cotizado on public.cotizacion_personal_items;
create trigger recargo_personal_cotizado before insert or update on public.cotizacion_personal_items
  for each row execute function public.tg_recargo_personal_cotizado();

-- Si cambian la fecha o el horario de una cotización abierta, se recalcula y se actualizan los totales.
create or replace function public.tg_recargo_cotizacion_horario()
returns trigger language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if new.estado in ('Cotización Aprobada', 'Rechazada') then return null; end if;
  update public.cotizacion_personal_items set recargo = recargo where cotizacion_id = new.id;
  update public.cotizacion_versiones set total = public.fn_total_version(id) where cotizacion_id = new.id;
  update public.cotizaciones c set total_cotizado = coalesce(v.total_override, v.total)
    from public.cotizacion_versiones v where v.cotizacion_id = new.id and v.is_definitiva and c.id = new.id
     and c.total_cotizado is distinct from coalesce(v.total_override, v.total);
  return null;
end $$;
revoke execute on function public.tg_recargo_cotizacion_horario() from public, anon, authenticated;
drop trigger if exists recargo_cotizacion_horario on public.cotizaciones;
create trigger recargo_cotizacion_horario after update of fecha_evento_estimada, hora_inicio, hora_fin on public.cotizaciones
  for each row when (old.fecha_evento_estimada is distinct from new.fecha_evento_estimada
                     or old.hora_inicio is distinct from new.hora_inicio or old.hora_fin is distinct from new.hora_fin)
  execute function public.tg_recargo_cotizacion_horario();

-- La propuesta pública trae el recargo de cada línea.
do $$
declare d text; n text;
begin
  d := pg_get_functiondef('public.fn_cotizacion_publica'::regproc);
  n := replace(d, '''cantidad'', pe.cantidad, ''horas'', pe.horas))',
                  '''cantidad'', pe.cantidad, ''horas'', pe.horas, ''recargo'', pe.recargo, ''recargo_detalle'', pe.recargo_detalle))');
  if n = d then raise exception 'El reemplazo no aplicó en fn_cotizacion_publica'; end if;
  execute n;
end $$;

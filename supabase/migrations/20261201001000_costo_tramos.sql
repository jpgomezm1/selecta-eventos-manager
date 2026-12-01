-- F2.4.6 · Costo y tarifa de cada tramo con la fórmula del Excel de tarifas del cliente
-- ("TARIFAS TRANSPORTE", hojas DESDE BODEGA / DESDE SELECTA / NOCHE FESTIVOS O DOMINICALES):
--   costo  = km × costo_km + peajes + horas × (conductor + auxiliares × n) × factor_MO + horas × desgaste
--   tarifa = costo × (1 + margen), redondeada hacia arriba
-- Lo que la app agrega frente al Excel: km del recorrido completo (con regreso y trayectos vacíos,
-- F2.4.4), peajes detectados sobre la ruta (F2.4.5), y horas = conducción + cargue + descargue + espera.
-- En el Excel, de noche, domingo o festivo la mano de obra va × 2,5 y el margen es 40 %; de día el
-- margen es 70 % cuando el camión cruza entre el Valle de Aburrá y el Oriente (o el viaje es largo)
-- y 40 % cuando se queda en la misma zona. Todo es parámetro.

update public.parametros
   set valor = '2.5'::jsonb, valor_por_defecto = '2.5'::jsonb,
       descripcion = 'Factor sobre la mano de obra (conductor y auxiliares) de noche, domingo o festivo (el Excel usa 2,5)'
 where clave = 'transporte_recargo_mano_obra' and alcance = 'global';

insert into public.parametros (clave, valor, alcance, area, descripcion, unidad, valor_por_defecto)
select v.clave, v.valor::jsonb, 'global', 'Transporte', v.descripcion, v.unidad, v.valor::jsonb
from (values
  ('transporte_auxiliares', '2', 'Auxiliares de cargue que van en el camión', 'personas'),
  ('transporte_min_cargue_embalaje', '2', 'Minutos de cargue por embalaje (canasta, pila, cava) por auxiliar', 'min'),
  ('transporte_min_descargue_embalaje', '2', 'Minutos de descargue por embalaje por auxiliar', 'min'),
  ('transporte_espera_horas', '0.5', 'Espera en el lugar por viaje (recibo, parqueo)', 'h'),
  ('transporte_margen_misma_zona', '40', 'Margen del tramo cuando el camión no cruza entre el Valle de Aburrá y el Oriente', '%'),
  ('transporte_margen_cruce_zona', '70', 'Margen del tramo cuando cruza entre el Valle de Aburrá y el Oriente o es un viaje largo', '%'),
  ('transporte_margen_nocturno', '40', 'Margen del tramo de noche, domingo o festivo', '%'),
  ('transporte_km_viaje_largo', '50', 'Km de ida desde los que el viaje se considera largo (margen de cruce)', 'km'),
  ('transporte_longitud_oriente', '-75.52', 'Longitud que separa el Valle de Aburrá (oeste) del Oriente (este)', 'grados'),
  ('transporte_hora_nocturna_desde', '20', 'Hora desde la que el trabajo es nocturno', 'h'),
  ('transporte_hora_nocturna_hasta', '6', 'Hora hasta la que el trabajo es nocturno', 'h'),
  ('transporte_redondeo', '5000', 'La tarifa del tramo se redondea hacia arriba a este múltiplo', 'COP')
) v(clave, valor, descripcion, unidad)
where not exists (select 1 from public.parametros p where p.clave = v.clave and p.alcance = 'global');

alter table public.evento_tramos
  add column if not exists costo_detalle jsonb,
  add column if not exists margen_pct numeric,
  add column if not exists recargo_mo boolean;

-- La fórmula, sin nada más (se prueba fila por fila contra el Excel).
create or replace function public.fn_formula_costo_transporte(
  p_km numeric, p_horas numeric, p_peajes numeric, p_costo_km numeric, p_conductor_h numeric,
  p_auxiliar_h numeric, p_auxiliares numeric, p_desgaste_h numeric, p_factor_mo numeric, p_margen_pct numeric
)
returns jsonb language sql immutable set search_path = public, pg_temp as $$
  with c as (
    select p_km * p_costo_km combustible,
           coalesce(p_peajes, 0) peajes,
           p_horas * p_conductor_h * p_factor_mo conductor,
           p_horas * p_auxiliar_h * p_auxiliares * p_factor_mo auxiliares,
           p_horas * p_desgaste_h desgaste
  ), s as (select c.*, combustible + peajes + conductor + auxiliares + desgaste costo from c)
  select jsonb_build_object('combustible', round(combustible, 2), 'peajes', peajes, 'conductor', round(conductor, 2),
                            'auxiliares', round(auxiliares, 2), 'desgaste', round(desgaste, 2), 'costo', round(costo, 2),
                            'incremento', round(costo * p_margen_pct / 100, 2), 'tarifa', round(costo * (1 + p_margen_pct / 100), 2))
  from s;
$$;

create or replace function public._fn_costear_tramo(p_tramo_id uuid)
returns void language plpgsql security definer set search_path = public, pg_temp as $$
declare
  t record; cam record; dep record; v_aux numeric; v_horas numeric; v_salida timestamptz; v_fin timestamptz;
  v_nocturno boolean; v_margen numeric; v_formula jsonb; v_lng_oriente numeric; v_desde int; v_hasta int;
  v_redondeo numeric; v_m timestamp; v_cruza boolean; v_largo boolean;
begin
  select * into t from public.evento_tramos where id = p_tramo_id;
  if not found then return; end if;
  if t.estado = 'cancelado' or t.km is null or t.ruta_firma is null or t.ruta_nota is not null then
    update public.evento_tramos set costo = null, tarifa = null, horas = null, costo_detalle = null where id = p_tramo_id;
    return;
  end if;

  select v.costo_km, v.costo_hora_conductor, v.costo_hora_desgaste into cam
  from public.vehiculos v where v.activo order by (v.tipo = 'propio') desc, v.nombre limit 1;
  select lat, lng into dep from public.depositos where id = coalesce(t.origen_deposito_id, t.destino_deposito_id);

  v_aux := greatest(public.fn_param_num('transporte_auxiliares', 2), 1);
  v_horas := coalesce(t.minutos_conduccion, 0) / 60.0
           + t.embalajes * (public.fn_param_num('transporte_min_cargue_embalaje', 2)
                            + public.fn_param_num('transporte_min_descargue_embalaje', 2)) / v_aux / 60.0
           + greatest(t.viajes, 1) * public.fn_param_num('transporte_espera_horas', 0.5);
  v_horas := round(v_horas, 2);

  -- Noche, domingo o festivo (hora de Colombia), en cualquier momento del trabajo.
  v_salida := coalesce(t.ventana_inicio - interval '1 hour', now());
  v_fin := v_salida + make_interval(secs => v_horas * 3600);
  v_desde := public.fn_param_num('transporte_hora_nocturna_desde', 20)::int;
  v_hasta := public.fn_param_num('transporte_hora_nocturna_hasta', 6)::int;
  v_nocturno := false;
  -- Se revisa cada hora del trabajo y su final.
  for v_m in
    select (least(v_salida + make_interval(hours => g), v_fin)) at time zone 'America/Bogota'
    from generate_series(0, ceil(extract(epoch from v_fin - v_salida) / 3600)::int) g
  loop
    if extract(hour from v_m) >= v_desde or extract(hour from v_m) < v_hasta or extract(dow from v_m) = 0
       or exists (select 1 from public.fn_festivos_colombia(extract(year from v_m)::int) f where f.fecha = v_m::date) then
      v_nocturno := true;
    end if;
  end loop;

  v_lng_oriente := public.fn_param_num('transporte_longitud_oriente', -75.52);
  v_cruza := dep.lng is not null and t.destino_lng is not null and ((dep.lng > v_lng_oriente) <> (t.destino_lng > v_lng_oriente));
  v_largo := coalesce(t.km_cargado, 0) / greatest(t.viajes, 1) > public.fn_param_num('transporte_km_viaje_largo', 50);
  v_margen := case when v_nocturno then public.fn_param_num('transporte_margen_nocturno', 40)
                   when v_cruza or v_largo then public.fn_param_num('transporte_margen_cruce_zona', 70)
                   else public.fn_param_num('transporte_margen_misma_zona', 40) end;

  v_formula := public.fn_formula_costo_transporte(
    t.km, v_horas, coalesce(t.peajes_valor, 0), coalesce(cam.costo_km, 456), coalesce(cam.costo_hora_conductor, 11038),
    public.fn_param_num('transporte_costo_hora_auxiliar', 8718), v_aux, coalesce(cam.costo_hora_desgaste, 6700),
    case when v_nocturno then public.fn_param_num('transporte_recargo_mano_obra', 2.5) else 1 end, v_margen);
  v_redondeo := public.fn_param_num('transporte_redondeo', 5000);

  update public.evento_tramos
     set horas = v_horas,
         costo = round((v_formula->>'costo')::numeric),
         tarifa = case when v_redondeo > 0 then ceil((v_formula->>'tarifa')::numeric / v_redondeo) * v_redondeo
                       else round((v_formula->>'tarifa')::numeric) end,
         margen_pct = v_margen, recargo_mo = v_nocturno,
         costo_detalle = v_formula || jsonb_build_object('horas', v_horas, 'auxiliares', v_aux, 'cruza_zona', v_cruza, 'viaje_largo', v_largo),
         updated_at = now()
   where id = p_tramo_id;
end;
$$;
revoke execute on function public._fn_costear_tramo(uuid) from public, anon, authenticated;

create or replace function public.fn_costear_evento(p_evento_id uuid)
returns int language plpgsql security definer set search_path = public, pg_temp as $$
declare r record; n int := 0;
begin
  if not public.has_any_role('{admin,logistica,bodega,comercial}'::public.user_role[]) then
    raise exception 'No puedes costear el transporte.' using errcode = '42501';
  end if;
  for r in select id from public.evento_tramos where evento_id = p_evento_id loop
    perform public._fn_costear_tramo(r.id); n := n + 1;
  end loop;
  return n;
end; $$;
revoke execute on function public.fn_costear_evento(uuid) from public, anon;
grant execute on function public.fn_costear_evento(uuid) to authenticated;

-- Al guardar una ruta se costea el tramo; al regenerar los tramos (cambian volumen o embalajes), también.
do $$
declare d text;
begin
  d := pg_get_functiondef('public.fn_guardar_ruta_tramo(uuid, numeric, numeric, integer, jsonb, jsonb, text, text, numeric, jsonb)'::regprocedure);
  d := replace(d, $r$  if not found then raise exception 'El tramo no existe.' using errcode = '22023'; end if;
end;$r$, $r$  if not found then raise exception 'El tramo no existe.' using errcode = '22023'; end if;
  perform public._fn_costear_tramo(p_tramo_id);
end;$r$);
  if position('_fn_costear_tramo' in d) = 0 then raise exception 'No se pudo enganchar el costeo a fn_guardar_ruta_tramo'; end if;
  execute d;

  d := pg_get_functiondef('public._fn_generar_tramos(uuid)'::regprocedure);
  d := replace(d, $r$  where t.envio_urgente_id = b.id and b.estado = 'cancelado' and t.estado = 'pendiente';

  return v_n;$r$, $r$  where t.envio_urgente_id = b.id and b.estado = 'cancelado' and t.estado = 'pendiente';

  perform public._fn_costear_tramo(x.id) from public.evento_tramos x where x.evento_id = p_evento_id;
  return v_n;$r$);
  if position('_fn_costear_tramo' in d) = 0 then raise exception 'No se pudo enganchar el costeo a _fn_generar_tramos'; end if;
  execute d;
end $$;

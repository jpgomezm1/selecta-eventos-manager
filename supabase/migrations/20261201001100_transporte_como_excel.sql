-- Ajuste pedido por JP (2026-12-01): que el cálculo del transporte quede como el Excel de tarifas.
--   · Km cobrados = solo los de ida (origen → lugar), como la columna "KILOMETRAJE" del Excel.
--   · El recorrido es ida y vuelta entre el origen y el lugar, sin el trayecto de la base (cocina) a la
--     bodega: horas y peajes cuentan los dos trayectos ("PAGO DE PEAJES (2 trayectos)").
--   · Cargue y descargue a 1 minuto por embalaje, para que las horas den como las del Excel.
--   · Recargo de noche ×2,5 y margen 40 % de noche (ya estaba).
-- Dos parámetros permiten volver al cálculo completo sin tocar código.

insert into public.parametros (clave, valor, alcance, area, descripcion, unidad, valor_por_defecto)
select v.clave, v.valor::jsonb, 'global', 'Transporte', v.descripcion, v.unidad, v.valor::jsonb
from (values
  ('transporte_salida_desde_base', '0', '1 = el recorrido arranca y termina en la base del camión (cocina); 0 = como el Excel, solo ida y vuelta origen–lugar', '0/1'),
  ('transporte_cobrar_km_recorrido', '0', '1 = se cobran todos los km del recorrido; 0 = como el Excel, solo los km de ida', '0/1')
) v(clave, valor, descripcion, unidad)
where not exists (select 1 from public.parametros p where p.clave = v.clave and p.alcance = 'global');

update public.parametros set valor = '1'::jsonb, valor_por_defecto = '1'::jsonb
 where clave in ('transporte_min_cargue_embalaje', 'transporte_min_descargue_embalaje') and alcance = 'global';

-- fn_datos_ruteo dice a la app si el recorrido incluye la base (y lo mete en la firma).
drop function if exists public.fn_datos_ruteo(uuid);
create function public.fn_datos_ruteo(p_evento_id uuid)
returns table (
  tramo_id uuid, tipo text, viajes integer, ventana_inicio timestamptz,
  base_lat double precision, base_lng double precision,
  deposito_lat double precision, deposito_lng double precision,
  lugar_lat double precision, lugar_lng double precision,
  categoria_peaje smallint, incluir_base boolean, firma text, ruta_firma text, falta text
)
language sql stable security definer set search_path = public, pg_temp
as $$
  with cam as (
    select d.lat, d.lng, v.categoria_peaje from public.vehiculos v join public.depositos d on d.id = v.deposito_base_id
    where v.activo order by (v.tipo = 'propio') desc, v.nombre limit 1
  ), cfg as (
    select public.fn_param_num('transporte_salida_desde_base', 0) = 1 incluir_base
  ), t as (
    select t.*, dep.lat dep_lat, dep.lng dep_lng
    from public.evento_tramos t
    left join public.depositos dep on dep.id = coalesce(t.origen_deposito_id, t.destino_deposito_id)
    where t.evento_id = p_evento_id and t.estado <> 'cancelado' and t.tipo <> 'montaje'
  )
  select t.id, t.tipo, greatest(t.viajes, 1), t.ventana_inicio,
         cam.lat, cam.lng, t.dep_lat, t.dep_lng, t.destino_lat, t.destino_lng, coalesce(cam.categoria_peaje, 3::smallint),
         cfg.incluir_base,
         md5(concat_ws('|', t.tipo, greatest(t.viajes, 1), cam.lat, cam.lng, t.dep_lat, t.dep_lng, t.destino_lat, t.destino_lng,
                       to_char(t.ventana_inicio at time zone 'America/Bogota', 'YYYY-MM-DD HH24'), cam.categoria_peaje,
                       (select max(updated_at) from public.peajes), cfg.incluir_base)),
         t.ruta_firma,
         case when t.destino_lat is null or t.destino_lng is null then 'El lugar del evento no tiene ubicación en el mapa'
              when t.dep_lat is null then 'La bodega o la cocina no tiene ubicación'
              when cfg.incluir_base and cam.lat is null then 'Ningún vehículo activo tiene base con ubicación' end
  from t cross join cfg left join cam on true
  where public.has_any_role('{admin,logistica,bodega,comercial}'::public.user_role[])
  order by t.ventana_inicio nulls last;
$$;
revoke execute on function public.fn_datos_ruteo(uuid) from public, anon;
grant execute on function public.fn_datos_ruteo(uuid) to authenticated;

-- El costeo cobra los km de ida (km_cargado) salvo que se pida el recorrido completo.
do $$
declare d text;
begin
  d := pg_get_functiondef('public._fn_costear_tramo(uuid)'::regprocedure);
  d := replace(d, $r$  v_formula := public.fn_formula_costo_transporte(
    t.km, v_horas,$r$, $r$  v_formula := public.fn_formula_costo_transporte(
    case when public.fn_param_num('transporte_cobrar_km_recorrido', 0) = 1 then t.km else coalesce(t.km_cargado, t.km) end, v_horas,$r$);
  d := replace(d, $r$'horas', v_horas, 'auxiliares', v_aux,$r$,
                  $r$'horas', v_horas, 'auxiliares', v_aux,
                                         'km_cobrados', case when public.fn_param_num('transporte_cobrar_km_recorrido', 0) = 1 then t.km else coalesce(t.km_cargado, t.km) end,$r$);
  if position('transporte_cobrar_km_recorrido' in d) = 0 or position('km_cobrados' in d) = 0 then
    raise exception 'No se pudo ajustar _fn_costear_tramo';
  end if;
  execute d;
end $$;

-- Regla del margen ajustada contra los lugares del Excel (40 de 40 aciertos): línea Valle/Oriente
-- en la longitud −75,55 (Alto de Las Palmas, Copacabana y Girardota quedan del lado Oriente) y viaje
-- largo desde 60 km de ida (Barbosa desde la bodega, 57 km, va al 40 %).
update public.parametros set valor = '-75.55'::jsonb, valor_por_defecto = '-75.55'::jsonb
 where clave = 'transporte_longitud_oriente' and alcance = 'global';
update public.parametros set valor = '60'::jsonb, valor_por_defecto = '60'::jsonb
 where clave = 'transporte_km_viaje_largo' and alcance = 'global';

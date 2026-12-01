-- F2.4.2 · Volumen y peso de lo que viaja a un evento (2b §3):
--   bodega: embalajes = ⌈cantidad ÷ unidades por embalaje⌉ × volumen y peso del embalaje (ficha F1.3.1)
--           de lo reservado (reserva no cancelada); si aún no hay reserva, de lo cotizado.
--   comida: cavas = ⌈porciones ÷ porciones por cava⌉ × volumen y peso de la cava (parámetros).
-- Un ítem sin ficha de embalaje NO se estima: se lista en sin_datos para que bodega complete la ficha.

insert into public.parametros (clave, valor, alcance, area, descripcion, unidad, valor_por_defecto)
select v.clave, v.valor::jsonb, 'global', 'Transporte', v.descripcion, v.unidad, v.valor::jsonb
from (values
  ('transporte_porciones_por_cava', '60', 'Porciones de comida que caben en una cava térmica (supuesto, ajustar con bodega)', 'porciones'),
  ('transporte_volumen_cava_m3', '0.15', 'Volumen exterior de una cava térmica (supuesto: cava de ~100 L)', 'm³'),
  ('transporte_peso_cava_kg', '30', 'Peso de una cava llena de comida (supuesto)', 'kg')
) v(clave, valor, descripcion, unidad)
where not exists (select 1 from public.parametros p where p.clave = v.clave and p.alcance = 'global');

create or replace function public.fn_param_num(p_clave text, p_defecto numeric)
returns numeric language sql stable security definer set search_path = public, pg_temp as $$
  select coalesce((select (valor #>> '{}')::numeric from public.parametros where clave = p_clave and alcance = 'global' limit 1), p_defecto);
$$;

create or replace function public.fn_volumen_evento(p_evento_id uuid)
returns jsonb
language plpgsql stable security definer set search_path = public, pg_temp
as $$
declare
  v_tiene_reserva boolean;
  v_bodega jsonb;
  v_porciones numeric;
  v_por_cava numeric := greatest(public.fn_param_num('transporte_porciones_por_cava', 60), 1);
  v_cavas int;
  v_cava_m3 numeric := public.fn_param_num('transporte_volumen_cava_m3', 0.15);
  v_cava_kg numeric := public.fn_param_num('transporte_peso_cava_kg', 30);
  v_m3 numeric; v_kg numeric; v_emb int;
begin
  if auth.uid() is null then raise exception 'Sesión requerida'; end if;

  select exists (select 1 from public.menaje_reservas r where r.evento_id = p_evento_id and r.estado <> 'cancelado')
    into v_tiene_reserva;

  with items as (
    select ri.menaje_id, sum(ri.cantidad) cantidad
    from public.menaje_reservas r join public.menaje_reserva_items ri on ri.reserva_id = r.id
    where v_tiene_reserva and r.evento_id = p_evento_id and r.estado <> 'cancelado'
    group by ri.menaje_id
    union all
    select rm.menaje_id, sum(rm.cantidad)
    from public.evento_requerimiento_menaje rm
    where not v_tiene_reserva and rm.evento_id = p_evento_id and rm.menaje_id is not null
    group by rm.menaje_id
  ), det as (
    select m.nombre, coalesce(m.categoria, 'menaje') categoria, i.cantidad,
           m.embalaje_nombre, m.unidades_por_embalaje,
           m.volumen_embalaje_m3::numeric volumen_embalaje_m3, m.peso_embalaje_kg::numeric peso_embalaje_kg,
           (m.volumen_embalaje_m3 is not null and m.volumen_embalaje_m3 > 0) con_ficha,
           case when coalesce(m.unidades_por_embalaje, 0) > 0 then ceil(i.cantidad::numeric / m.unidades_por_embalaje)
                else i.cantidad::numeric end embalajes
    from items i join public.menaje_catalogo m on m.id = i.menaje_id
    where i.cantidad > 0
  )
  select jsonb_build_object(
           'm3', coalesce(round(sum(embalajes * volumen_embalaje_m3) filter (where con_ficha), 2), 0),
           'kg', coalesce(round(sum(embalajes * coalesce(peso_embalaje_kg, 0)) filter (where con_ficha), 1), 0),
           'embalajes', coalesce(sum(embalajes) filter (where con_ficha), 0),
           'por_categoria', coalesce((select jsonb_object_agg(categoria, m3) from (
               select categoria, round(sum(embalajes * volumen_embalaje_m3), 2) m3 from det where con_ficha group by categoria) c), '{}'::jsonb),
           'sin_datos', coalesce(jsonb_agg(jsonb_build_object('nombre', nombre, 'cantidad', cantidad) order by nombre) filter (where not con_ficha), '[]'::jsonb),
           'items', count(*))
    into v_bodega
  from det;

  select coalesce(sum(rp.cantidad), 0) into v_porciones
  from public.evento_requerimiento_platos rp
  left join public.platos_catalogo p on p.id = rp.plato_id
  where rp.evento_id = p_evento_id and not coalesce(p.es_reventa, false);

  v_cavas := ceil(v_porciones / v_por_cava);
  v_m3 := (v_bodega->>'m3')::numeric + v_cavas * v_cava_m3;
  v_kg := (v_bodega->>'kg')::numeric + v_cavas * v_cava_kg;
  v_emb := (v_bodega->>'embalajes')::int + v_cavas;

  return jsonb_build_object(
    'origen', case when v_tiene_reserva then 'reserva' else 'cotizado' end,
    'bodega', v_bodega,
    'alimentos', jsonb_build_object('porciones', v_porciones, 'cavas', v_cavas,
                                    'm3', round(v_cavas * v_cava_m3, 2), 'kg', round(v_cavas * v_cava_kg, 1)),
    'total_m3', round(v_m3, 2),
    'total_kg', round(v_kg, 1),
    'embalajes', v_emb
  );
end;
$$;
revoke execute on function public.fn_volumen_evento(uuid) from public, anon;
grant execute on function public.fn_volumen_evento(uuid) to authenticated;

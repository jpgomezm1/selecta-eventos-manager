-- QA3 #10 (22-dic): un mismo insumo comprado como productos distintos con precios por unidad muy diferentes
-- casi siempre es un factor mal puesto (p. ej. "FILETE DE PECHUGA 180 GRS X 10 UNDS" con factor 1000 en vez de 1800).
-- Se avisa "revisar unidad" en el stock; quien corrige el factor es compras (decisión del QA3).
create or replace function public.fn_insumos_precio_dispar(p_dias int default 120, p_razon numeric default 1.5)
returns table (ingrediente_id uuid, minimo numeric, maximo numeric, detalle text)
language plpgsql stable security definer set search_path to 'public', 'pg_temp' as $$
begin
  if not public.has_any_role_ver('{admin,compras,bodega_alimentos,produccion,cocina,finanzas}'::public.user_role[]) then
    raise exception 'Sin permiso.' using errcode = '42501';
  end if;
  return query
  with ult as (
    select distinct on (v.ingrediente_id, v.descripcion) v.ingrediente_id, v.descripcion, v.costo_unitario_base c, v.factor
    from public.v_precios_insumo v
    where v.fecha >= current_date - p_dias and coalesce(v.costo_unitario_base, 0) > 0
    order by v.ingrediente_id, v.descripcion, v.fecha desc
  )
  select u.ingrediente_id, round(min(u.c), 2), round(max(u.c), 2),
         string_agg(u.descripcion || ' → $' || round(u.c, 1) || ' (factor ' || regexp_replace(u.factor::text, '\.0+$', '') || ')', ' · ' order by u.c)
  from ult u group by u.ingrediente_id
  having count(*) > 1 and max(u.c) > min(u.c) * p_razon;
end;
$$;
revoke execute on function public.fn_insumos_precio_dispar(int, numeric) from public, anon;

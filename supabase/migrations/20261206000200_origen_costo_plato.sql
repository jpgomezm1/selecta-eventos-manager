-- De dónde sale el costo de un plato: qué parte viene de facturas de compra reales (la compra
-- asociada más reciente) y qué insumos siguen con un costo cargado a mano. Recorre sub-recetas.
create or replace function public.fn_origen_costo_plato(p_plato uuid)
returns table(ingrediente_id uuid, insumo text, unidad text, cantidad numeric, costo_unitario numeric, aporte numeric,
              de_factura boolean, ultima_compra date, proveedor text)
language sql
stable security definer
set search_path = public, pg_temp
as $$
  select e.ingrediente_id, ic.nombre, ic.unidad::text, round(sum(e.cantidad), 3), ic.costo_por_unidad,
         round(sum(e.cantidad) * coalesce(ic.costo_por_unidad, 0)),
         u.fecha is not null, u.fecha, u.proveedor
  from public.fn_explotar_plato(p_plato, 1) e
  join public.ingredientes_catalogo ic on ic.id = e.ingrediente_id
  left join lateral (select v.fecha, v.proveedor from public.v_precios_insumo v
                     where v.ingrediente_id = e.ingrediente_id order by v.fecha desc limit 1) u on true
  where public.has_any_role('{admin,comercial,compras,finanzas,produccion}'::public.user_role[])
  group by e.ingrediente_id, ic.nombre, ic.unidad, ic.costo_por_unidad, u.fecha, u.proveedor
  order by 6 desc;
$$;
revoke execute on function public.fn_origen_costo_plato(uuid) from public, anon;
grant execute on function public.fn_origen_costo_plato(uuid) to authenticated;

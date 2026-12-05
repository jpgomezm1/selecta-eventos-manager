-- Los lectores de facturas de compra devuelven la categoría (de la línea, de la factura y la habitual del proveedor).
drop function if exists public.fn_factura_compra_items(uuid);
create function public.fn_factura_compra_items(p_factura uuid)
returns table(id uuid, linea integer, codigo text, descripcion text, cantidad numeric, unidad text, precio_unitario numeric, subtotal numeric,
              iva_pct numeric, ingrediente_id uuid, ingrediente text, ingrediente_unidad text, factor numeric, costo_unitario_base numeric,
              costo_anterior numeric, asociado text, categoria text, sugerencias jsonb)
language sql
stable security definer
set search_path to 'public', 'extensions', 'pg_temp'
as $function$
  select i.id, i.linea, i.codigo, i.descripcion, i.cantidad, i.unidad, i.precio_unitario, i.subtotal, i.iva_pct,
         i.ingrediente_id, ic.nombre, ic.unidad, i.factor, i.costo_unitario_base,
         (select v.costo_unitario_base from public.v_precios_insumo v
          where v.ingrediente_id = i.ingrediente_id and v.item_id <> i.id and v.fecha <= f.fecha
          order by v.fecha desc limit 1),
         i.asociado, i.categoria,
         case when i.asociado is null then (
           select coalesce(jsonb_agg(jsonb_build_object('id', s.id, 'nombre', s.nombre, 'unidad', s.unidad,
                    'factor', public.fn_factor_ubl(i.unidad, s.unidad)) order by s.sim desc), '[]'::jsonb)
           from (select c.id, c.nombre, c.unidad, similarity(lower(c.nombre), lower(coalesce(i.descripcion, ''))) sim
                 from public.ingredientes_catalogo c
                 order by sim desc limit 3) s where s.sim > 0.15)
         end
  from public.facturas_compra_items i
  join public.facturas_compra f on f.id = i.factura_id
  left join public.ingredientes_catalogo ic on ic.id = i.ingrediente_id
  where i.factura_id = p_factura and public.has_any_role('{admin,compras,finanzas}'::public.user_role[])
  order by i.linea;
$function$;
revoke execute on function public.fn_factura_compra_items(uuid) from public, anon;
grant execute on function public.fn_factura_compra_items(uuid) to authenticated;

drop function if exists public.fn_facturas_compra(date, date, boolean);
create function public.fn_facturas_compra(p_desde date default null, p_hasta date default null, p_solo_pendientes boolean default false)
returns table(id uuid, fecha date, numero text, tipo text, proveedor_id uuid, proveedor text, nit text, subtotal numeric, impuestos numeric,
              total numeric, vencimiento date, forma_pago text, items integer, por_asociar integer, cxp_estado text, xml_path text,
              pdf_path text, evento_id uuid, categoria text, categoria_proveedor text)
language sql
stable security definer
set search_path to 'public', 'pg_temp'
as $function$
  select f.id, f.fecha, f.numero, f.tipo, f.proveedor_id, coalesce(p.nombre, f.emisor_nombre), f.emisor_nit, f.subtotal,
         f.impuestos, f.total, f.vencimiento, f.forma_pago,
         (select count(*)::int from public.facturas_compra_items i where i.factura_id = f.id),
         (select count(*)::int from public.facturas_compra_items i where i.factura_id = f.id and i.asociado is null),
         c.estado, f.xml_path, f.pdf_path, f.evento_id, c.categoria, p.categoria_compra
  from public.facturas_compra f
  left join public.proveedores p on p.id = f.proveedor_id
  left join public.cuentas_por_pagar c on c.id = f.cuenta_por_pagar_id
  where public.has_any_role('{admin,compras,finanzas}'::public.user_role[])
    and f.estado = 'registrada'
    and (p_desde is null or f.fecha >= p_desde) and (p_hasta is null or f.fecha <= p_hasta)
    and (not p_solo_pendientes or exists (select 1 from public.facturas_compra_items i where i.factura_id = f.id and i.asociado is null))
  order by f.fecha desc nulls last, f.created_at desc;
$function$;
revoke execute on function public.fn_facturas_compra(date, date, boolean) from public, anon;
grant execute on function public.fn_facturas_compra(date, date, boolean) to authenticated;

-- Recepción en bodega con la factura que ya llegó al Gmail de compras: sin foto ni IA.
-- Lista las facturas del proveedor del pedido que todavía no tienen recepción, con sus líneas
-- ya convertidas a la unidad del insumo (cantidad × factor) y el costo antes de IVA.
-- Al registrar la recepción con ese número de factura, fn_cxp_desde_recepcion la cruza con la
-- cuenta por pagar del correo (fn_mismo_numero_factura): una sola cuenta, y la factura deja de salir aquí.
create or replace function public.fn_facturas_correo_pedido(p_pedido uuid)
returns table(id uuid, numero text, fecha date, subtotal numeric, total numeric, archivo text, coinciden integer, lineas jsonb)
language sql
stable security definer
set search_path = public, pg_temp
as $$
  with p as (select * from public.pedidos_compra where id = p_pedido),
  pedidos_ing as (select ingrediente_id from public.pedido_compra_items where pedido_id = p_pedido)
  select f.id, f.numero, f.fecha, f.subtotal, f.total, coalesce(f.pdf_path, f.xml_path),
         (select count(distinct i.ingrediente_id)::int from public.facturas_compra_items i
          where i.factura_id = f.id and i.ingrediente_id in (select ingrediente_id from pedidos_ing)),
         (select coalesce(jsonb_agg(jsonb_build_object(
                    'ingrediente_id', i.ingrediente_id,
                    'descripcion', i.descripcion,
                    'cantidad_factura', i.cantidad,
                    'unidad_factura', i.unidad,
                    'cantidad', case when i.ingrediente_id is not null then round(i.cantidad * coalesce(i.factor, 1), 3) end,
                    'costo_total', round(coalesce(i.subtotal, 0))) order by i.linea), '[]'::jsonb)
          from public.facturas_compra_items i where i.factura_id = f.id)
  from public.facturas_compra f
  join p on p.proveedor_id = f.proveedor_id
  left join public.cuentas_por_pagar c on c.id = f.cuenta_por_pagar_id
  where public.has_any_role('{admin,compras,bodega_alimentos,finanzas}'::public.user_role[])
    and f.estado = 'registrada' and f.tipo = 'factura'
    and f.fecha >= (p.created_at at time zone 'America/Bogota')::date - 7
    and c.recepcion_id is null
    and not exists (select 1 from public.recepciones_compra r join public.pedidos_compra pc on pc.id = r.pedido_id
                    where pc.proveedor_id = f.proveedor_id and public.fn_mismo_numero_factura(r.numero_factura, f.numero))
  order by 7 desc, f.fecha desc
  limit 10;
$$;
revoke execute on function public.fn_facturas_correo_pedido(uuid) from public, anon;
grant execute on function public.fn_facturas_correo_pedido(uuid) to authenticated;

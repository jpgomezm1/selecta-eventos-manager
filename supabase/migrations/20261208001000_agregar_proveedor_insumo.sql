-- Recorrido #30: en Insumos → Sin proveedor, compras le pone proveedor y empaque al insumo de una vez;
-- los renglones de compra que esperaban sin proveedor quedan asignados y aparecen en la bandeja.
create or replace function public.fn_agregar_proveedor_insumo(p_ingrediente_id uuid, p_proveedor_id uuid,
  p_presentacion_cantidad numeric, p_presentacion_unidad text, p_precio numeric)
returns integer language plpgsql security definer set search_path = public, pg_temp as $$
declare v_ing record; v_prov record; v_factor numeric; v_n int;
begin
  if not public.has_any_role('{admin,compras}'::public.user_role[]) then
    raise exception 'Solo compras asigna proveedores.' using errcode = '42501';
  end if;
  select * into v_ing from public.ingredientes_catalogo where id = p_ingrediente_id;
  select * into v_prov from public.proveedores where id = p_proveedor_id and activo;
  if v_ing.id is null or v_prov.id is null then raise exception 'Insumo o proveedor no válido.' using errcode = '22023'; end if;
  if coalesce(p_presentacion_cantidad, 0) <= 0 or coalesce(p_precio, 0) < 0 then
    raise exception 'Indica el empaque (cantidad mayor que cero) y el precio.' using errcode = '22023';
  end if;
  v_factor := coalesce(public.fn_factor_unidad(coalesce(nullif(p_presentacion_unidad, ''), v_ing.unidad), v_ing.unidad), 1);
  insert into public.ingrediente_proveedores (ingrediente_id, proveedor_id, proveedor, presentacion_cantidad, presentacion_unidad,
                                              precio_presentacion, costo_por_unidad_base, es_principal)
  values (p_ingrediente_id, p_proveedor_id, v_prov.nombre, p_presentacion_cantidad, coalesce(nullif(p_presentacion_unidad, ''), v_ing.unidad),
          coalesce(p_precio, 0), round(coalesce(p_precio, 0) / (p_presentacion_cantidad * v_factor), 4),
          not exists (select 1 from public.ingrediente_proveedores where ingrediente_id = p_ingrediente_id));
  update public.solicitud_compra_items it set proveedor_id = p_proveedor_id
  from public.solicitudes_compra s
  where s.id = it.solicitud_id and it.ingrediente_id = p_ingrediente_id and it.pedido_id is null
    and it.proveedor_id is null and s.estado in ('pendiente', 'en_compra');
  get diagnostics v_n = row_count;
  return v_n;
end $$;
revoke execute on function public.fn_agregar_proveedor_insumo(uuid, uuid, numeric, text, numeric) from public, anon;
grant execute on function public.fn_agregar_proveedor_insumo(uuid, uuid, numeric, text, numeric) to authenticated;

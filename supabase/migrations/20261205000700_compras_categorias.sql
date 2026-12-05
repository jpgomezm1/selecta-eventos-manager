-- Facturas de compra: cada línea es un insumo (con su receta y costo) o un gasto con categoría.
-- Las categorías son las del margen por evento (CATEGORIAS_COSTO) más las de gastos generales.
--   · proveedores.categoria_compra: qué vende normalmente (flores, alquiler, aseo…); null = insumos de cocina.
--   · proveedor_producto_insumo.categoria: lo aprendido por producto.
--   · facturas_compra_items.categoria: se calcula sola al entrar y al asociar (trigger).
--   · la cuenta por pagar toma la categoría que más pesa en la factura.

alter table public.proveedores add column if not exists categoria_compra text;
alter table public.proveedor_producto_insumo add column if not exists categoria text;
alter table public.facturas_compra_items add column if not exists categoria text;

create or replace function public.fn_categoria_item_compra(p_proveedor uuid, p_codigo text, p_descripcion text, p_ingrediente uuid)
returns text
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
declare v text; v_prov text;
begin
  select categoria into v from public.proveedor_producto_insumo
  where proveedor_id = p_proveedor and clave = public.fn_clave_producto(p_codigo, p_descripcion) and categoria is not null;
  if v is not null then return v; end if;
  select categoria_compra into v_prov from public.proveedores where id = p_proveedor;
  if p_ingrediente is not null then
    return case when v_prov = 'Bebidas' then 'Bebidas' else 'Materias primas / Alimentos' end;
  end if;
  if p_descripcion ~* '(transporte|env[ií]o|domicilio|flete)' then return 'Transporte y fletes'; end if;
  if p_descripcion ~* '(impuesto.*bolsa|inter[eé]s(es)?\s+(por\s+)?mora|intereses)' then return 'Gastos administrativos'; end if;
  return v_prov;
end;
$$;
revoke execute on function public.fn_categoria_item_compra(uuid, text, text, uuid) from public, anon;
grant execute on function public.fn_categoria_item_compra(uuid, text, text, uuid) to authenticated;

-- Trigger: categoría de la línea. Una línea sin insumo que cae en una categoría de gasto queda
-- resuelta ("ignorado" = no es insumo de cocina) y deja de aparecer en "por asociar".
create or replace function public.tg_categoria_item_compra()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare v_prov uuid;
begin
  select proveedor_id into v_prov from public.facturas_compra where id = new.factura_id;
  if new.ingrediente_id is not null then
    new.categoria := public.fn_categoria_item_compra(v_prov, new.codigo, new.descripcion, new.ingrediente_id);
  elsif tg_op = 'INSERT' or new.categoria is null or new.asociado is distinct from old.asociado then
    new.categoria := coalesce(public.fn_categoria_item_compra(v_prov, new.codigo, new.descripcion, null),
                              case when new.asociado = 'ignorado' then 'Otros' end);
    if new.categoria is not null and new.asociado is null then new.asociado := 'ignorado'; end if;
  end if;
  return new;
end;
$$;
drop trigger if exists tg_categoria_item_compra on public.facturas_compra_items;
create trigger tg_categoria_item_compra before insert or update of ingrediente_id, asociado, categoria
  on public.facturas_compra_items for each row execute function public.tg_categoria_item_compra();

-- La cuenta por pagar de la factura toma la categoría que más pesa.
create or replace function public._fn_categoria_cxp_factura(p_factura uuid)
returns void
language sql
security definer
set search_path = public, pg_temp
as $$
  update public.cuentas_por_pagar c set categoria = x.categoria, updated_at = now()
  from (select f.cuenta_por_pagar_id id,
               (select coalesce(i.categoria, 'Materias primas / Alimentos') from public.facturas_compra_items i
                where i.factura_id = f.id group by 1 order by sum(abs(coalesce(i.subtotal, 0))) desc limit 1) categoria
        from public.facturas_compra f where f.id = p_factura) x
  where c.id = x.id and x.categoria is not null and c.categoria is distinct from x.categoria;
$$;
revoke execute on function public._fn_categoria_cxp_factura(uuid) from public, anon, authenticated;

create or replace function public.tg_categoria_cxp_factura()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  perform public._fn_categoria_cxp_factura(new.factura_id);
  return null;
end;
$$;
drop trigger if exists tg_categoria_cxp_factura on public.facturas_compra_items;
create trigger tg_categoria_cxp_factura after insert or update of categoria
  on public.facturas_compra_items for each row execute function public.tg_categoria_cxp_factura();

-- Clasificar un producto como gasto (no insumo) y aprenderlo para ese proveedor.
create or replace function public.fn_clasificar_item_compra(p_item uuid, p_categoria text)
returns integer
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare it record; v_clave text; v_n int;
begin
  if not public.has_any_role('{admin,compras,finanzas}'::public.user_role[]) then
    raise exception 'Sin permiso para clasificar compras' using errcode = '42501';
  end if;
  if nullif(trim(p_categoria), '') is null then raise exception 'Elige la categoría' using errcode = '22023'; end if;
  select i.*, f.proveedor_id into it from public.facturas_compra_items i join public.facturas_compra f on f.id = i.factura_id where i.id = p_item;
  if it.id is null then raise exception 'No existe ese producto de factura'; end if;
  v_clave := public.fn_clave_producto(it.codigo, it.descripcion);
  if it.proveedor_id is not null then
    insert into public.proveedor_producto_insumo (proveedor_id, clave, ingrediente_id, factor, ignorar, categoria, actualizado_por, updated_at)
    values (it.proveedor_id, v_clave, null, null, true, trim(p_categoria), auth.uid(), now())
    on conflict (proveedor_id, clave) do update set ingrediente_id = null, factor = null, ignorar = true,
      categoria = excluded.categoria, actualizado_por = excluded.actualizado_por, updated_at = now();
  end if;
  update public.facturas_compra_items i set ingrediente_id = null, factor = null, categoria = trim(p_categoria),
    asociado = case when i.id = p_item then 'ignorado' else coalesce(nullif(i.asociado, 'aprendido'), 'ignorado') end
  from public.facturas_compra f
  where f.id = i.factura_id
    and (i.id = p_item or (f.proveedor_id = it.proveedor_id and public.fn_clave_producto(i.codigo, i.descripcion) = v_clave
                           and (i.asociado is null or i.asociado in ('aprendido', 'ignorado'))));
  get diagnostics v_n = row_count;
  if it.ingrediente_id is not null then perform public._fn_actualizar_costo_insumo(it.ingrediente_id); end if;
  return v_n;
end;
$$;
revoke execute on function public.fn_clasificar_item_compra(uuid, text) from public, anon;
grant execute on function public.fn_clasificar_item_compra(uuid, text) to authenticated;

-- Qué vende normalmente un proveedor (lo que no se asocie a un insumo cae ahí).
create or replace function public.fn_categoria_proveedor_compra(p_proveedor uuid, p_categoria text)
returns integer
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare v_n int;
begin
  if not public.has_any_role('{admin,compras,finanzas}'::public.user_role[]) then
    raise exception 'Sin permiso' using errcode = '42501';
  end if;
  update public.proveedores set categoria_compra = nullif(trim(p_categoria), '') where id = p_proveedor;
  -- Recalcula las líneas sin insumo que no se clasificaron a mano (el trigger les pone la categoría nueva).
  update public.facturas_compra_items i set categoria = null, asociado = null
  from public.facturas_compra f where f.id = i.factura_id and f.proveedor_id = p_proveedor
    and i.ingrediente_id is null and (i.asociado is null or i.asociado = 'ignorado') and not exists (
      select 1 from public.proveedor_producto_insumo m where m.proveedor_id = p_proveedor
        and m.clave = public.fn_clave_producto(i.codigo, i.descripcion) and (m.categoria is not null or m.ignorar));
  get diagnostics v_n = row_count;
  return v_n;
end;
$$;
revoke execute on function public.fn_categoria_proveedor_compra(uuid, text) from public, anon;
grant execute on function public.fn_categoria_proveedor_compra(uuid, text) to authenticated;

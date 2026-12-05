-- Subidas de precio contra el MISMO producto del mismo proveedor (no contra otra presentación del
-- insumo) y contra la mediana de sus últimas 3 compras, para que un precio raro aislado no dispare
-- el aviso. Un salto de más del doble se marca "revisar": casi siempre es la unidad (caja vs unidad).
-- Además: la caja de PERA 80 del 30-nov se facturó con la unidad de la pera suelta (factor 18000 = 80 × 225 g).
update public.facturas_compra_items set factor = 18000
where descripcion = 'PERA 80' and unidad = 'CA' and precio_unitario >= 20000 and factor <> 18000;
select public._fn_actualizar_costo_insumo(id) from public.ingredientes_catalogo where nombre = 'Pera';

drop function if exists public.fn_subidas_precio(integer, numeric);
drop function if exists public._fn_subidas_precio(integer, numeric);

create function public._fn_subidas_precio(p_dias integer, p_umbral numeric)
returns table(ingrediente_id uuid, insumo text, unidad text, descripcion text, proveedor text, fecha date, factura_id uuid,
              costo_actual numeric, costo_referencia numeric, compras_referencia integer, cambio numeric, revisar boolean)
language sql
stable security definer
set search_path = public, pg_temp
as $$
  select s.*, s.cambio >= 1 from (
    select distinct on (v.ingrediente_id, v.proveedor_id, public.fn_clave_producto(i.codigo, i.descripcion))
           v.ingrediente_id, ic.nombre::text, ic.unidad::text, v.descripcion, v.proveedor, v.fecha, v.factura_id,
           round(v.costo_unitario_base, 2) as costo_actual, round(r.mediana, 2) as costo_referencia, r.n as compras_referencia,
           round(v.costo_unitario_base / r.mediana - 1, 4) as cambio
    from public.v_precios_insumo v
    join public.facturas_compra_items i on i.id = v.item_id
    join public.ingredientes_catalogo ic on ic.id = v.ingrediente_id
    cross join lateral (
      select percentile_cont(0.5) within group (order by y.costo_unitario_base)::numeric as mediana, count(*)::int as n
      from (select x.costo_unitario_base from public.v_precios_insumo x
            join public.facturas_compra_items xi on xi.id = x.item_id
            where x.ingrediente_id = v.ingrediente_id and x.proveedor_id is not distinct from v.proveedor_id
              and public.fn_clave_producto(xi.codigo, xi.descripcion) = public.fn_clave_producto(i.codigo, i.descripcion)
              and x.fecha < v.fecha and x.costo_unitario_base > 0
            order by x.fecha desc limit 3) y) r
    where v.fecha >= current_date - p_dias and v.costo_unitario_base > 0 and r.mediana > 0
    order by v.ingrediente_id, v.proveedor_id, public.fn_clave_producto(i.codigo, i.descripcion), v.fecha desc
  ) s
  where s.cambio >= p_umbral
  order by s.cambio desc;
$$;
revoke execute on function public._fn_subidas_precio(integer, numeric) from public, anon, authenticated;

create function public.fn_subidas_precio(p_dias integer default 7, p_umbral numeric default 0.10)
returns table(ingrediente_id uuid, insumo text, unidad text, descripcion text, proveedor text, fecha date, factura_id uuid,
              costo_actual numeric, costo_referencia numeric, compras_referencia integer, cambio numeric, revisar boolean)
language sql
stable security definer
set search_path = public, pg_temp
as $$
  select * from public._fn_subidas_precio(p_dias, p_umbral)
  where public.has_any_role('{admin,compras,finanzas}'::public.user_role[]);
$$;
revoke execute on function public.fn_subidas_precio(integer, numeric) from public, anon;
grant execute on function public.fn_subidas_precio(integer, numeric) to authenticated;

create or replace function public.fn_aviso_diario_compras()
returns integer
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_fact int; v_total numeric; v_asociar int; v_vencen int; v_vencen_monto numeric;
  v_subidas text; v_nsub int; v_revisar text; v_nrev int; v_titulo text; v_cuerpo text[] := '{}'; v_n int;
  fmt constant text := 'FM999G999G999G990';
begin
  -- Facturas que entraron del correo en las últimas 24 h (y llegaron al correo hace menos de 3 días,
  -- para que una recarga del historial no dispare el aviso).
  select count(*), coalesce(sum(total), 0) into v_fact, v_total from public.facturas_compra
  where created_at > now() - interval '24 hours' and coalesce(recibido_at, created_at) > now() - interval '3 days'
    and estado = 'registrada' and tipo = 'factura';
  select count(distinct (f.proveedor_id, public.fn_clave_producto(i.codigo, i.descripcion))) into v_asociar
  from public.facturas_compra_items i join public.facturas_compra f on f.id = i.factura_id where i.asociado is null;
  select count(*), coalesce(sum(monto), 0) into v_vencen, v_vencen_monto from public.cuentas_por_pagar
  where estado = 'pendiente' and origen = 'factura_compra' and vencimiento between current_date and current_date + 7;

  select count(*) filter (where not revisar),
         string_agg(format('%s +%s %% (%s)', insumo, round(cambio * 100), proveedor), ', ' order by cambio desc) filter (where not revisar and rn <= 4),
         count(*) filter (where revisar),
         string_agg(format('%s (%s)', insumo, proveedor), ', ') filter (where revisar)
  into v_nsub, v_subidas, v_nrev, v_revisar
  from (select s.*, row_number() over (partition by s.revisar order by s.cambio desc) rn from public._fn_subidas_precio(1, 0.10) s) x;

  if v_fact = 0 and v_nsub = 0 and v_nrev = 0 then return 0; end if;

  v_titulo := case when v_fact > 0
    then format('Compras: %s %s del correo ($%s)', v_fact, case when v_fact = 1 then 'factura nueva' else 'facturas nuevas' end,
                replace(to_char(v_total, fmt), ',', '.'))
    else 'Compras: cambios de precio' end;
  if v_nsub > 0 then
    v_cuerpo := v_cuerpo || format('%s %s más de 10 %%: %s%s', v_nsub, case when v_nsub = 1 then 'insumo subió' else 'insumos subieron' end,
                                   v_subidas, case when v_nsub > 4 then '…' else '' end);
  end if;
  if v_nrev > 0 then
    v_cuerpo := v_cuerpo || format('Revisar la unidad (el precio salta a más del doble): %s', v_revisar);
  end if;
  if v_asociar > 0 then
    v_cuerpo := v_cuerpo || format('%s %s por asociar', v_asociar, case when v_asociar = 1 then 'producto' else 'productos' end);
  end if;
  if v_vencen > 0 then
    v_cuerpo := v_cuerpo || format('$%s vencen esta semana (%s %s)', replace(to_char(v_vencen_monto, fmt), ',', '.'), v_vencen,
                                   case when v_vencen = 1 then 'factura' else 'facturas' end);
  end if;

  insert into public.notificaciones (user_id, titulo, cuerpo, enlace)
  select distinct ur.user_id, v_titulo, array_to_string(v_cuerpo, ' · '), '/compras?tab=facturas'
  from public.user_roles ur where ur.role in ('admin', 'compras');
  get diagnostics v_n = row_count;
  return v_n;
end;
$$;
revoke execute on function public.fn_aviso_diario_compras() from public, anon, authenticated;

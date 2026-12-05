-- Avisos diarios de compras: facturas nuevas del correo, productos por asociar, insumos que
-- subieron más de 10 % frente a la compra anterior y lo que vence en la semana.
-- Un solo aviso por persona (compras y admin) a las 7:30 a. m., y solo si hay algo nuevo.

-- Subidas de precio: la compra más reciente de cada insumo en la ventana contra la anterior (antes de IVA).
create or replace function public._fn_subidas_precio(p_dias integer, p_umbral numeric)
returns table(ingrediente_id uuid, insumo text, unidad text, proveedor text, fecha date, factura_id uuid,
              costo_actual numeric, costo_anterior numeric, proveedor_anterior text, fecha_anterior date, cambio numeric)
language sql
stable security definer
set search_path = public, pg_temp
as $$
  select s.* from (
    select distinct on (v.ingrediente_id)
           v.ingrediente_id, ic.nombre as insumo, ic.unidad::text as unidad, v.proveedor, v.fecha, v.factura_id,
           round(v.costo_unitario_base, 2) as costo_actual, round(a.costo_unitario_base, 2) as costo_anterior,
           a.proveedor as proveedor_anterior, a.fecha as fecha_anterior,
           round(v.costo_unitario_base / a.costo_unitario_base - 1, 4) as cambio
    from public.v_precios_insumo v
    join public.ingredientes_catalogo ic on ic.id = v.ingrediente_id
    cross join lateral (select x.costo_unitario_base, x.proveedor, x.fecha from public.v_precios_insumo x
                        where x.ingrediente_id = v.ingrediente_id and x.fecha < v.fecha and x.costo_unitario_base > 0
                        order by x.fecha desc limit 1) a
    where v.fecha >= current_date - p_dias and v.costo_unitario_base > 0
    order by v.ingrediente_id, v.fecha desc, v.costo_unitario_base desc
  ) s
  where s.cambio >= p_umbral
  order by s.cambio desc;
$$;
revoke execute on function public._fn_subidas_precio(integer, numeric) from public, anon, authenticated;

create or replace function public.fn_subidas_precio(p_dias integer default 7, p_umbral numeric default 0.10)
returns table(ingrediente_id uuid, insumo text, unidad text, proveedor text, fecha date, factura_id uuid,
              costo_actual numeric, costo_anterior numeric, proveedor_anterior text, fecha_anterior date, cambio numeric)
language sql
stable security definer
set search_path = public, pg_temp
as $$
  select * from public._fn_subidas_precio(p_dias, p_umbral)
  where public.has_any_role('{admin,compras,finanzas}'::public.user_role[]);
$$;
revoke execute on function public.fn_subidas_precio(integer, numeric) from public, anon;
grant execute on function public.fn_subidas_precio(integer, numeric) to authenticated;

-- El resumen del día (lo llama el cron; sin sesión).
create or replace function public.fn_aviso_diario_compras()
returns integer
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_fact int; v_total numeric; v_asociar int; v_vencen int; v_vencen_monto numeric;
  v_subidas text; v_nsub int; v_titulo text; v_cuerpo text[] := '{}'; v_n int;
  fmt constant text := 'FM999G999G999G990';
begin
  -- Facturas que entraron del correo en las últimas 24 h (recibidas en el correo hace menos de 3 días,
  -- para que una recarga del historial no dispare el aviso).
  select count(*), coalesce(sum(total), 0) into v_fact, v_total from public.facturas_compra
  where created_at > now() - interval '24 hours' and coalesce(recibido_at, created_at) > now() - interval '3 days'
    and estado = 'registrada' and tipo = 'factura';
  select count(distinct (f.proveedor_id, public.fn_clave_producto(i.codigo, i.descripcion))) into v_asociar
  from public.facturas_compra_items i join public.facturas_compra f on f.id = i.factura_id where i.asociado is null;
  select count(*), coalesce(sum(monto), 0) into v_vencen, v_vencen_monto from public.cuentas_por_pagar
  where estado = 'pendiente' and origen = 'factura_compra' and vencimiento between current_date and current_date + 7;
  select count(*), string_agg(format('%s +%s %% (%s)', insumo, round(cambio * 100), proveedor), ', ' order by cambio desc)
         filter (where rn <= 4)
  into v_nsub, v_subidas
  from (select s.*, row_number() over (order by s.cambio desc) rn from public._fn_subidas_precio(1, 0.10) s) x;

  if v_fact = 0 and v_nsub = 0 then return 0; end if;

  v_titulo := case when v_fact > 0
    then format('Compras: %s %s del correo ($%s)', v_fact, case when v_fact = 1 then 'factura nueva' else 'facturas nuevas' end,
                replace(to_char(v_total, fmt), ',', '.'))
    else 'Compras: subieron precios' end;
  if v_nsub > 0 then
    v_cuerpo := v_cuerpo || format('%s %s más de 10 %%: %s%s', v_nsub, case when v_nsub = 1 then 'insumo subió' else 'insumos subieron' end,
                                   v_subidas, case when v_nsub > 4 then '…' else '' end);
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

-- 7:30 a. m. de Bogotá (12:30 UTC).
select cron.unschedule('aviso-diario-compras') where exists (select 1 from cron.job where jobname = 'aviso-diario-compras');
select cron.schedule('aviso-diario-compras', '30 12 * * *', 'select public.fn_aviso_diario_compras()');

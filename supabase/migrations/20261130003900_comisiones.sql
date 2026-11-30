-- Reporte de comisiones (F1.6.5): liquidación mensual por comercial sobre lo
-- cobrado (abonos del mes aplicados a facturas de sus eventos). % y base
-- parametrizables. El comercial ve lo suyo; finanzas y admin, todo.

insert into public.parametros (clave, valor, alcance, area, descripcion, unidad, valor_por_defecto)
select * from (values
  ('comision_pct', '3'::jsonb, 'global', 'Comercial', 'Porcentaje de comisión del comercial sobre lo cobrado (provisional: confirmar)', '%', '3'::jsonb),
  ('comision_base_sin_iva', '1'::jsonb, 'global', 'Comercial', 'La comisión se calcula sobre lo cobrado sin IVA (1) o con IVA (0)', '1 = sin IVA · 0 = con IVA', '1'::jsonb)
) v(clave, valor, alcance, area, descripcion, unidad, def)
where not exists (select 1 from public.parametros p where p.clave = v.clave and p.alcance = 'global');

-- Detalle por abono del mes. p_mes: cualquier día del mes.
create or replace function public.fn_comisiones_detalle(p_mes date)
returns table (
  comercial_id uuid, comercial_nombre text, factura_id uuid, numero text, cliente_nombre text, evento_nombre text,
  abono_fecha date, abono_tipo text, cobrado numeric, base numeric, pct numeric, comision numeric
)
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  with p as (
    select date_trunc('month', p_mes)::date as desde,
           (date_trunc('month', p_mes) + interval '1 month')::date as hasta,
           coalesce((public.get_parametro('comision_pct'))::numeric, 3) as pct,
           coalesce((public.get_parametro('comision_base_sin_iva'))::numeric, 1) = 1 as sin_iva
  )
  select co.comercial_id, pf.nombre, f.id, f.numero, cl.nombre, ev.nombre_evento,
         a.fecha, coalesce(a.tipo, 'pago'), a.monto,
         round(case when p.sin_iva and coalesce(co.modo_iva, 'sumado_indicado') in ('sumado_visible', 'sumado_indicado', 'incluido')
                    then a.monto / (1 + coalesce((public.get_parametro('iva_pct', jsonb_build_object('emisora_id', f.empresa_emisora_id)))::numeric, 19) / 100)
                    else a.monto end),
         case when co.comercial_id is null then 0 else p.pct end,
         case when co.comercial_id is null then 0 else round(round(case when p.sin_iva and coalesce(co.modo_iva, 'sumado_indicado') in ('sumado_visible', 'sumado_indicado', 'incluido')
                          then a.monto / (1 + coalesce((public.get_parametro('iva_pct', jsonb_build_object('emisora_id', f.empresa_emisora_id)))::numeric, 19) / 100)
                          else a.monto end) * p.pct / 100) end
  from p
  join public.factura_abonos a on a.fecha >= p.desde and a.fecha < p.hasta
  join public.facturas_venta f on f.id = a.factura_id and not f.anulada
  join public.clientes cl on cl.id = f.cliente_id
  left join public.eventos ev on ev.id = f.evento_id
  left join public.cotizacion_versiones cv on cv.id = ev.cotizacion_version_id
  left join public.cotizaciones co on co.id = cv.cotizacion_id
  left join public.perfiles pf on pf.user_id = co.comercial_id
  where public.has_any_role('{admin,finanzas}'::public.user_role[])
     or (public.has_role('comercial') and co.comercial_id = auth.uid())
  order by pf.nombre nulls last, a.fecha, f.numero;
$$;
revoke execute on function public.fn_comisiones_detalle(date) from public, anon;
grant execute on function public.fn_comisiones_detalle(date) to authenticated;

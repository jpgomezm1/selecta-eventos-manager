-- Cuenta por pagar de las facturas del Gmail:
--   · de contado (PaymentMeans 1) nace pagada, igual que la recepción de contado;
--   · toma la categoría que más pesa en la factura (antes quedaba "insumos" porque se creaba después de las líneas);
--   · no se duplica con la de la recepción en bodega: misma factura del mismo proveedor = una sola cuenta.

create or replace function public.fn_mismo_numero_factura(a text, b text)
returns boolean
language sql
immutable
set search_path = public, pg_temp
as $$
  select a is not null and b is not null and (
    regexp_replace(upper(a), '[^A-Z0-9]', '', 'g') = regexp_replace(upper(b), '[^A-Z0-9]', '', 'g')
    or (length(regexp_replace(a, '\D', '', 'g')) >= 3
        and ltrim(regexp_replace(a, '\D', '', 'g'), '0') = ltrim(regexp_replace(b, '\D', '', 'g'), '0')));
$$;

do $$
declare d text;
begin
  d := pg_get_functiondef('public.fn_ingresar_factura_compra(text,jsonb,text,text,timestamptz,text,text)'::regprocedure);
  if position('fn_mismo_numero_factura' in d) = 0 then
    d := replace(d, $a$  if v_tipo = 'factura' and (d->>'total')::numeric > 0 then
    insert into public.cuentas_por_pagar$a$, $a$  -- ¿Bodega ya registró esta factura al recibir el pedido? Entonces es la misma cuenta.
  select c.id into v_cxp from public.cuentas_por_pagar c
  where c.origen = 'recepcion' and c.proveedor_id = v_prov and public.fn_mismo_numero_factura(c.numero_factura, d->>'numero')
  order by c.created_at desc limit 1;
  if v_cxp is not null then
    update public.cuentas_por_pagar set factura_path = coalesce(factura_path, p_pdf_path, p_xml_path), updated_at = now() where id = v_cxp;
    update public.facturas_compra set cuenta_por_pagar_id = v_cxp where id = v_fact;
  elsif v_tipo = 'factura' and (d->>'total')::numeric > 0 then
    insert into public.cuentas_por_pagar$a$);
    d := replace(d, $a$      case when v_corte is not null and v_fecha < v_corte then 'pagada' else 'pendiente' end,
      case when v_corte is not null and v_fecha < v_corte then v_fecha end,
      coalesce(p_pdf_path, p_xml_path), 'insumos',
      case when v_corte is not null and v_fecha < v_corte then 'Factura del histórico: se asume pagada' end)$a$,
      $a$      case when (v_corte is not null and v_fecha < v_corte) or d->>'forma_pago' = 'contado' then 'pagada' else 'pendiente' end,
      case when (v_corte is not null and v_fecha < v_corte) or d->>'forma_pago' = 'contado' then coalesce(v_fecha, current_date) end,
      coalesce(p_pdf_path, p_xml_path), 'insumos',
      case when v_corte is not null and v_fecha < v_corte then 'Factura del histórico: se asume pagada'
           when d->>'forma_pago' = 'contado' then 'De contado según la factura electrónica' end)$a$);
    d := replace(d, $a$    update public.facturas_compra set cuenta_por_pagar_id = v_cxp where id = v_fact;
  end if;$a$, $a$    update public.facturas_compra set cuenta_por_pagar_id = v_cxp where id = v_fact;
    perform public._fn_categoria_cxp_factura(v_fact);
  end if;$a$);
    if position('fn_mismo_numero_factura' in d) = 0 or position('_fn_categoria_cxp_factura' in d) = 0
       or position('De contado según la factura' in d) = 0 then
      raise exception 'el reemplazo en fn_ingresar_factura_compra no aplicó';
    end if;
    execute d;
  end if;

  -- Recepción en bodega: si la factura ya llegó por el Gmail, se usa esa cuenta.
  d := pg_get_functiondef('public.fn_cxp_desde_recepcion(uuid)'::regprocedure);
  if position('fn_mismo_numero_factura' in d) = 0 then
    d := replace(d, $a$  v_monto := coalesce(r.total_factura,$a$, $a$  select c.id into v_id from public.cuentas_por_pagar c
  where c.origen = 'factura_compra' and c.proveedor_id = r.proveedor_id and c.recepcion_id is null
    and public.fn_mismo_numero_factura(c.numero_factura, r.numero_factura)
  order by c.created_at desc limit 1;
  if v_id is not null then
    update public.cuentas_por_pagar set recepcion_id = r.id, updated_at = now() where id = v_id;
    return v_id;
  end if;
  v_monto := coalesce(r.total_factura,$a$);
    if position('fn_mismo_numero_factura' in d) = 0 then raise exception 'el reemplazo en fn_cxp_desde_recepcion no aplicó'; end if;
    execute d;
  end if;
end $$;

-- Las de contado que ya entraron como pendientes.
update public.cuentas_por_pagar c set estado = 'pagada', pagado_at = c.fecha_factura, notas = 'De contado según la factura electrónica', updated_at = now()
from public.facturas_compra f
where f.cuenta_por_pagar_id = c.id and f.forma_pago = 'contado' and c.estado = 'pendiente' and c.origen = 'factura_compra';

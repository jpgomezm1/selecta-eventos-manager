-- B2 · Contado y crédito reales. Los 182 proveedores estaban "de contado" aunque 1.340 facturas
-- electrónicas dicen crédito, así que una recepción de bodega nacía pagada y la deuda no se veía.
--   1. Datos: proveedor con la mayoría de sus facturas a crédito → crédito, con la mediana de días de
--      esas facturas (30 si las facturas no traen vencimiento). Queda anotado en `notas`.
--   2. Cada factura que llega enseña: si dice crédito y el proveedor estaba de contado, pasa a crédito.
--   3. Si bodega registró la compra como de contado y luego llega la factura diciendo crédito (después
--      del corte), la cuenta vuelve a pendiente con el vencimiento de la factura.

with f as (
  select proveedor_id, forma_pago, vencimiento - fecha dias from public.facturas_compra where tipo = 'factura'
), p as (
  select proveedor_id, count(*) filter (where forma_pago = 'credito') cred, count(*) filter (where forma_pago = 'contado') cont,
         percentile_disc(0.5) within group (order by dias) filter (where forma_pago = 'credito' and dias > 0) med
  from f group by 1
)
update public.proveedores pr
set condicion_pago = 'credito', dias_credito = coalesce(p.med, 30), updated_at = now(),
    notas = concat_ws(E'\n', pr.notas, format('Crédito a %s días inferido de %s facturas electrónicas (2026-12-06)%s', coalesce(p.med, 30), p.cred,
                      case when p.med is null then '; las facturas no traen vencimiento: se supusieron 30 días' else '' end))
from p
where p.proveedor_id = pr.id and p.cred > p.cont and pr.condicion_pago is distinct from 'credito';

do $$
declare d text; n text;
begin
  d := pg_get_functiondef('public.fn_ingresar_factura_compra'::regproc);
  n := replace(d,
$q$    update public.facturas_compra set cuenta_por_pagar_id = v_cxp where id = v_fact;
  elsif v_tipo = 'factura'$q$,
$q$    update public.facturas_compra set cuenta_por_pagar_id = v_cxp where id = v_fact;
    -- Bodega la registró de contado pero la factura dice crédito: vuelve a pendiente.
    if v_tipo = 'factura' and d->>'forma_pago' = 'credito' and (v_corte is null or v_fecha >= v_corte)
       and exists (select 1 from public.cuentas_por_pagar where id = v_cxp and metodo_pago = 'contado') then
      delete from public.cxp_pagos q where q.cxp_id = v_cxp and q.tipo = 'pago' and q.notas = 'Pagada al registrarse'
        and not public._fn_ya_conciliado('cxp_pago', q.id);
      if found then
        update public.cuentas_por_pagar
        set vencimiento = coalesce(v_venc, coalesce(v_fecha, current_date) + coalesce(nullif(v_dias, 0), 30)), metodo_pago = null,
            notas = concat_ws(' · ', notas, 'La factura electrónica dice crédito: queda pendiente'), updated_at = now()
        where id = v_cxp;
      end if;
    end if;
  elsif v_tipo = 'factura'$q$);
  n := replace(n,
$q$  insert into public.gmail_mensajes (message_id, recibido_at, remitente, asunto, estado, factura_compra_id)
  values (p_message_id, p_recibido_at, p_remitente, p_asunto, 'factura', v_fact);$q$,
$q$  -- La factura enseña la condición del proveedor: crédito con los días que trae.
  if v_tipo = 'factura' and d->>'forma_pago' = 'credito' then
    update public.proveedores
    set condicion_pago = 'credito', dias_credito = case when v_venc > v_fecha then v_venc - v_fecha else coalesce(nullif(dias_credito, 0), 30) end,
        notas = concat_ws(E'\n', notas, 'Pasa a crédito por la factura ' || (d->>'numero') || ' (' || to_char(current_date, 'DD/MM/YYYY') || ')'),
        updated_at = now()
    where id = v_prov and condicion_pago is distinct from 'credito';
  end if;

  insert into public.gmail_mensajes (message_id, recibido_at, remitente, asunto, estado, factura_compra_id)
  values (p_message_id, p_recibido_at, p_remitente, p_asunto, 'factura', v_fact);$q$);
  if n = d or n !~ 'queda pendiente' or n !~ 'Pasa a crédito por la factura' then
    raise exception 'No se aplicó el cambio en fn_ingresar_factura_compra';
  end if;
  execute n;
end $$;

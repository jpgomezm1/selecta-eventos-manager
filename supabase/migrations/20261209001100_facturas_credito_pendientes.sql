-- 2026-12-09 · Pedido de JP: las facturas que llegan al Gmail deben salir en Cuentas por pagar para
-- programar su pago. `compras_pagadas_hasta` estaba en 2027-01-01, así que todo entraba como pagado.
--
-- 1. El corte de inventario se separa del de pagos: `compras_inventario_desde` (2027-01-01, cuando los
--    eventos empiezan a vivir en la app) decide desde cuándo la factura entra sola al inventario.
-- 2. `compras_pagadas_hasta` pasa a hoy: lo que llegue desde hoy entra pendiente (el contado sigue naciendo pagado).
-- 3. Decisión de JP: las facturas a crédito que todavía no vencen se reabren (se quita el pago supuesto)
--    con el vencimiento de la factura. Las de contado y las ya vencidas siguen pagadas.

insert into public.parametros (clave, valor, valor_por_defecto, alcance, area, descripcion, unidad)
select 'compras_inventario_desde', '"2027-01-01"'::jsonb, '"2027-01-01"'::jsonb, 'global', 'Compras',
       'Las facturas de compra del correo con fecha desde este día entran solas al inventario y al costo de los eventos', 'fecha'
where not exists (select 1 from public.parametros where clave = 'compras_inventario_desde' and alcance = 'global');

do $$
declare v_def text := pg_get_functiondef('public._fn_factura_al_inventario'::regproc); v_nueva text;
begin
  v_nueva := replace(v_def,
    $a$v_corte date := nullif(public.get_parametro('compras_pagadas_hasta') #>> '{}', '')::date;$a$,
    $b$v_corte date := coalesce(nullif(public.get_parametro('compras_inventario_desde') #>> '{}', '')::date,
                              nullif(public.get_parametro('compras_pagadas_hasta') #>> '{}', '')::date);$b$);
  if v_nueva = v_def then raise exception '_fn_factura_al_inventario: el reemplazo no aplicó'; end if;
  execute v_nueva;
end $$;

update public.parametros set valor = '"2026-12-09"'::jsonb, updated_at = now(),
  descripcion = 'Las facturas de compra del correo con fecha anterior a este día se registraron como pagadas (las de crédito sin vencer al 2026-12-09 se reabrieron)'
where clave = 'compras_pagadas_hasta' and alcance = 'global';

-- Reabrir las de crédito sin vencer: fuera el pago supuesto (el trigger devuelve la cuenta a pendiente).
create temp table _reabrir on commit drop as
select c.id cxp_id, f.vencimiento
from public.facturas_compra f join public.cuentas_por_pagar c on c.id = f.cuenta_por_pagar_id
where f.forma_pago = 'credito' and f.vencimiento >= date '2026-12-09' and c.estado = 'pagada'
  and not exists (select 1 from public.banco_movimientos b where b.cxp_pago_ids && array(select p.id from public.cxp_pagos p where p.cxp_id = c.id));

delete from public.cxp_pagos p using _reabrir r where p.cxp_id = r.cxp_id and p.tipo = 'pago';
update public.cuentas_por_pagar c set vencimiento = r.vencimiento, pagado_at = null, metodo_pago = null
from _reabrir r where c.id = r.cxp_id;

do $$
declare n int; m int;
begin
  select count(*) into n from _reabrir;
  select count(*) into m from _reabrir r join public.cuentas_por_pagar c on c.id = r.cxp_id where c.estado <> 'pendiente';
  if m > 0 then raise exception '% de % cuentas no quedaron pendientes', m, n; end if;
  raise notice 'Reabiertas: %', n;
end $$;

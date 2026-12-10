-- Borra la simulación [SIM] cargada el 2026-12-09 (clientes, personal, cotizaciones, eventos,
-- compras, recepciones, menaje, liquidación, facturas y avisos) y devuelve el stock real.
-- Uso: pegar entero en el SQL Editor. Para probar sin borrar, dejar la última línea "raise exception".
do $do$
declare
  v_ev uuid[]; v_cot uuid[]; v_ped uuid[]; v_rec uuid[]; v_mov uuid; v_cxp uuid[]; v_fact uuid[]; v_liq uuid[]; v_rem uuid[];
  v_menmov uuid[]; r record; v_n int;
begin
  select array_agg(id) into v_ev from eventos where nombre_evento like '[SIM]%';
  select array_agg(id) into v_cot from cotizaciones where nombre_cotizacion like '[SIM]%';
  select array_agg(distinct pedido_id) into v_ped from solicitud_compra_items i join solicitudes_compra s on s.id = i.solicitud_id
    where s.evento_id = any(v_ev) and i.pedido_id is not null;
  select array_agg(id) into v_rec from recepciones_compra where pedido_id = any(v_ped);
  select array_agg(id) into v_cxp from cuentas_por_pagar where numero_factura like 'SIM-FC-%';
  select array_agg(id) into v_fact from facturas_venta where evento_id = any(v_ev);
  select array_agg(distinct l.liquidacion_id) into v_liq from liquidacion_lineas l join evento_personal x on x.id = l.evento_personal_id where x.evento_id = any(v_ev);
  select array_agg(id) into v_rem from bodega_remisiones where evento_id = any(v_ev);

  -- 1. Insumos: revertir las entradas de las recepciones simuladas (devuelve el stock) y borrar la compra
  for v_mov in select distinct m.id from inventario_movimientos m where m.notas like 'Recepción del pedido%' and m.notas like '%SIM-FC-%' loop
    -- signo -1: deshace una entrada (por defecto la función devuelve un consumo). Borra el movimiento.
    perform public._fn_revertir_movimiento(v_mov, -1);
  end loop;
  delete from insumo_reservas where evento_id = any(v_ev);
  delete from compra_costo_eventos where evento_id = any(v_ev) or recepcion_item_id in (select id from recepcion_compra_items where recepcion_id = any(v_rec));
  delete from cxp_pagos where cxp_id = any(v_cxp);
  delete from recepcion_compra_items where recepcion_id = any(v_rec);
  delete from recepciones_compra where id = any(v_rec);
  delete from cuentas_por_pagar where id = any(v_cxp);
  update solicitud_compra_items set pedido_id = null where pedido_id = any(v_ped);
  delete from pedido_compra_items where pedido_id = any(v_ped);
  delete from pedidos_compra where id = any(v_ped);
  delete from solicitud_compra_items where solicitud_id in (select id from solicitudes_compra where evento_id = any(v_ev));
  delete from solicitudes_compra where evento_id = any(v_ev);

  -- 2. Menaje: devolver lo que se dio por perdido o roto y borrar despachos y conteos
  select array_agg(id) into v_menmov from menaje_movimientos where evento_id = any(v_ev);
  for r in select mi.menaje_id, sum(coalesce(mi.merma, 0) + coalesce(mi.faltante, 0)) perdido
           from menaje_mov_items mi join menaje_movimientos m on m.id = mi.movimiento_id
           where m.id = any(v_menmov) and m.tipo = 'ingreso' and m.estado = 'confirmado' group by 1 loop
    update menaje_catalogo set stock_total = stock_total + r.perdido where id = r.menaje_id;
  end loop;
  -- al borrar el evento estos movimientos solo se desligan: se borran aquí
  delete from menaje_mov_items where movimiento_id = any(v_menmov);
  delete from menaje_movimientos where id = any(v_menmov);

  -- 3. Personal y nómina
  -- si se pagó: comprobantes por persona (registro_pagos queda con liquidacion_id null si no se borra)
  delete from registro_pago_eventos where registro_pago_id in (select id from registro_pagos where liquidacion_id = any(v_liq));
  delete from registro_pagos where liquidacion_id = any(v_liq);
  delete from liquidacion_descuentos where liquidacion_id = any(v_liq);
  delete from liquidacion_lineas where liquidacion_id = any(v_liq);
  delete from liquidaciones where id = any(v_liq);

  -- 4. Facturas y pagos de clientes
  delete from factura_abonos where factura_id = any(v_fact) or cuota_id in (select id from evento_cuotas where evento_id = any(v_ev));
  delete from recaudos where cliente_id in (select id from clientes where nombre like '[SIM]%');
  update evento_cuotas set factura_id = null where evento_id = any(v_ev);
  delete from facturas_venta where id = any(v_fact);

  -- 5. Rutas aprobadas de la simulación (las paradas guardan el nombre del evento, no su id)
  delete from rutas where id in (select ruta_id from ruta_paradas where evento like '[SIM]%');

  -- 6. Eventos (el resto cuelga de ellos) y cotizaciones
  delete from eventos where id = any(v_ev);
  delete from cotizaciones where id = any(v_cot);
  delete from personal where nombre_completo like '[SIM]%';
  delete from clientes where nombre like '[SIM]%';
  delete from notificaciones where titulo like '%[SIM]%' or cuerpo like '%[SIM]%';

  get diagnostics v_n = row_count;
  raise notice 'Simulación borrada';
  raise exception 'PRUEBA EN SECO OK: borra esta línea para borrar de verdad';
end $do$;

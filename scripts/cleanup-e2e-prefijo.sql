-- Limpieza de datos de prueba E2E por prefijo de nombre.
-- Borra cotizaciones, eventos, clientes y facturas cuyo nombre empiece con
-- "[E2E]" o "[UX]", con todo lo que cuelga de ellos, y revierte el stock de
-- insumos que hayan sumado sus compras y la merma de menaje que hayan descontado.
-- Uso: pegar en el SQL Editor (o ejecutar por MCP). Idempotente.

do $$
declare
  v_eventos uuid[];
  v_cotiz uuid[];
begin
  select coalesce(array_agg(id), '{}') into v_eventos
  from public.eventos where nombre_evento like '[E2E]%' or nombre_evento like '[UX]%';

  select coalesce(array_agg(id), '{}') into v_cotiz
  from public.cotizaciones where nombre_cotizacion like '[E2E]%' or nombre_cotizacion like '[UX]%';

  -- 1. Revertir stock de insumos sumado por compras de estos eventos
  update public.ingredientes_catalogo i
  set stock_actual = greatest(0, coalesce(i.stock_actual, 0) - x.cant)
  from (
    select mi.ingrediente_id, sum(mi.cantidad) as cant
    from public.inventario_mov_items mi
    join public.inventario_movimientos m on m.id = mi.movimiento_id
    where m.evento_id = any(v_eventos) and m.tipo = 'compra' and m.estado = 'confirmado'
    group by 1
  ) x
  where i.id = x.ingrediente_id;
  delete from public.inventario_movimientos where evento_id = any(v_eventos);

  -- 2. Revertir merma y faltante de menaje descontados por devoluciones confirmadas
  update public.menaje_catalogo c
  set stock_total = c.stock_total + x.perdido
  from (
    select mi.menaje_id, sum(coalesce(mi.merma, 0) + coalesce(mi.faltante, 0)) as perdido
    from public.menaje_mov_items mi
    join public.menaje_movimientos m on m.id = mi.movimiento_id
    where m.evento_id = any(v_eventos) and m.tipo = 'ingreso' and m.estado = 'confirmado'
    group by 1
  ) x
  where c.id = x.menaje_id and x.perdido > 0;
  delete from public.menaje_movimientos where evento_id = any(v_eventos);

  -- 3a. Pagos hechos a cuotas de estos eventos (sin factura no tienen a dónde ir)
  delete from public.factura_abonos where cuota_id in (select id from public.evento_cuotas where evento_id = any(v_eventos));

  -- 3. Facturas de prueba (abonos en cascada)
  delete from public.facturas_venta
  where numero like 'E2E%'
     or evento_id = any(v_eventos)
     or cliente_id in (select id from public.clientes where nombre like '[E2E]%' or nombre like '[UX]%');

  -- 4. Eventos (requerimientos, personal, órdenes, reservas y consumos en cascada)
  delete from public.evento_personal where evento_id = any(v_eventos);
  delete from public.eventos where id = any(v_eventos);

  -- 4b. Aprobaciones y avisos de prueba
  delete from public.aprobaciones
  where entidad_id in (select id from public.cotizacion_versiones where cotizacion_id = any(v_cotiz))
     or entidad_id = any(v_eventos) or motivo like '%[E2E]%';
  delete from public.notificaciones where cuerpo like '%[E2E]%' or cuerpo like 'Opción A: cliente frecuente%';

  -- 5. Cotizaciones (versiones, ítems, lugares, links y auditoría en cascada)
  delete from public.cotizacion_personal_asignaciones
  where cotizacion_version_id in (select id from public.cotizacion_versiones where cotizacion_id = any(v_cotiz));
  delete from public.cotizaciones where id = any(v_cotiz);

  -- 6. Perfiles y clientes de prueba
  delete from public.perfiles where nombre like '[E2E]%' or nombre like '[UX]%';
  delete from public.clientes where nombre like '[E2E]%' or nombre like '[UX]%';

  raise notice 'Limpieza E2E: % eventos, % cotizaciones', coalesce(array_length(v_eventos, 1), 0), coalesce(array_length(v_cotiz, 1), 0);
end $$;

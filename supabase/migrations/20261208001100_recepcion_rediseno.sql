-- Recorrido R5 · recepción.
-- #40 La cuenta por pagar de una recepción nace con categoría (la del proveedor o Materias primas / Alimentos),
--     empresa que paga (la de los eventos del pedido si es una sola; si no, Selecta) y evento (si el pedido es de uno solo).
-- #42 Si llegó un sustituto (plátano verde por maduro), cocina lo descuenta cuando la receta pide el original y no hay.
do $$
declare d text; n text;
begin
  d := pg_get_functiondef('public.fn_cxp_desde_recepcion'::regproc);
  n := replace(d, $a$declare r record; pr record; v_monto numeric; v_id uuid;$a$,
                  $b$declare r record; pr record; v_monto numeric; v_id uuid; v_eventos uuid[]; v_emp uuid; v_cat text;$b$);
  n := replace(n, $a$  v_monto := coalesce(r.total_factura,$a$, $b$  select array_agg(distinct so.evento_id) filter (where so.evento_id is not null) into v_eventos
  from public.solicitud_compra_items sci join public.solicitudes_compra so on so.id = sci.solicitud_id
  where sci.pedido_id = r.pedido_id;
  select case when count(distinct e.empresa_emisora_id) = 1 then min(e.empresa_emisora_id::text)::uuid end into v_emp
  from public.eventos e where e.id = any(coalesce(v_eventos, '{}')) and e.empresa_emisora_id is not null;
  v_emp := coalesce(v_emp, (select id from public.empresas_emisoras where nombre ilike 'selecta%' order by nombre limit 1));
  v_cat := coalesce(nullif(pr.categoria_compra, ''), 'Materias primas / Alimentos');
  v_monto := coalesce(r.total_factura,$b$);
  n := replace(n, $a$insert into public.cuentas_por_pagar (proveedor_id, origen, recepcion_id, numero_factura, fecha_factura, monto, vencimiento,
                                        estado, pagado_at, metodo_pago, notas)
  values (r.proveedor_id, 'recepcion', r.id, r.numero_factura, r.fecha, v_monto,$a$,
    $b$insert into public.cuentas_por_pagar (proveedor_id, origen, recepcion_id, numero_factura, fecha_factura, monto, vencimiento,
                                        estado, pagado_at, metodo_pago, notas, categoria, empresa_emisora_id, evento_id)
  values (r.proveedor_id, 'recepcion', r.id, r.numero_factura, r.fecha, v_monto,$b$);
  n := replace(n, $a$          case when pr.condicion_pago = 'credito' then null else 'De contado (registrada con la recepción)' end)
  on conflict (recepcion_id) do nothing$a$,
    $b$          case when pr.condicion_pago = 'credito' then null else 'De contado (registrada con la recepción)' end,
          v_cat, v_emp, case when cardinality(v_eventos) = 1 then v_eventos[1] end)
  on conflict (recepcion_id) do nothing$b$);
  -- Si la cuenta ya existía por la factura del correo, completa lo que le falte.
  n := replace(n, $a$    update public.cuentas_por_pagar set recepcion_id = r.id, updated_at = now() where id = v_id;$a$,
    $b$    select array_agg(distinct so.evento_id) filter (where so.evento_id is not null) into v_eventos
    from public.solicitud_compra_items sci join public.solicitudes_compra so on so.id = sci.solicitud_id
    where sci.pedido_id = r.pedido_id;
    update public.cuentas_por_pagar set recepcion_id = r.id, updated_at = now(),
      evento_id = coalesce(evento_id, case when cardinality(v_eventos) = 1 then v_eventos[1] end),
      empresa_emisora_id = coalesce(empresa_emisora_id, (select case when count(distinct e.empresa_emisora_id) = 1 then min(e.empresa_emisora_id::text)::uuid end
                                                        from public.eventos e where e.id = any(coalesce(v_eventos, '{}'))),
                                    (select id from public.empresas_emisoras where nombre ilike 'selecta%' order by nombre limit 1))
    where id = v_id;$b$);
  if n = d or n not like '%v_cat, v_emp%' or n not like '%evento_id = coalesce(evento_id%' then
    raise exception 'fn_cxp_desde_recepcion: el reemplazo no aplicó';
  end if;
  execute n;

  d := pg_get_functiondef('public.fn_aplicar_consumo_produccion'::regproc);
  n := replace(d, $a$declare pr record; it record; v_stock numeric; v_desc numeric; v_mov uuid; r record; v_pend numeric; k numeric;$a$,
                  $b$declare pr record; it record; v_stock numeric; v_desc numeric; v_mov uuid; r record; v_pend numeric; k numeric;
        v_falta numeric; su record; v_ss numeric;$b$);
  n := replace(n, $a$    update public.produccion_insumos set descontado = v_desc where id = it.id;
$a$, $b$    update public.produccion_insumos set descontado = v_desc where id = it.id;

    -- Sustituto recibido para estos eventos (llegó otro insumo en lugar del pedido): cubre lo que falta del original.
    v_falta := it.cantidad_usada - v_desc;
    for su in
      select ir.evento_id, ir.ingrediente_id, ir.cantidad from public.insumo_reservas ir join public.eventos e on e.id = ir.evento_id
      where ir.evento_id = any(pr.eventos)
        and ir.ingrediente_id in (select rci.ingrediente_id from public.recepcion_compra_items rci
                                  join public.compra_costo_eventos cce on cce.recepcion_item_id = rci.id and cce.evento_id = ir.evento_id
                                  where rci.sustituye_ingrediente_id = it.ingrediente_id)
      order by e.fecha_evento
    loop
      exit when v_falta <= 0.0005;
      select coalesce(stock_actual, 0) into v_ss from public.ingredientes_catalogo where id = su.ingrediente_id for update;
      k := least(v_falta, su.cantidad, greatest(v_ss, 0));
      continue when k <= 0;
      update public.ingredientes_catalogo set stock_actual = v_ss - k where id = su.ingrediente_id;
      insert into public.inventario_mov_items (movimiento_id, ingrediente_id, cantidad, costo_unitario)
      values (v_mov, su.ingrediente_id, k, coalesce((select costo_por_unidad from public.ingredientes_catalogo where id = su.ingrediente_id), 0));
      if su.cantidad - k <= 0.0005 then
        delete from public.insumo_reservas where evento_id = su.evento_id and ingrediente_id = su.ingrediente_id;
      else
        update public.insumo_reservas set cantidad = cantidad - k, updated_at = now() where evento_id = su.evento_id and ingrediente_id = su.ingrediente_id;
      end if;
      v_falta := v_falta - k;
    end loop;
$b$);
  if n = d or n not like '%v_falta := it.cantidad_usada - v_desc%' then raise exception 'fn_aplicar_consumo_produccion: el reemplazo no aplicó'; end if;
  execute n;
end $$;

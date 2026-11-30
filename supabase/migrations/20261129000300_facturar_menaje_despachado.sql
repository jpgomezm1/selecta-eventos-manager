-- Facturar el menaje despachado, no el cotizado (backlog F0.2.6).
--
-- En la prueba E2E se cotizaron 200 copas, se despacharon 180 y el cierre
-- seguía cobrando las 200. Ahora el reporte resta, cuando ya hubo despacho,
-- el alquiler del menaje cotizado que no salió:
--   (cantidad cotizada − cantidad despachada) × precio de alquiler cotizado.
-- Antes del despacho no hay ajuste (todavía no se sabe qué saldrá).

create or replace function public.fn_reporte_facturacion_evento(p_evento_id uuid)
returns jsonb
language plpgsql
set search_path = public, pg_temp
as $function$
declare
  v_cotizado numeric := 0;
  v_perdido  numeric := 0;
  v_extras   numeric := 0;
  v_no_desp  numeric := 0;
  v_hubo_despacho boolean;
  v_menaje   jsonb   := '[]'::jsonb;
  v_cargos   jsonb   := '[]'::jsonb;
  v_no_desp_items jsonb := '[]'::jsonb;
begin
  if not exists (select 1 from public.eventos where id = p_evento_id) then
    raise exception 'El evento no existe' using errcode = '22023';
  end if;

  select coalesce(c.total_cotizado, 0) into v_cotizado
  from public.eventos e
  join public.cotizacion_versiones cv on cv.id = e.cotizacion_version_id
  join public.cotizaciones c          on c.id = cv.cotizacion_id
  where e.id = p_evento_id;

  v_hubo_despacho := exists (
    select 1 from public.menaje_movimientos
    where evento_id = p_evento_id and tipo = 'salida' and estado = 'confirmado'
  );

  with salida as (
    select mi.menaje_id, sum(mi.cantidad) as despachado
    from public.menaje_movimientos mm
    join public.menaje_mov_items mi on mi.movimiento_id = mm.id
    where mm.evento_id = p_evento_id and mm.tipo = 'salida' and mm.estado = 'confirmado'
    group by mi.menaje_id
  ),
  ingreso as (
    select mi.menaje_id,
           sum(mi.cantidad)              as devuelto,
           sum(coalesce(mi.merma, 0))    as merma,
           sum(coalesce(mi.faltante, 0)) as faltante,
           string_agg(distinct mi.causa, ', ')             as causas,
           string_agg(distinct nullif(mi.nota, ''), ' · ') as notas
    from public.menaje_movimientos mm
    join public.menaje_mov_items mi on mi.movimiento_id = mm.id
    where mm.evento_id = p_evento_id and mm.tipo = 'ingreso' and mm.estado = 'confirmado'
    group by mi.menaje_id
  ),
  detalle as (
    select
      mc.id, mc.nombre, mc.categoria, mc.unidad, mc.costo_reposicion,
      coalesce(s.despachado, 0) as despachado,
      coalesce(i.devuelto, 0)   as devuelto,
      coalesce(i.merma, 0)      as merma,
      coalesce(i.faltante, 0)   as faltante,
      i.causas, i.notas,
      (coalesce(i.merma, 0) + coalesce(i.faltante, 0)) * mc.costo_reposicion as valor_perdido
    from salida s
    full outer join ingreso i on i.menaje_id = s.menaje_id
    join public.menaje_catalogo mc on mc.id = coalesce(s.menaje_id, i.menaje_id)
  )
  select
    coalesce(jsonb_agg(jsonb_build_object(
      'menaje_id', d.id, 'nombre', d.nombre, 'categoria', d.categoria, 'unidad', d.unidad,
      'despachado', d.despachado, 'devuelto', d.devuelto,
      'merma', d.merma, 'faltante', d.faltante,
      'costo_reposicion', d.costo_reposicion, 'valor_perdido', d.valor_perdido,
      'causas', d.causas, 'notas', d.notas
    ) order by d.valor_perdido desc, d.nombre), '[]'::jsonb),
    coalesce(sum(d.valor_perdido), 0)
  into v_menaje, v_perdido
  from detalle d;

  -- Menaje cotizado que no salió de bodega (solo si ya hubo despacho).
  if v_hubo_despacho then
    with despachado as (
      select mi.menaje_id, sum(mi.cantidad) as cant
      from public.menaje_movimientos mm
      join public.menaje_mov_items mi on mi.movimiento_id = mm.id
      where mm.evento_id = p_evento_id and mm.tipo = 'salida' and mm.estado = 'confirmado'
      group by mi.menaje_id
    ),
    falta as (
      select r.menaje_id, r.nombre, r.cantidad as cotizado, coalesce(d.cant, 0) as despachado,
             greatest(0, r.cantidad - coalesce(d.cant, 0)) as no_despachado,
             r.precio_alquiler
      from public.evento_requerimiento_menaje r
      left join despachado d on d.menaje_id = r.menaje_id
      where r.evento_id = p_evento_id
    )
    select
      coalesce(jsonb_agg(jsonb_build_object(
        'menaje_id', f.menaje_id, 'nombre', f.nombre, 'cotizado', f.cotizado,
        'despachado', f.despachado, 'no_despachado', f.no_despachado,
        'precio_alquiler', f.precio_alquiler, 'valor', f.no_despachado * f.precio_alquiler
      ) order by f.nombre) filter (where f.no_despachado > 0), '[]'::jsonb),
      coalesce(sum(f.no_despachado * f.precio_alquiler), 0)
    into v_no_desp_items, v_no_desp
    from falta f;
  end if;

  select
    coalesce(jsonb_agg(jsonb_build_object(
      'id', ca.id, 'concepto', ca.concepto, 'cantidad', ca.cantidad,
      'precio_unitario', ca.precio_unitario, 'subtotal', ca.subtotal,
      'ocurrido_at', ca.ocurrido_at, 'notas', ca.notas
    ) order by ca.ocurrido_at), '[]'::jsonb),
    coalesce(sum(ca.subtotal), 0)
  into v_cargos, v_extras
  from public.evento_cargos_adicionales ca
  where ca.evento_id = p_evento_id;

  return jsonb_build_object(
    'evento', (
      select jsonb_build_object(
        'id', e.id, 'nombre', e.nombre_evento, 'fecha', e.fecha_evento,
        'ubicacion', e.ubicacion, 'estado_liquidacion', e.estado_liquidacion
      ) from public.eventos e where e.id = p_evento_id
    ),
    'cliente', (
      select jsonb_build_object('nombre', cl.nombre, 'documento', coalesce(cl.nit, cl.cedula))
      from public.eventos e
      join public.cotizacion_versiones cv on cv.id = e.cotizacion_version_id
      join public.cotizaciones c          on c.id = cv.cotizacion_id
      left join public.clientes cl        on cl.id = c.cliente_id
      where e.id = p_evento_id
    ),
    'cotizado', v_cotizado,
    'menaje_no_despachado', v_no_desp,
    'menaje_no_despachado_items', v_no_desp_items,
    'menaje_perdido', v_perdido,
    'consumos_adicionales', v_extras,
    'total_a_facturar', v_cotizado - v_no_desp + v_perdido + v_extras,
    'menaje', v_menaje,
    'cargos', v_cargos,
    'estado', jsonb_build_object(
      'hubo_despacho', v_hubo_despacho,
      'hubo_devolucion', exists (
        select 1 from public.menaje_movimientos
        where evento_id = p_evento_id and tipo = 'ingreso' and estado = 'confirmado'
      ),
      'sin_costo_reposicion', exists (
        select 1
        from public.menaje_movimientos mm
        join public.menaje_mov_items mi on mi.movimiento_id = mm.id
        join public.menaje_catalogo mc  on mc.id = mi.menaje_id
        where mm.evento_id = p_evento_id and mm.tipo = 'ingreso'
          and (coalesce(mi.merma,0) + coalesce(mi.faltante,0)) > 0
          and coalesce(mc.costo_reposicion, 0) = 0
      ),
      'ya_facturado', exists (
        select 1 from public.facturas_venta where evento_id = p_evento_id and not anulada
      )
    )
  );
end;
$function$;

revoke execute on function public.fn_reporte_facturacion_evento(uuid) from public, anon;
grant execute on function public.fn_reporte_facturacion_evento(uuid) to authenticated;

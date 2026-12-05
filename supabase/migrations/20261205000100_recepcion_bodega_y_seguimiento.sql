-- Recepción en bodega y seguimiento de compras (2026-12-05, pedido de JP).
--
-- · El rol bodega recibe los pedidos: ve los pedidos abiertos, sube la factura, registra
--   cantidades y precios (decisión de JP: bodega valida todo en el mismo paso) y ve el
--   inventario de insumos con sus movimientos.
-- · fn_seguimiento_compras: cada insumo pedido con lo que llegó, lo que falta, la fecha en que
--   se necesita y para qué eventos es. Lo usan la pestaña Seguimiento de Compras y la columna
--   "Por llegar" de Insumos.
--
-- Idempotente.

-- ── 1. Bodega en las funciones de pedidos y recepción ──────────────────────
do $mig$
declare
  v_def text;
  f record;
begin
  for f in
    select * from (values
      ('fn_registrar_recepcion', '{admin,compras}', '{admin,compras,bodega}'),
      ('fn_listar_pedidos_compra', '{admin,compras,produccion,finanzas}', '{admin,compras,produccion,finanzas,bodega}'),
      ('fn_recepciones_pedido', '{admin,compras,produccion,finanzas}', '{admin,compras,produccion,finanzas,bodega}')
    ) as t(nombre, viejo, nuevo)
  loop
    select pg_get_functiondef(p.oid) into v_def
    from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public' and p.proname = f.nombre;
    if v_def is null then
      raise exception 'No existe %', f.nombre;
    end if;
    if position('''' || f.nuevo || '''' in v_def) = 0 then
      if position('''' || f.viejo || '''' in v_def) = 0 then
        raise exception 'No se encontró el chequeo de rol en %', f.nombre;
      end if;
      execute replace(v_def, '''' || f.viejo || '''', '''' || f.nuevo || '''');
    end if;
  end loop;
end
$mig$;

-- ── 2. Bodega puede leer pedidos, recepciones, movimientos y reservas ──────
drop policy if exists leer on public.pedidos_compra;
create policy leer on public.pedidos_compra for select
  using (public.has_any_role('{admin,compras,produccion,finanzas,bodega}'::public.user_role[]));
drop policy if exists leer on public.pedido_compra_items;
create policy leer on public.pedido_compra_items for select
  using (public.has_any_role('{admin,compras,produccion,finanzas,bodega}'::public.user_role[]));
drop policy if exists leer on public.recepciones_compra;
create policy leer on public.recepciones_compra for select
  using (public.has_any_role('{admin,compras,produccion,finanzas,bodega}'::public.user_role[]));
drop policy if exists leer on public.recepcion_compra_items;
create policy leer on public.recepcion_compra_items for select
  using (public.has_any_role('{admin,compras,produccion,finanzas,bodega}'::public.user_role[]));
drop policy if exists leer on public.inventario_movimientos;
create policy leer on public.inventario_movimientos for select
  using (public.has_any_role('{admin,compras,produccion,bodega}'::public.user_role[]));
drop policy if exists leer on public.insumo_reservas;
create policy leer on public.insumo_reservas for select
  using (public.has_any_role('{admin,compras,produccion,comercial,finanzas,operaciones,bodega}'::public.user_role[]));

-- La factura la sube y la ve bodega también.
drop policy if exists "facturas-compra leer" on storage.objects;
create policy "facturas-compra leer" on storage.objects for select
  using (bucket_id = 'facturas-compra' and public.has_any_role('{admin,compras,produccion,finanzas,bodega}'::public.user_role[]));
drop policy if exists "facturas-compra subir" on storage.objects;
create policy "facturas-compra subir" on storage.objects for insert
  with check (bucket_id = 'facturas-compra' and public.has_any_role('{admin,compras,finanzas,bodega}'::public.user_role[]));

-- ── 3. Seguimiento: qué se pidió, qué llegó y qué falta ────────────────────
-- Pedidos enviados o recibidos en parte, y los recibidos/cerrados de los últimos p_dias días.
create or replace function public.fn_seguimiento_compras(p_dias int default 30)
returns table (
  item_id uuid, pedido_id uuid, numero text, estado text, proveedor text, telefono text,
  fecha_requerida date, enviado_at timestamptz, ultima_recepcion date,
  ingrediente_id uuid, insumo text, unidad text,
  cantidad_pedida numeric, cantidad_recibida numeric, pendiente numeric,
  costo_estimado numeric, costo_real numeric, destinos jsonb
)
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select it.id, p.id, p.numero, p.estado, pr.nombre, pr.telefono,
         p.fecha_requerida, p.enviado_at,
         (select max(r.fecha) from public.recepciones_compra r where r.pedido_id = p.id),
         i.id, i.nombre, i.unidad,
         it.cantidad_pedida, coalesce(it.cantidad_recibida, 0),
         case when p.estado in ('enviado', 'recibido_parcial') then greatest(it.cantidad_pedida - coalesce(it.cantidad_recibida, 0), 0) else 0 end,
         it.costo_estimado,
         (select sum(ri.costo_total) from public.recepcion_compra_items ri where ri.pedido_item_id = it.id),
         coalesce((
           select jsonb_agg(distinct jsonb_build_object(
                    'nombre', coalesce(e.nombre_evento, 'Prueba de menú'),
                    'fecha', coalesce(e.fecha_evento, pm.fecha)))
           from public.solicitud_compra_items si
           join public.solicitudes_compra s on s.id = si.solicitud_id
           left join public.eventos e on e.id = s.evento_id
           left join public.pruebas_menu pm on pm.id = s.prueba_menu_id
           where si.pedido_id = p.id and si.ingrediente_id = it.ingrediente_id
         ), '[]'::jsonb)
  from public.pedido_compra_items it
  join public.pedidos_compra p on p.id = it.pedido_id
  join public.proveedores pr on pr.id = p.proveedor_id
  join public.ingredientes_catalogo i on i.id = it.ingrediente_id
  where public.has_any_role('{admin,compras,produccion,finanzas,bodega}'::public.user_role[])
    and (p.estado in ('enviado', 'recibido_parcial')
         or (p.estado = 'recibido' and p.updated_at >= now() - make_interval(days => greatest(p_dias, 1))))
  order by p.fecha_requerida nulls last, p.numero, i.nombre;
$$;
revoke execute on function public.fn_seguimiento_compras(int) from public, anon;
grant execute on function public.fn_seguimiento_compras(int) to authenticated;

-- ── 4. Bodega registra la recepción pero no cambia el costo del catálogo ───
do $mig$
declare v_def text;
begin
  select pg_get_functiondef('public.fn_registrar_recepcion'::regproc) into v_def;
  if position('if p_actualizar_costos and public.has_any_role' in v_def) = 0 then
    if position('if p_actualizar_costos then' in v_def) = 0 then
      raise exception 'No se encontró el bloque de costos en fn_registrar_recepcion';
    end if;
    execute replace(v_def, 'if p_actualizar_costos then',
      'if p_actualizar_costos and public.has_any_role(''{admin,compras}''::public.user_role[]) then');
  end if;
end
$mig$;

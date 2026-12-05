-- Rol "Bodega de alimentos" (2026-12-05, decisión de JP).
--
-- Selecta tiene dos bodegas: la de menaje y mobiliario en Rionegro (rol `bodega`) y la de
-- alimentos en la 10A. La recepción de compras de insumos (20261205000100) se le había dado
-- por error a `bodega`; pasa al rol nuevo `bodega_alimentos`, que además despacha a los
-- eventos lo que sale de producción: por eso ve el plan de producción (solo lectura).
--
-- Dos pasos porque un valor nuevo de un enum no se puede usar en la misma transacción.

-- ── Paso 1 ────────────────────────────────────────────────────────────────
alter type public.user_role add value if not exists 'bodega_alimentos';

-- ── Paso 2 (aplicar aparte) ───────────────────────────────────────────────
do $mig$
declare
  v_def text;
  f record;
begin
  for f in
    select * from (values
      ('fn_registrar_recepcion', '{admin,compras,bodega}', '{admin,compras,bodega_alimentos}'),
      ('fn_listar_pedidos_compra', '{admin,compras,produccion,finanzas,bodega}', '{admin,compras,produccion,finanzas,bodega_alimentos}'),
      ('fn_recepciones_pedido', '{admin,compras,produccion,finanzas,bodega}', '{admin,compras,produccion,finanzas,bodega_alimentos}'),
      ('fn_seguimiento_compras', '{admin,compras,produccion,finanzas,bodega}', '{admin,compras,produccion,finanzas,bodega_alimentos}'),
      ('fn_plan_produccion', '{admin,produccion,compras,cocina,comercial,operaciones}', '{admin,produccion,compras,cocina,comercial,operaciones,bodega_alimentos}'),
      ('fn_pruebas_menu', '{admin,comercial,produccion,compras,finanzas}', '{admin,comercial,produccion,compras,finanzas,bodega_alimentos}')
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

drop policy if exists leer on public.pedidos_compra;
create policy leer on public.pedidos_compra for select
  using (public.has_any_role('{admin,compras,produccion,finanzas,bodega_alimentos}'::public.user_role[]));
drop policy if exists leer on public.pedido_compra_items;
create policy leer on public.pedido_compra_items for select
  using (public.has_any_role('{admin,compras,produccion,finanzas,bodega_alimentos}'::public.user_role[]));
drop policy if exists leer on public.recepciones_compra;
create policy leer on public.recepciones_compra for select
  using (public.has_any_role('{admin,compras,produccion,finanzas,bodega_alimentos}'::public.user_role[]));
drop policy if exists leer on public.recepcion_compra_items;
create policy leer on public.recepcion_compra_items for select
  using (public.has_any_role('{admin,compras,produccion,finanzas,bodega_alimentos}'::public.user_role[]));
drop policy if exists leer on public.inventario_movimientos;
create policy leer on public.inventario_movimientos for select
  using (public.has_any_role('{admin,compras,produccion,bodega_alimentos}'::public.user_role[]));
drop policy if exists leer on public.insumo_reservas;
create policy leer on public.insumo_reservas for select
  using (public.has_any_role('{admin,compras,produccion,comercial,finanzas,operaciones,bodega_alimentos}'::public.user_role[]));
drop policy if exists leer on public.producciones;
create policy leer on public.producciones for select
  using (public.has_any_role('{admin,produccion,cocina,compras,finanzas,operaciones,bodega_alimentos}'::public.user_role[]));

drop policy if exists "facturas-compra leer" on storage.objects;
create policy "facturas-compra leer" on storage.objects for select
  using (bucket_id = 'facturas-compra' and public.has_any_role('{admin,compras,produccion,finanzas,bodega_alimentos}'::public.user_role[]));
drop policy if exists "facturas-compra subir" on storage.objects;
create policy "facturas-compra subir" on storage.objects for insert
  with check (bucket_id = 'facturas-compra' and public.has_any_role('{admin,compras,finanzas,bodega_alimentos}'::public.user_role[]));

-- El mensaje de la recepción nombra a quién le toca.
do $mig$
declare v_def text;
begin
  select pg_get_functiondef('public.fn_registrar_recepcion'::regproc) into v_def;
  if position('Solo compras registra recepciones.' in v_def) > 0 then
    execute replace(v_def, 'Solo compras registra recepciones.', 'Solo compras o la bodega de alimentos registran recepciones.');
  end if;
end
$mig$;

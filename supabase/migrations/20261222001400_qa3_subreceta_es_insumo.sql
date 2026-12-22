-- QA3 #5 (22-dic): una sub-receta nueva del recetario no llegaba al inventario (ni stock ni producción): el
-- único camino que funciona es el insumo con receta_id + rinde (como Pesto). Ahora toda sub-receta con rinde
-- tiene su insumo automático; el nombre y el rinde se mantienen al editar (el rinde aprendido no se pisa).
create or replace function public.trg_subreceta_insumo()
returns trigger language plpgsql security definer set search_path to 'public', 'pg_temp' as $$
declare u text; f numeric := 1; v_id uuid;
begin
  if not coalesce(new.es_subreceta, false) or coalesce(new.porciones_receta, 0) <= 0 then return new; end if;
  u := lower(coalesce(trim(new.rendimiento_unidad), ''));
  if u in ('kg', 'kilo', 'kilos') then u := 'gr'; f := 1000;
  elsif u in ('g', 'gr', 'gramo', 'gramos', 'grs') then u := 'gr';
  elsif u in ('l', 'lt', 'lts', 'litro', 'litros') then u := 'ml'; f := 1000;
  elsif u in ('ml', 'cc', 'mililitros') then u := 'ml';
  else u := 'und'; end if;

  select id into v_id from public.ingredientes_catalogo where receta_id = new.id;
  if v_id is null then
    insert into public.ingredientes_catalogo (nombre, unidad, costo_por_unidad, stock_actual, receta_id, rinde_receta, rinde_aprendido, proveedor)
    values (new.nombre, u, 0, 0, new.id, new.porciones_receta * f, false, 'Producción propia')
    returning id into v_id;
  else
    update public.ingredientes_catalogo
    set nombre = case when proveedor = 'Producción propia' then new.nombre else nombre end,
        rinde_receta = case when rinde_aprendido then rinde_receta else new.porciones_receta * f end
    where id = v_id and ((proveedor = 'Producción propia' and nombre is distinct from new.nombre) or (not rinde_aprendido and rinde_receta is distinct from new.porciones_receta * f));
  end if;
  update public.ingredientes_catalogo set costo_por_unidad = coalesce(public._fn_costo_preparacion(id), costo_por_unidad) where id = v_id;
  return new;
end;
$$;
revoke execute on function public.trg_subreceta_insumo() from public, anon, authenticated;

drop trigger if exists trg_subreceta_insumo on public.platos_catalogo;
create trigger trg_subreceta_insumo after insert or update of es_subreceta, porciones_receta, rendimiento_unidad, nombre
  on public.platos_catalogo for each row execute function public.trg_subreceta_insumo();

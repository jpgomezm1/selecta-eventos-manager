-- Importador del inventario de bodega (F1.3.2). Crea o actualiza por nombre
-- (sin distinguir mayúsculas), todo o nada. Precios vacíos no pisan los que
-- ya había; un ítem dado de baja con el mismo nombre se reactiva.
create or replace function public.fn_importar_inventario(p_filas jsonb)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  f jsonb;
  v_id uuid;
  n_crea int := 0;
  n_act int := 0;
begin
  if not public.has_any_role('{admin,bodega}'::public.user_role[]) then
    raise exception 'Solo bodega o administración importan el inventario.' using errcode = '42501';
  end if;
  if jsonb_typeof(p_filas) <> 'array' or jsonb_array_length(p_filas) = 0 then
    raise exception 'El archivo no trae filas.' using errcode = '22023';
  end if;
  if jsonb_array_length(p_filas) > 2000 then
    raise exception 'Máximo 2.000 filas por archivo.' using errcode = '22023';
  end if;

  for f in select * from jsonb_array_elements(p_filas) loop
    if coalesce(btrim(f->>'nombre'), '') = '' then
      raise exception 'Hay una fila sin nombre.' using errcode = '22023';
    end if;
    select id into v_id from public.menaje_catalogo
    where lower(btrim(nombre)) = lower(btrim(f->>'nombre'))
    order by activo desc, created_at limit 1;

    if v_id is null then
      insert into public.menaje_catalogo (
        nombre, tipo_bodega, categoria, unidad, stock_total, precio_alquiler, costo_reposicion,
        embalaje_nombre, unidades_por_embalaje, volumen_embalaje_m3, peso_embalaje_kg,
        ubicacion_bodega, dias_lavado, activo)
      values (
        btrim(f->>'nombre'), coalesce(f->>'tipo_bodega', 'menaje'), coalesce(nullif(btrim(f->>'categoria'), ''), 'General'),
        coalesce(nullif(btrim(f->>'unidad'), ''), 'unidad'), (f->>'stock_total')::int,
        coalesce((f->>'precio_alquiler')::numeric, 0), coalesce((f->>'costo_reposicion')::numeric, 0),
        nullif(f->>'embalaje_nombre', ''), (f->>'unidades_por_embalaje')::int, (f->>'volumen_embalaje_m3')::numeric,
        (f->>'peso_embalaje_kg')::numeric, nullif(f->>'ubicacion_bodega', ''), (f->>'dias_lavado')::int, true);
      n_crea := n_crea + 1;
    else
      update public.menaje_catalogo set
        nombre = btrim(f->>'nombre'),
        tipo_bodega = coalesce(f->>'tipo_bodega', tipo_bodega),
        categoria = coalesce(nullif(btrim(f->>'categoria'), ''), categoria),
        unidad = coalesce(nullif(btrim(f->>'unidad'), ''), unidad),
        stock_total = (f->>'stock_total')::int,
        precio_alquiler = coalesce((f->>'precio_alquiler')::numeric, precio_alquiler),
        costo_reposicion = coalesce((f->>'costo_reposicion')::numeric, costo_reposicion),
        embalaje_nombre = coalesce(nullif(f->>'embalaje_nombre', ''), embalaje_nombre),
        unidades_por_embalaje = coalesce((f->>'unidades_por_embalaje')::int, unidades_por_embalaje),
        volumen_embalaje_m3 = coalesce((f->>'volumen_embalaje_m3')::numeric, volumen_embalaje_m3),
        peso_embalaje_kg = coalesce((f->>'peso_embalaje_kg')::numeric, peso_embalaje_kg),
        ubicacion_bodega = coalesce(nullif(f->>'ubicacion_bodega', ''), ubicacion_bodega),
        dias_lavado = coalesce((f->>'dias_lavado')::int, dias_lavado),
        activo = true
      where id = v_id;
      n_act := n_act + 1;
    end if;
  end loop;

  return jsonb_build_object('creados', n_crea, 'actualizados', n_act);
end;
$$;
revoke execute on function public.fn_importar_inventario(jsonb) from public, anon;
grant execute on function public.fn_importar_inventario(jsonb) to authenticated;

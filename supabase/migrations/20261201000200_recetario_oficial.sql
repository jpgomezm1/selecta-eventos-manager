-- F2.3.8 · Recetario oficial ("RECETAS SELECTA"). Se aplica a los platos que coinciden
-- exacto por nombre: procedimiento y, solo si la app los tiene vacíos, temperatura, tiempo y
-- porciones. El "proveedor" de cada ingrediente del Excel suele ser una marca (Alpina, Badia):
-- se guarda como referencia en el ingrediente de la receta, sin crear proveedores.
-- No toca ingredientes ni cantidades. Las demás recetas van en una propuesta para revisar.

alter table public.platos_catalogo
  add column if not exists procedimiento text,
  add column if not exists recetario_oficial text;   -- nombre de la receta en el Excel de origen
alter table public.plato_ingredientes add column if not exists proveedor_referencia text;

drop table if exists public.recetario_oficial_import;

create or replace function public.fn_aplicar_receta_oficial(
  p_plato_id uuid, p_procedimiento text, p_temperatura text, p_tiempo text, p_porciones numeric,
  p_nombre_excel text, p_proveedores jsonb
)
returns int
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare v_n int := 0; x jsonb;
begin
  update public.platos_catalogo set
    procedimiento = coalesce(nullif(trim(procedimiento), ''), p_procedimiento),
    temperatura_coccion = coalesce(nullif(trim(temperatura_coccion), ''), p_temperatura),
    tiempo_preparacion = coalesce(nullif(trim(tiempo_preparacion), ''), p_tiempo),
    porciones_receta = coalesce(nullif(porciones_receta, 0), p_porciones),
    recetario_oficial = p_nombre_excel
  where id = p_plato_id;

  for x in select * from jsonb_array_elements(coalesce(p_proveedores, '[]'::jsonb)) loop
    update public.plato_ingredientes pi set proveedor_referencia = trim(x->>1)
    from public.ingredientes_catalogo ic
    where pi.plato_id = p_plato_id and ic.id = pi.ingrediente_id and pi.proveedor_referencia is null
      and public.fn_normalizar_proveedor(ic.nombre) = public.fn_normalizar_proveedor(x->>0);
    if found then v_n := v_n + 1; end if;
  end loop;
  return v_n;
end;
$$;
revoke execute on function public.fn_aplicar_receta_oficial(uuid, text, text, text, numeric, text, jsonb) from public, anon, authenticated;

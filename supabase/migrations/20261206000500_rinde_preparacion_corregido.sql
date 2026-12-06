-- Corrige _fn_aprender_rinde: lo que rinde una receta completa es lo producido ÷ cuántas
-- recetas completas se usaron; no se multiplica por las porciones del plato.

create or replace function public._fn_aprender_rinde(p_produccion uuid)
returns numeric
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare pr record; ic record; v_rinde numeric;
begin
  select * into pr from public.producciones where id = p_produccion;
  if not found then return null; end if;
  select * into ic from public.ingredientes_catalogo where receta_id = pr.receta_id and unidad = pr.unidad;
  if not found then return null; end if;
  select avg(m.rinde) into v_rinde from (
    select x.cantidad_producida / (
             select percentile_cont(0.5) within group (order by pi.cantidad_usada / i.cantidad)
             from public.produccion_insumos pi
             join public.plato_ingredientes i on i.plato_id = x.receta_id and i.ingrediente_id = pi.ingrediente_id
             where pi.produccion_id = x.id and pi.cantidad_usada > 0 and i.cantidad > 0
           ) as rinde
    from public.producciones x
    where x.receta_id = pr.receta_id and x.unidad = pr.unidad and x.cantidad_producida > 0
    order by x.created_at desc limit 3
  ) m where m.rinde > 0;
  if v_rinde is null or v_rinde <= 0 then return null; end if;
  update public.ingredientes_catalogo set rinde_receta = round(v_rinde, 1), rinde_aprendido = true where id = ic.id;
  update public.ingredientes_catalogo set costo_por_unidad = coalesce(public._fn_costo_preparacion(id), costo_por_unidad) where id = ic.id;
  return v_rinde;
end;
$$;
revoke execute on function public._fn_aprender_rinde(uuid) from public, anon, authenticated;

-- F2.3.9 · Productos de reventa (vinos, cavas, gaseosa, agua): receta de un solo insumo, la botella,
-- con su costo de compra. Así entran al costeo, a la ficha de costo y a las solicitudes de compra
-- como cualquier plato. No toca platos que ya tienen ingredientes.

alter table public.platos_catalogo add column if not exists es_reventa boolean not null default false;

create or replace function public.fn_definir_reventa(p_plato text, p_insumo text, p_costo numeric, p_proveedor text)
returns uuid
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare v_plato uuid; v_ing uuid;
begin
  select id into v_plato from public.platos_catalogo where nombre = p_plato;
  if v_plato is null then raise exception 'No existe el plato %', p_plato; end if;
  if exists (select 1 from public.plato_ingredientes pi join public.ingredientes_catalogo ic on ic.id = pi.ingrediente_id
             where pi.plato_id = v_plato and ic.nombre <> p_insumo) then
    return null;   -- ya tiene receta propia: no se toca
  end if;

  select id into v_ing from public.ingredientes_catalogo where nombre = p_insumo;
  if v_ing is null then
    insert into public.ingredientes_catalogo (nombre, unidad, costo_por_unidad, proveedor)
    values (p_insumo, 'unidad', p_costo, p_proveedor) returning id into v_ing;
  else
    update public.ingredientes_catalogo set costo_por_unidad = p_costo where id = v_ing;
  end if;

  insert into public.plato_ingredientes (plato_id, ingrediente_id, cantidad)
  select v_plato, v_ing, 1
  where not exists (select 1 from public.plato_ingredientes where plato_id = v_plato and ingrediente_id = v_ing);

  update public.platos_catalogo
     set es_reventa = true, porciones_receta = 1, rendimiento_unidad = null, sin_insumos = false
   where id = v_plato;
  return v_ing;
end;
$$;
revoke execute on function public.fn_definir_reventa(text, text, numeric, text) from public, anon, authenticated;

-- Costos de compra por botella: "ESTANDARIZACIÓN COSTOS 2025", hoja PRECIOS COMPRAS (vinos Roldán;
-- gaseosa Coca-Cola vidrio 300 ml; agua Hatsu vidrio). Cervezas: sin costo en los archivos (pendiente).
select public.fn_definir_reventa('CAVA DON ROMÁN BRUT', 'CAVA DON ROMÁN BRUT · botella', 67142, 'Roldán Gourmet');
select public.fn_definir_reventa('CAVA DON ROMÁN ROSÉ', 'CAVA DON ROMÁN ROSÉ · botella', 68001, 'Roldán Gourmet');
select public.fn_definir_reventa('CHAMPAGNE MANDOIS BRUT ORIGINE', 'CHAMPAGNE MANDOIS BRUT ORIGINE · botella', 185393, 'Roldán Gourmet');
select public.fn_definir_reventa('VINO BLANCO CHAN DE ROSAS CUVEE ALBARIÑO', 'VINO BLANCO CHAN DE ROSAS CUVEE ALBARIÑO · botella', 89971, 'Roldán Gourmet');
select public.fn_definir_reventa('VINO BLANCO MARQUÉS DE TOMARES CRIANZA', 'VINO BLANCO MARQUÉS DE TOMARES CRIANZA · botella', 78024, 'Roldán Gourmet');
select public.fn_definir_reventa('VINO BLANCO MARQUÉS DE TOMARES GRAN RVA.', 'VINO BLANCO MARQUÉS DE TOMARES GRAN RVA. · botella', 155078, 'Roldán Gourmet');
select public.fn_definir_reventa('VINO BLANCO MONTELEIVA', 'VINO BLANCO MONTELEIVA · botella', 45492, 'Roldán Gourmet');
select public.fn_definir_reventa('VINO BLANCO MONTELEIVA MEDIA', 'VINO BLANCO MONTELEIVA MEDIA · botella', 27296, 'Roldán Gourmet');
select public.fn_definir_reventa('VINO BLANCO NUESTRO VERDEJO - DO RUEDA', 'VINO BLANCO NUESTRO VERDEJO - DO RUEDA · botella', 71590, 'Roldán Gourmet');
select public.fn_definir_reventa('VINO BLANCO VIÑA OTANO', 'VINO BLANCO VIÑA OTANO · botella', 44186, 'Roldán Gourmet');
select public.fn_definir_reventa('VINO BLANCO VIÑA OTANO MEDIA', 'VINO BLANCO VIÑA OTANO MEDIA · botella', 26643, 'Roldán Gourmet');
select public.fn_definir_reventa('VINO ROSADO MONTELEIVA', 'VINO ROSADO MONTELEIVA · botella', 45555, 'Roldán Gourmet');
select public.fn_definir_reventa('VINO ROSADO VIÑA OTANO', 'VINO ROSADO VIÑA OTANO · botella', 44186, 'Roldán Gourmet');
select public.fn_definir_reventa('VINO TINTO MARQUÉS DE TOMARES CRIANZA BOTELLA', 'VINO TINTO MARQUÉS DE TOMARES CRIANZA BOTELLA · botella', 88161, 'Roldán Gourmet');
select public.fn_definir_reventa('VINO TINTO MARQUÉS DE TOMARES CRIANZA MAGNUM', 'VINO TINTO MARQUÉS DE TOMARES CRIANZA MAGNUM · botella', 154621, 'Roldán Gourmet');
select public.fn_definir_reventa('VINO TINTO MARQUÉS DE TOMARES EXCELLENCE', 'VINO TINTO MARQUÉS DE TOMARES EXCELLENCE · botella', 64383, 'Roldán Gourmet');
select public.fn_definir_reventa('VINO TINTO MARQUÉS DE TOMARES GRAN RESERVA', 'VINO TINTO MARQUÉS DE TOMARES GRAN RESERVA · botella', 158296, 'Roldán Gourmet');
select public.fn_definir_reventa('VINO TINTO MARQUÉS DE TOMARES RESERVA', 'VINO TINTO MARQUÉS DE TOMARES RESERVA · botella', 125332, 'Roldán Gourmet');
select public.fn_definir_reventa('VINO TINTO MONTELEIVA', 'VINO TINTO MONTELEIVA · botella', 44382, 'Roldán Gourmet');
select public.fn_definir_reventa('VINO TINTO MONTELEIVA CRIANZA BOTELLA', 'VINO TINTO MONTELEIVA CRIANZA BOTELLA · botella', 66934, 'Roldán Gourmet');
select public.fn_definir_reventa('VINO TINTO MONTELEIVA CRIANZA MAGNUM', 'VINO TINTO MONTELEIVA CRIANZA MAGNUM · botella', 114968, 'Roldán Gourmet');
select public.fn_definir_reventa('VINO TINTO MONTELEIVA CRIANZA MEDIA', 'VINO TINTO MONTELEIVA CRIANZA MEDIA · botella', 34517, 'Roldán Gourmet');
select public.fn_definir_reventa('VINO TINTO MONTELEIVA GRAN RESERVA', 'VINO TINTO MONTELEIVA GRAN RESERVA · botella', 113465, 'Roldán Gourmet');
select public.fn_definir_reventa('VINO TINTO MONTELEIVA JOVEN MEDIA', 'VINO TINTO MONTELEIVA JOVEN MEDIA · botella', 26741, 'Roldán Gourmet');
select public.fn_definir_reventa('VINO TINTO MONTELEIVA RESERVA', 'VINO TINTO MONTELEIVA RESERVA · botella', 89812, 'Roldán Gourmet');
select public.fn_definir_reventa('VINO TINTO NUESTRO 15 MESES', 'VINO TINTO NUESTRO 15 MESES · botella', 109802, 'Roldán Gourmet');
select public.fn_definir_reventa('VINO TINTO NUESTRO 20 MESES', 'VINO TINTO NUESTRO 20 MESES · botella', 211984, 'Roldán Gourmet');
select public.fn_definir_reventa('VINO TINTO NUESTRO 8 MESES', 'VINO TINTO NUESTRO 8 MESES · botella', 73403, 'Roldán Gourmet');
select public.fn_definir_reventa('VINO TINTO PETIT VEGA 28 MESES', 'VINO TINTO PETIT VEGA 28 MESES · botella', 219272, 'Roldán Gourmet');
select public.fn_definir_reventa('VINO TINTO PETIT VEGA 8 MESES', 'VINO TINTO PETIT VEGA 8 MESES · botella', 72531, 'Roldán Gourmet');
select public.fn_definir_reventa('VINO TINTO VIÑA OTANO CRIANZA', 'VINO TINTO VIÑA OTANO CRIANZA · botella', 68171, 'Roldán Gourmet');
select public.fn_definir_reventa('VINO TINTO VIÑA OTANO JOVEN', 'VINO TINTO VIÑA OTANO JOVEN · botella', 44601, 'Roldán Gourmet');
select public.fn_definir_reventa('VINO TINTO VIÑA OTANO JOVEN MEDIA', 'VINO TINTO VIÑA OTANO JOVEN MEDIA · botella', 26850, 'Roldán Gourmet');
select public.fn_definir_reventa('Gaseosa', 'Gaseosa Coca-Cola vidrio 300 ml', 2800, 'Coca-Cola');
select public.fn_definir_reventa('Agua natural', 'Agua Hatsu vidrio 300 ml', 1760, 'Postobón');

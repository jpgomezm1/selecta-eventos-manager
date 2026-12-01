-- F2.3.2 · Ficha de costo completa del plato, igual al Excel "ESTANDARIZACIÓN COSTOS 2025":
-- materia prima (ingredientes + sub-recetas) + empaque + mano de obra (minutos directos e
-- indirectos × costo del minuto) + CIF (% sobre lo anterior) = costo → precio sugerido =
-- costo ÷ (1 − margen), redondeado hacia arriba. Valores del Excel (Anexo B): minuto directo
-- $133,2 (5 min = $666), minuto indirecto $60 (10 min = $600), CIF 5 %, margen 43 %.

alter table public.platos_catalogo
  add column if not exists minutos_mo_directa numeric check (minutos_mo_directa >= 0),     -- por receta
  add column if not exists minutos_mo_indirecta numeric check (minutos_mo_indirecta >= 0), -- por receta
  add column if not exists costo_empaque numeric check (costo_empaque >= 0);               -- por porción

insert into public.parametros (clave, valor, alcance, area, descripcion, unidad, valor_por_defecto)
select * from (values
  ('mo_costo_minuto_directa', '133.2'::jsonb, 'global', 'Precios', 'Costo de un minuto de mano de obra directa en cocina (Excel de costos: 5 min = $666)', '$/min', '133.2'::jsonb),
  ('mo_costo_minuto_indirecta', '60'::jsonb, 'global', 'Precios', 'Costo de un minuto de mano de obra indirecta (Excel de costos: 10 min = $600)', '$/min', '60'::jsonb),
  ('cif_pct', '5'::jsonb, 'global', 'Precios', 'Costos indirectos de fabricación (servicios públicos) sobre materia prima, empaque y mano de obra', '%', '5'::jsonb),
  ('precio_redondeo', '1000'::jsonb, 'global', 'Precios', 'El precio sugerido de un plato se redondea hacia arriba a este múltiplo', '$', '1000'::jsonb)
) v(clave, valor, alcance, area, descripcion, unidad, def)
where not exists (select 1 from public.parametros p where p.clave = v.clave and p.alcance = 'global');

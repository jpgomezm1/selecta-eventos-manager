-- Unidades UBL que usan los proveedores reales: 58 (kilogramo neto), KG, LT.
create or replace function public.fn_factor_ubl(p_ubl text, p_unidad_insumo text)
returns numeric
language sql
immutable
as $$
  select case
    when lower(p_unidad_insumo) = 'gr' then
      case upper(coalesce(p_ubl, '')) when 'KGM' then 1000 when '58' then 1000 when 'KG' then 1000 when 'GRM' then 1 when 'LBR' then 500 else null end
    when lower(p_unidad_insumo) = 'ml' then
      case upper(coalesce(p_ubl, '')) when 'LTR' then 1000 when 'LT' then 1000 when 'MLT' then 1 else null end
    when lower(p_unidad_insumo) in ('und', 'unidad') then
      case when upper(coalesce(p_ubl, '')) in ('NIU', '94', 'EA', 'H87', 'UN', 'C62', 'U', 'UND') then 1 else null end
    else null end::numeric
$$;

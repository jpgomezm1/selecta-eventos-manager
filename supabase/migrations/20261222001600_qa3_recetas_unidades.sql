-- QA3 #4 (22-dic): tres recetas daban pérdida absurda porque un insumo por unidad tenía la cantidad escrita
-- como si fueran gramos (120 wafles, 60 pandebonos, 120 Oreo y 1,2 kg de chocolate para UNA porción).
-- Supuesto de cocina (anotado en notas, receta por confirmar para que Lucas la revise):
--   Wafles de pandebono: 1 wafle por porción.
--   Variedad de quesos y jamones: 2 pandebonos por porción.
--   Milhoja de chocolate y helado: 3 galletas Oreo, 40 g de chocolate y 80 g de helado por porción.
do $$
declare n int;
begin
  update plato_ingredientes pi set cantidad = x.c
  from (values ('894de2fe-1bbf-4521-bfb1-5c67356df50c'::uuid, 'Waffles Pandebono', 120::numeric, 1::numeric),
               ('88fafe3b-44cc-4af8-b50a-7f8eef950e91', 'Pandebono', 60, 2),
               ('d9c5ce85-fd5f-40e8-9814-cc06efe0bd84', 'Galleta Oreo', 120, 3),
               ('d9c5ce85-fd5f-40e8-9814-cc06efe0bd84', 'Chocolate', 1200, 40),
               ('d9c5ce85-fd5f-40e8-9814-cc06efe0bd84', 'Helado', 12, 80)) x(plato, ing, antes, c),
       ingredientes_catalogo i
  where pi.plato_id = x.plato and i.id = pi.ingrediente_id and i.nombre = x.ing and pi.cantidad = x.antes;
  get diagnostics n = row_count;
  if n <> 5 then raise exception 'Se esperaban 5 renglones y fueron %', n; end if;

  update platos_catalogo set receta_por_confirmar = true,
    notas = concat_ws(E'\n', nullif(notas, ''), '[QA3 22-dic] Cantidades corregidas por supuesto (estaban en gramos en un insumo por unidad): ' ||
      case id when '894de2fe-1bbf-4521-bfb1-5c67356df50c' then '1 wafle por porción.'
              when '88fafe3b-44cc-4af8-b50a-7f8eef950e91' then '2 pandebonos por porción.'
              else '3 galletas Oreo, 40 g de chocolate y 80 g de helado por porción.' end || ' Confirmar con cocina.')
  where id in ('894de2fe-1bbf-4521-bfb1-5c67356df50c', '88fafe3b-44cc-4af8-b50a-7f8eef950e91', 'd9c5ce85-fd5f-40e8-9814-cc06efe0bd84');
end $$;

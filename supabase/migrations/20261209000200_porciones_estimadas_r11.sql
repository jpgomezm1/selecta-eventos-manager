-- Recorrido R11 · #29 Recetas sin porciones ("se asume que rinde 1"). Supuestos, marcados con porciones_estimadas:
-- · Las que pesan hasta 1,5 kg en total están escritas por porción: rinden 1.
-- · Las grandes se estiman por peso total ÷ porción típica (entrada ~180 g, bowl ~200 g, fuerte ~350 g, bebida ~230 ml).
-- tg_porciones_confirmadas apaga la marca al cambiar las porciones: primero las porciones, luego la marca.
create temp table _r11_porciones (id uuid, porciones int, nota text) on commit drop;
insert into _r11_porciones values
  ('14f5dc79-3deb-4eda-b5a1-4647707bea40', 15, 'Porciones estimadas (recorrido R11): 2,75 kg ÷ ~180 g de entrada.'),
  ('d4df039b-e9c1-47f5-8e8c-29006e5ec7ac', 13, 'Porciones estimadas (recorrido R11): 2,67 kg ÷ ~200 g de mini bowl.'),
  ('2b2b2839-388a-4230-b5bb-307bd514ae62', 7,  'Porciones estimadas (recorrido R11): 2,45 kg ÷ ~350 g de plato fuerte.'),
  ('63bccba9-912d-4268-96e0-04981e33814e', 10, 'Porciones estimadas (recorrido R11): 2,3 l ÷ ~230 ml por vaso.'),
  ('d205650a-8339-4b04-9579-54a5a53c8a27', 9,  'Porciones estimadas (recorrido R11): 2 l ÷ ~230 ml por copa.'),
  ('4c0b36c7-8e44-400d-8778-c43af0307a1b', 9,  'Porciones estimadas (recorrido R11): 1,75 kg ÷ ~200 g de mini bowl.'),
  ('cb05238e-ded5-49e6-9674-4abc385f2646', 5,  'Porciones estimadas (recorrido R11): 1,71 kg ÷ ~350 g de plato fuerte.');
insert into _r11_porciones
select p.id, 1, 'Porciones estimadas (recorrido R11): la receta está escrita por porción (pesa poco), rinde 1.'
from public.platos_catalogo p
where p.porciones_receta is null and p.id not in (select id from _r11_porciones)
  and exists (select 1 from public.plato_ingredientes pi where pi.plato_id = p.id)
  and coalesce((select sum(case when lower(i.unidad) in ('kg','l','lt','litro') then pi.cantidad*1000 when lower(i.unidad) in ('gr','g','ml') then pi.cantidad else 0 end)
       from public.plato_ingredientes pi join public.ingredientes_catalogo i on i.id = pi.ingrediente_id where pi.plato_id = p.id), 0) <= 1500;

update public.platos_catalogo p set porciones_receta = r.porciones from _r11_porciones r where p.id = r.id;
update public.platos_catalogo p set porciones_estimadas = true,
  notas = concat_ws(E'\n', nullif(p.notas, ''), r.nota)
from _r11_porciones r where p.id = r.id;

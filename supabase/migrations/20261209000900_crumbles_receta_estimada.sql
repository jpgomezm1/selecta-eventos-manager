-- Recorrido #112 · los dos crumbles no tenían receta y quedaban "sin costear". Receta estimada para 10
-- porciones (criterio de cocina estándar), marcada porciones_estimadas con el supuesto en notas: cocina la corrige.
insert into public.plato_ingredientes (plato_id, ingrediente_id, cantidad)
select p.id, i.id, x.cant
from (values
  ('Crumble de frutos rojos', 'Mora', 500), ('Crumble de frutos rojos', 'Fresas', 300),
  ('Crumble de frutos rojos', 'Azúcar', 200), ('Crumble de frutos rojos', 'Harina de Trigo', 200),
  ('Crumble de frutos rojos', 'Mantequilla', 150),
  ('Crumble de Manzana y canela', 'Manzana Verde', 1000), ('Crumble de Manzana y canela', 'Azúcar', 200),
  ('Crumble de Manzana y canela', 'Canela en Polvo', 5), ('Crumble de Manzana y canela', 'Harina de Trigo', 200),
  ('Crumble de Manzana y canela', 'Mantequilla', 150)
) x(plato, ing, cant)
join public.platos_catalogo p on p.nombre = x.plato
join public.ingredientes_catalogo i on i.nombre = x.ing
where not exists (select 1 from public.plato_ingredientes pi where pi.plato_id = p.id);

update public.platos_catalogo set porciones_receta = 10,
  notas = concat_ws(E'\n', nullif(notas, ''), 'Receta estimada el 2026-12-09 (recorrido #112) para 10 porciones: fruta, azúcar, harina y mantequilla en proporción estándar de crumble. Cocina la confirma.')
where nombre in ('Crumble de frutos rojos', 'Crumble de Manzana y canela') and porciones_receta is null;
update public.platos_catalogo set porciones_estimadas = true
where nombre in ('Crumble de frutos rojos', 'Crumble de Manzana y canela');

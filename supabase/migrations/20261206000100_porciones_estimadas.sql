-- Recetas que son de una tanda pero no tenían porciones: el costo se dividía entre 1 y salían con
-- pérdidas de hasta −8.000 %. Se estimaron el 2026-12-05 con criterio de cocina (peso de la tanda,
-- unidades, rendimiento escrito) y quedan marcadas para que cocina las confirme. Al guardar la
-- receta con porciones a mano, la marca se quita (trigger).
alter table public.platos_catalogo add column if not exists porciones_estimadas boolean not null default false;

-- Ajiaco: 1.000 mazorcas ($2,4 M) en una receta de ~7 kg; son 10.
update public.plato_ingredientes pi set cantidad = 10
from public.platos_catalogo pc, public.ingredientes_catalogo ic
where pc.id = pi.plato_id and ic.id = pi.ingrediente_id and pc.nombre = 'Ajiaco Santafereño' and ic.nombre = 'Mazorca' and pi.cantidad = 1000;

update public.platos_catalogo pc set porciones_receta = e.porciones, porciones_estimadas = true,
  notas = concat_ws(E'\n', nullif(pc.notas, ''), 'Porciones estimadas el 2026-12-05 (' || e.base || '). Confirmar con cocina.')
from (values
  ('Ajiaco Santafereño', 15, '~7 kg de ingredientes ÷ 450 g; además se corrigieron 1.000 mazorcas a 10'),
  ('Alfajor mini', 25, '~700 g de masa ÷ alfajor mini de ~25 g'),
  ('Arroz cubanos (frijol negro, tocineta y orégano)', 20, '3,6 kg ÷ 180 g de acompañamiento'),
  ('Arroz Frito', 36, 'rendimiento 6,5 kg de arroz ÷ 180 g'),
  ('Cazuela de Fríjoles', 40, '18 kg ÷ 450 g'),
  ('Chimichurri', 250, '8 kg ÷ 30 g de salsa'),
  ('Crema de Ahuyama', 50, '13 kg con el agua ÷ 250 ml'),
  ('Crema de Maíz', 84, 'rendimiento 21 L ÷ 250 ml'),
  ('Dip de arándanos o de piña', 8, '3,9 kg para compartir, ~450 g por bandeja'),
  ('Green Bar completo', 7, '1,8 kg ÷ 250 g'),
  ('Lasaña de Solomito', 16, '7 kg ÷ 450 g'),
  ('Mil Hojas de Papa', 18, '3,4 kg ÷ 180 g'),
  ('Mini croquetas de cangrejo con salsa oriental', 50, '~3,3 kg sin el aceite ÷ 2 croquetas de 30 g'),
  ('Mostaza antigua', 66, '2 kg ÷ 30 g de salsa'),
  ('Papas Rústicas con alioli', 30, '5,6 kg ÷ 180 g'),
  ('Papas pulled pork', 4, '1,1 kg ÷ ~250 g'),
  ('Porción de Nachos', 4, '600 g ÷ 150 g'),
  ('Salsa de Arándanos', 80, '3,8 kg (reduce a ~2,4 kg) ÷ 30 g'),
  ('Sancocho Trifásico', 20, '9,3 kg ÷ 450 g'),
  ('Wonton de cangrejo con salsa de chile dulce', 13, '40 masas = 40 wontons ÷ 3 por porción'),
  ('Dumplings de pollo con salsa oriental', 3, '6 masas = 6 dumplings ÷ 2 por porción'),
  ('Envoltini de pavo con tomates secos y albahaca', 4, '~8 rollitos ÷ 2 por porción'),
  ('Tentáculo de mazorca en pincho', 4, '1 mazorca en 4 pinchos'),
  ('Copita con Dip de arandanos con Grissini', 5, '250 g de dip y 15 grissini ÷ copitas de 50 g y 3 grissini'),
  ('Mini quesadilla 3 quesos', 4, '2 tortillas en 8 minis ÷ 2 por porción'),
  ('Tocino ahumado x 150 gr', 6, '1 kg de tocino (~900 g cocido) ÷ 150 g'),
  ('Ceviche de chicharrón en coquita de patacón', 4, '160 g de ceviche ÷ coquitas de 40 g')
) as e(nombre, porciones, base)
where pc.nombre = e.nombre and (pc.porciones_receta is null or pc.porciones_receta <= 1);

-- Si alguien escribe las porciones a mano, deja de ser estimada.
create or replace function public.tg_porciones_confirmadas()
returns trigger
language plpgsql
set search_path = public, pg_temp
as $$
begin
  if new.porciones_receta is distinct from old.porciones_receta and not new.porciones_aprendidas then
    new.porciones_estimadas := false;
  end if;
  return new;
end;
$$;
drop trigger if exists tg_porciones_confirmadas on public.platos_catalogo;
create trigger tg_porciones_confirmadas before update of porciones_receta on public.platos_catalogo
  for each row when (old.porciones_estimadas) execute function public.tg_porciones_confirmadas();

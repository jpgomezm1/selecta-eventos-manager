-- Recorrido R11 · #15 El menaje real (cargado del Excel de bodega) no tenía ficha de embalaje y el camión
-- quedaba subestimado. Se completan con supuestos las categorías de empaque estándar, tomados de las fichas
-- de ejemplo (canasta de cristalería 25 u ≈ 0,06 m³, etc.). Quedan con embalaje_estimado = true y la marca se
-- apaga sola cuando alguien escribe la ficha. El cálculo sigue sin estimar lo que no tiene ficha (decoración,
-- mobiliario): eso lo completa bodega.
alter table public.menaje_catalogo add column if not exists embalaje_estimado boolean not null default false;

create or replace function public.tg_embalaje_confirmado()
returns trigger language plpgsql set search_path = public, pg_temp as $$
begin
  if new.embalaje_estimado and old.embalaje_estimado
     and (new.unidades_por_embalaje is distinct from old.unidades_por_embalaje
          or new.volumen_embalaje_m3 is distinct from old.volumen_embalaje_m3
          or new.peso_embalaje_kg is distinct from old.peso_embalaje_kg) then
    new.embalaje_estimado := false;
  end if;
  return new;
end $$;
revoke execute on function public.tg_embalaje_confirmado() from public, anon, authenticated;
drop trigger if exists embalaje_confirmado on public.menaje_catalogo;
create trigger embalaje_confirmado before update on public.menaje_catalogo
  for each row execute function public.tg_embalaje_confirmado();

with supuestos(categoria, emb, u, m3, kg) as (values
  ('Copas', 'canasta', 25, 0.060, 9.0), ('Coquitas, copas y más animales', 'canasta', 25, 0.060, 9.0), ('Copita', 'canasta', 36, 0.045, 7.0),
  ('Vasos', 'canasta', 36, 0.045, 11.0),
  ('Platos', 'canasta', 30, 0.050, 15.0), ('Bowls', 'canasta', 20, 0.050, 12.0), ('Tazas y pocillos', 'canasta', 36, 0.040, 10.0),
  ('Cubiertos y utensilios', 'bandeja', 100, 0.010, 5.0), ('Cubiertos', 'bandeja', 100, 0.010, 5.0),
  ('Servilletas', 'bolsa', 100, 0.050, 6.0), ('Manteles', 'bolsa', 10, 0.060, 9.0), ('Sobremantel', 'bolsa', 10, 0.060, 9.0),
  ('Caminos', 'bolsa', 20, 0.040, 4.0),
  ('Salseras', 'caja', 24, 0.030, 6.0), ('Vinagretera', 'caja', 12, 0.030, 5.0),
  ('Bandejas', 'pila', 10, 0.050, 8.0), ('Bandeja', 'pila', 10, 0.050, 8.0), ('Bandejas de bambú', 'pila', 10, 0.050, 6.0),
  ('Jarras y licoreras', 'caja', 6, 0.040, 8.0), ('Decanter', 'caja', 6, 0.040, 8.0),
  ('Lajas y tablas', 'pila', 10, 0.060, 15.0), ('Tablas de comida', 'pila', 10, 0.060, 15.0),
  ('Números de mesa', 'caja', 20, 0.020, 3.0), ('Número', 'caja', 20, 0.020, 3.0),
  ('Champañeras o latones', 'unidad', 1, 0.030, 3.0)
)
update public.menaje_catalogo m set
  embalaje_nombre = coalesce(m.embalaje_nombre, s.emb), unidades_por_embalaje = s.u,
  volumen_embalaje_m3 = s.m3, peso_embalaje_kg = s.kg, embalaje_estimado = true
from supuestos s
where m.categoria = s.categoria and (m.volumen_embalaje_m3 is null or m.volumen_embalaje_m3 = 0 or m.unidades_por_embalaje is null);

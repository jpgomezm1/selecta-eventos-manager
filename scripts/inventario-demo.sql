-- Inventario de bodega INVENTADO (2026-11-30) para poder construir y probar
-- solicitudes, alistamiento, remisión y conteo mientras llega el real.
-- Los nombres no llevan prefijo a propósito: cuando Sebastián importe el Excel
-- real, lo que coincida por nombre se actualiza en vez de duplicarse.
--
-- Para quitar lo inventado que no exista en el inventario real, después de la
-- carga real (solo borra ítems sin reservas ni movimientos):
--   delete from menaje_catalogo m
--   where m.nombre in (select nombre from (values <lista de abajo>) v(nombre))
--     and m.created_at::date = '2026-11-30'
--     and not exists (select 1 from menaje_reserva_items where menaje_id = m.id)
--     and not exists (select 1 from menaje_mov_items where menaje_id = m.id);

with demo(nombre, tipo, categoria, unidad, stock, alquiler, reposicion, embalaje, por_emb, vol, peso, ubic, lavado) as (values
  -- Menaje · vajilla
  ('Plato base dorado 32 cm',        'menaje', 'Vajilla',     'unidad', 300,  2500,  28000, 'caja',      20, 0.045, 14.0, 'A1', null),
  ('Plato pando blanco 27 cm',       'menaje', 'Vajilla',     'unidad', 600,  1200,  12000, 'canasta',   30, 0.050, 16.0, 'A2', null),
  ('Plato postre blanco 21 cm',      'menaje', 'Vajilla',     'unidad', 600,   900,   9000, 'canasta',   40, 0.045, 13.0, 'A2', null),
  ('Plato hondo blanco 23 cm',       'menaje', 'Vajilla',     'unidad', 400,  1100,  11000, 'canasta',   30, 0.050, 14.0, 'A3', null),
  ('Pocillo café con plato',         'menaje', 'Vajilla',     'juego',  300,  1000,  10000, 'canasta',   36, 0.040, 10.0, 'A3', null),
  -- Menaje · cubertería
  ('Tenedor de mesa acero',          'menaje', 'Cubertería',  'unidad', 800,   500,   6000, 'bandeja',  100, 0.010,  5.0, 'A4', null),
  ('Cuchillo de mesa acero',         'menaje', 'Cubertería',  'unidad', 800,   500,   6500, 'bandeja',  100, 0.010,  6.0, 'A4', null),
  ('Cuchara sopera acero',           'menaje', 'Cubertería',  'unidad', 600,   500,   6000, 'bandeja',  100, 0.010,  5.0, 'A4', null),
  ('Tenedor de postre acero',        'menaje', 'Cubertería',  'unidad', 600,   450,   5500, 'bandeja',  100, 0.010,  4.0, 'A5', null),
  ('Cucharita de café acero',        'menaje', 'Cubertería',  'unidad', 400,   400,   4500, 'bandeja',  100, 0.008,  3.0, 'A5', null),
  -- Menaje · cristalería
  ('Copa de vino tinto',             'menaje', 'Cristalería', 'unidad', 480,  1800,   9500, 'canasta',   25, 0.060,  9.0, 'B1', null),
  ('Copa de vino blanco',            'menaje', 'Cristalería', 'unidad', 360,  1800,   9500, 'canasta',   25, 0.055,  8.5, 'B1', null),
  ('Copa de agua',                   'menaje', 'Cristalería', 'unidad', 480,  1600,   8500, 'canasta',   25, 0.060,  9.0, 'B2', null),
  ('Copa flauta champaña',           'menaje', 'Cristalería', 'unidad', 360,  1800,  10000, 'canasta',   30, 0.055,  8.0, 'B2', null),
  ('Vaso old fashioned',             'menaje', 'Cristalería', 'unidad', 300,  1200,   7000, 'canasta',   36, 0.045, 11.0, 'B3', null),
  ('Jarra de vidrio 1,5 L',          'menaje', 'Cristalería', 'unidad',  60,  4000,  25000, 'caja',       6, 0.040,  8.0, 'B3', null),
  -- Menaje · servicio y textil
  ('Bandeja de servicio redonda',    'menaje', 'Servicio',    'unidad',  80,  3000,  35000, 'pila',      10, 0.050,  8.0, 'C1', 0),
  ('Chafing dish rectangular',       'menaje', 'Servicio',    'unidad',  24, 25000, 280000, 'caja',       1, 0.080,  7.5, 'C2', null),
  ('Mantel blanco redondo 3 m',      'menaje', 'Textil',      'unidad', 120,  9000,  70000, 'bolsa',     10, 0.060,  9.0, 'C3', 2),
  ('Mantel negro rectangular',       'menaje', 'Textil',      'unidad',  80,  8000,  60000, 'bolsa',     10, 0.060,  9.0, 'C3', 2),
  ('Servilleta de tela blanca',      'menaje', 'Textil',      'unidad', 800,   800,   6000, 'bolsa',    100, 0.050,  6.0, 'C4', 2),
  ('Camino de mesa lino natural',    'menaje', 'Textil',      'unidad',  60,  6000,  45000, 'bolsa',     20, 0.040,  4.0, 'C4', 2),
  -- Mobiliario
  ('Silla Tiffany dorada',           'mobiliario', 'Sillas',  'unidad', 200,  9000, 180000, 'pila',      10, 0.900, 35.0, 'D1', 0),
  ('Silla Crossback madera',         'mobiliario', 'Sillas',  'unidad', 150, 12000, 260000, 'pila',       6, 0.950, 42.0, 'D2', 0),
  ('Mesa redonda 1,80 m',            'mobiliario', 'Mesas',   'unidad',  30, 30000, 650000, 'unidad',     1, 0.350, 28.0, 'D3', 0),
  ('Mesa imperial 2,40 x 1,00',      'mobiliario', 'Mesas',   'unidad',  20, 45000, 900000, 'unidad',     1, 0.400, 40.0, 'D3', 0),
  ('Mesa cóctel alta',               'mobiliario', 'Mesas',   'unidad',  30, 20000, 380000, 'unidad',     1, 0.200, 12.0, 'D4', 0),
  ('Sala lounge blanca (4 puestos)', 'mobiliario', 'Lounge',  'juego',    6, 180000, 3500000, 'juego',    1, 2.500, 95.0, 'D5', 0),
  -- Decoración
  ('Candelabro de cristal 5 brazos', 'decoracion', 'Centros de mesa', 'unidad', 30, 25000, 320000, 'caja', 2, 0.090, 6.0, 'E1', null),
  ('Florero cilíndrico 40 cm',       'decoracion', 'Centros de mesa', 'unidad', 60,  8000,  45000, 'caja',  6, 0.080, 9.0, 'E1', null),
  ('Portavela de vidrio',            'decoracion', 'Iluminación',     'unidad', 200, 1500,   8000, 'caja', 48, 0.040, 7.0, 'E2', null),
  ('Arco de madera para ceremonia',  'decoracion', 'Estructuras',     'unidad',  2, 350000, 2500000, 'unidad', 1, 1.800, 45.0, 'E3', 0),
  -- Equipo de cocina
  ('Estufa industrial 4 puestos',    'equipo_cocina', 'Cocción',      'unidad',  4, 120000, 3200000, 'unidad', 1, 0.700, 85.0, 'F1', 0),
  ('Horno de convección portátil',   'equipo_cocina', 'Cocción',      'unidad',  2, 180000, 6500000, 'unidad', 1, 0.600, 70.0, 'F1', 0),
  ('Olla marmita 60 L',              'equipo_cocina', 'Cocción',      'unidad',  6,  35000,  650000, 'unidad', 1, 0.150, 12.0, 'F2', null),
  ('Cava térmica 80 L',              'equipo_cocina', 'Conservación', 'unidad', 15,  15000,  380000, 'unidad', 1, 0.120,  9.0, 'F3', null),
  ('Mesa de trabajo acero',          'equipo_cocina', 'Trabajo',      'unidad',  8,  40000,  950000, 'unidad', 1, 0.500, 30.0, 'F4', 0),
  -- Equipo eléctrico
  ('Planta eléctrica 7 kVA',         'equipo_electrico', 'Energía',    'unidad',  2, 350000, 9000000, 'unidad', 1, 0.600, 95.0, 'G1', 0),
  ('Extensión eléctrica 25 m',       'equipo_electrico', 'Energía',    'unidad', 20,   8000,  120000, 'canasta', 5, 0.060, 12.0, 'G2', 0),
  ('Guirnalda de bombillos 10 m',    'equipo_electrico', 'Iluminación','unidad', 40,  15000,  180000, 'caja',   4, 0.050,  6.0, 'G2', 0),
  ('Calentador de patio a gas',      'equipo_electrico', 'Clima',      'unidad',  8,  90000, 1400000, 'unidad', 1, 0.450, 25.0, 'G3', 0)
)
insert into public.menaje_catalogo (nombre, tipo_bodega, categoria, unidad, stock_total, precio_alquiler, costo_reposicion,
  embalaje_nombre, unidades_por_embalaje, volumen_embalaje_m3, peso_embalaje_kg, ubicacion_bodega, dias_lavado, activo)
select d.nombre, d.tipo, d.categoria, d.unidad, d.stock, d.alquiler, d.reposicion,
       d.embalaje, d.por_emb, d.vol, d.peso, 'Estante ' || d.ubic, d.lavado, true
from demo d
where not exists (select 1 from public.menaje_catalogo m where lower(btrim(m.nombre)) = lower(btrim(d.nombre)));

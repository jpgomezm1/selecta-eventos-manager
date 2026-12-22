-- QA2 hallazgo 32 (OK de JP, 22-dic): sillas, mesas y demás piezas sin ficha de embalaje no sumaban
-- volumen al camión (el evento A calculaba 1,22 m³ con 150 sillas y 12 mesas). Se estiman con medidas
-- estándar y quedan con embalaje_estimado = true para que bodega las corrija. Mesas: tablero + media
-- altura (se transportan apiladas de a dos). Solo llena lo que estaba vacío.
with reglas(prio, patron, cat, emb, uds, vol, peso) as (values
  (1,'Sillas Tiffany%',null,'pila',8,0.35,28.0),
  (1,'Sillas Cross%',null,'pila',6,0.45,40.0),
  (1,'Butacos Cross%',null,'pila',6,0.35,30.0),
  (1,'Mesa miel%',null,'pieza',1,0.82,45.0),
  (1,'Mesa rústica%',null,'pieza',1,0.86,55.0),
  (1,'Mesa blanca grande%',null,'pieza',1,1.31,50.0),
  (1,'Mesa blanca pequeña%',null,'pieza',1,0.84,35.0),
  (1,'Mesa del padre%',null,'pieza',1,0.34,25.0),
  (1,'Mesa industrial rectangular%',null,'pieza',1,0.80,40.0),
  (1,'Mesa coctel%',null,'pieza',1,0.30,15.0),
  (1,'Mesa de centro%',null,'pieza',1,0.23,15.0),
  (1,'Mesa circular%',null,'pieza',1,0.60,30.0),
  (1,'Tablones%',null,'pieza',1,0.40,25.0),
  (1,'Bar completo 360%',null,'juego',1,2.45,80.0),
  (1,'Bar x2%',null,'juego',1,0.70,40.0),
  (1,'Módulos de bar%',null,'pieza',1,0.55,30.0),
  (1,'Columnas de bar%',null,'pieza',1,0.55,30.0),
  (1,'Barriles%',null,'pieza',1,0.30,20.0),
  (1,'Canecas o tambores%',null,'pieza',1,0.30,20.0),
  (1,'Carro de postre%',null,'pieza',1,0.30,25.0),
  (1,'Cajones café%',null,'juego',1,1.40,40.0),
  (1,'Pared de madera dos caras%',null,'juego',1,0.60,60.0),
  (2,'Pared%',null,'pieza',1,0.30,25.0),
  (1,'Arco%',null,'pieza',1,0.30,15.0),
  (1,'Rack%',null,'pieza',1,0.50,25.0),
  (1,'Estructura%',null,'pieza',1,0.50,25.0),
  (1,'Toldo%',null,'juego',1,1.00,60.0),
  (1,'Estibas metálicas%',null,'pieza',1,0.14,25.0),
  (2,'Estibas%',null,'pieza',1,0.15,20.0),
  (1,'Banco carpintero%',null,'pieza',1,0.60,40.0),
  (1,'Banca%',null,'pieza',1,0.60,40.0),
  (1,'Sheilon%',null,'pieza',1,0.40,30.0),
  (1,'Sala completa%',null,'juego',1,2.00,90.0),
  (1,'Puff%',null,'pieza',1,0.10,5.0),
  (1,'Timón%',null,'pieza',1,0.10,8.0),
  (1,'Biombo%',null,'pieza',1,0.40,25.0),
  (1,'Estanterías%',null,'pieza',1,0.40,25.0),
  (1,'Caballetes%',null,'pieza',1,0.10,6.0),
  (1,'Bicicleta%',null,'pieza',1,0.40,15.0),
  (1,'Carreta%',null,'pieza',1,0.50,25.0),
  (1,'Parasol%',null,'pieza',1,0.10,6.0),
  (3,'%','Tapetes','rollo',1,0.08,10.0),
  (3,'%','Tapete azul','rollo',1,0.08,10.0),
  (3,'%','Espejo y escalera','pieza',1,0.10,8.0),
  (3,'%','Escaleras','pieza',1,0.10,8.0),
  (3,'%','Rejillas y rejas','pieza',1,0.10,8.0),
  (3,'%','Tableros de madera','pieza',1,0.10,8.0),
  (3,'%','Tablas','pieza',1,0.10,8.0),
  (3,'%','Ubica','pieza',1,0.10,8.0),
  (3,'%','Letreros','pieza',1,0.10,8.0),
  (3,'%','Letrero','pieza',1,0.10,8.0),
  (3,'%','Ollas y calderos','caja',6,0.08,12.0),
  (3,'%','Caldero','caja',6,0.08,12.0),
  (9,'%',null,'caja',10,0.05,8.0)
)
update public.menaje_catalogo m
set embalaje_nombre = coalesce(m.embalaje_nombre, r.emb),
    unidades_por_embalaje = coalesce(m.unidades_por_embalaje, r.uds),
    volumen_embalaje_m3 = coalesce(m.volumen_embalaje_m3, r.vol),
    peso_embalaje_kg = coalesce(m.peso_embalaje_kg, r.peso),
    embalaje_estimado = true
from (
  select distinct on (c.id) c.id, g.emb, g.uds, g.vol, g.peso
  from public.menaje_catalogo c
  join reglas g on c.nombre ilike g.patron and (g.cat is null or c.categoria = g.cat)
  where c.activo and (c.volumen_embalaje_m3 is null or c.unidades_por_embalaje is null)
  order by c.id, g.prio
) r
where m.id = r.id;

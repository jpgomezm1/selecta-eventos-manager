-- Recorrido 2026-12-09 · lista final P1 #2: recetas estimadas para los platos que se vendían sin receta
-- (costaban $0 en el margen). Una porción por receta, composición según el nombre y la categoría, con lo
-- que se compra. Marcadas porciones_estimadas y con el supuesto en notas: cocina las confirma.
-- Insumos nuevos con costo estimado (proveedor = 'ESTIMADO 2026-12-09: confirmar costo').
insert into public.ingredientes_catalogo (nombre, unidad, costo_por_unidad, proveedor, stock_actual)
select n, u, c, 'ESTIMADO 2026-12-09: confirmar costo', 0
from (values
('Ginebra', 'ml', 65),
('Agua Tónica', 'ml', 9),
('Vodka', 'ml', 55),
('Tequila', 'ml', 80),
('Ginger Beer', 'ml', 10),
('Mascarpone', 'gr', 55),
('Té Matcha', 'gr', 900),
('Té Chai', 'gr', 150),
('Té Hatsu botella', 'unidad', 2800),
('Breva', 'gr', 12),
('Milo', 'gr', 40),
('Salchicha', 'und', 1300),
('Cerveza Coronita botella', 'unidad', 3500),
('Cerveza artesanal botella', 'unidad', 7000)
) x(n, u, c) where not exists (select 1 from public.ingredientes_catalogo i where i.nombre = x.n);

create temp table _spec (plato text, precio numeric, spec text) on commit drop;
insert into _spec values
('Caja burrata flower', null, 'Burrata 125, Tomate Cherry 60, Pesto 20, Pan Artesanal 1, Rúgula 15, Reducción de Balsámico 10'),
('Caja desayuno empleados', null, 'Croissant 1, Jamón de Pavo 30, Queso Mozzarella 30, Fruta de Temporada 1, Yogurt Griego 120, Granola 30, Zumo de Naranja 250'),
('Caja detalle dip', null, 'Hummus 150, Dip de Hierbas 100, Chip de Plátano 60, Chip de Yuca 60, Zanahoria Baby 6, Pan Pita 2'),
('Caja mini sándwich de pollo y tocineta', null, 'Pan Sánduche Orégano 1, Pechuga de Pollo 80, Tocineta 20, Lechuga Romana 15, Tomate 20, Mayonesa 15'),
('Caja tabla de quesos y burrata (sin vino)', null, 'Burrata 250, Queso Gruyere 120, Queso Holandés 120, Queso Parmesano 80, Jamón Serrano 100, Uva Roja 150, Mix Frutos Secos 60, Grissini 8, Mermelada de Uchuva 60, Pan Artesanal 2'),
('Caja tabla de quesos, burrata y vino', null, 'Burrata 250, Queso Gruyere 120, Queso Holandés 120, Queso Parmesano 80, Jamón Serrano 100, Uva Roja 150, Mix Frutos Secos 60, Grissini 8, Mermelada de Uchuva 60, Pan Artesanal 2, VINO TINTO MONTELEIVA · botella 1'),
('Pita pocket lunch box (con dulce y bebida)', null, 'Pan Pita 1, Pechuga de Pollo 100, Hummus 40, Lechuga Romana 20, Tomate 30, Pepino 20, Chocolate 20, Mezcla para Bizcocho 25, Gaseosa Coca-Cola vidrio 300 ml 1'),
('Refrigerio crepes de pavo y queso en caja', null, 'Crepa 2, Jamón de Pavo 50, Queso Mozzarella 40, Salsa Bechamel 30, Fruta de Temporada 1'),
('Caja brunch', null, 'Croissant 1, Huevo 2, Tocineta 30, Waffles 1, Miel de Maple 30, Fruta de Temporada 1, Zumo de Naranja 250, Yogurt Griego 100, Granola 25'),
('Caja burrata para compartir con vino (4 personas)', null, 'Burrata 250, Tomate Cherry 150, Pesto 40, Pan Artesanal 2, Rúgula 40, Jamón Serrano 80, VINO BLANCO MONTELEIVA · botella 1'),
('Caja croissant, dip y té hatsu', null, 'Croissant 1, Dip de Hierbas 50, Té Hatsu botella 1'),
('Caja kit pizza champiñones, chorizo y salami', null, 'Base de Pizza 2, Salsa Pomodoro 200, Queso Mozzarella 400, Champiñones frescos 150, Chorizo Santarrosano 150, Pepperoni 100'),
('Caja kit pizza margarita y pepperoni', null, 'Base de Pizza 2, Salsa Pomodoro 200, Queso Mozzarella 400, Tomate Cherry 100, Albahaca 10, Pepperoni 120'),
('Caja sándwich de pavo con té hatsu y dulce', null, 'Pan Sánduche Orégano 1, Jamón de Pavo 80, Queso Mozzarella 40, Lechuga Romana 15, Tomate 20, Mayonesa 15, Té Hatsu botella 1, Chocolate 20, Mezcla para Bizcocho 25'),
('Kit hamburguesas sweet pesto (4 unidades)', null, 'Pan de Hamburguesa 4, Carne de Hamburguesa 600, Pesto 80, Queso Mozzarella 120, Tomate 120, Lechuga Romana 60, Cebolla Caramelizada 80, Papa a la Francesa 600'),
('Kit tacos lovers (5 porciones)', null, 'Tortilla de Harina 10, Pierna de Cerdo 400, Guacamole 150, Pico de Gallo 150, Sour Cream 100, Queso Costeño 100, Repollo Morado 100'),
('Refrigerio mini palitos de queso', null, 'Palito de Queso 6, Guayaba (Salsa) 40'),
('Tabla de quesos talla L', null, 'Queso Gruyere 200, Queso Holandés 200, Queso Parmesano 120, Queso Siete Cueros 150, Jamón Serrano 120, Uva Roja 200, Mix Frutos Secos 80, Grissini 10, Mermelada de Uchuva 80, Pan Artesanal 2'),
('Tabla de quesos talla S (2 personas)', null, 'Queso Gruyere 80, Queso Holandés 80, Queso Parmesano 50, Queso Siete Cueros 60, Jamón Serrano 50, Uva Roja 100, Mix Frutos Secos 40, Grissini 4, Mermelada de Uchuva 40, Pan Artesanal 1'),
('Arroz Biryani', null, 'Arroz Blanco 80, Curri 2, Cebolla de Huevo Blanca 20, Mantequilla 8, Alverja 15, Zanahoria 15, Almendras 5'),
('Orzo con maíz tierno y tocineta', null, 'Orzo 70, Maíz Tierno 30, Tocineta 15, Crema de Leche 20, Queso Parmesano 8'),
('Capuchino', null, 'Café 15, Leche 150, Canela en Polvo 0.5'),
('Guandolo escarchado', null, 'Panela 40, Limón 20, Agua 250, Hielo 100'),
('Infusiones de Aguas herbolarias', null, 'Hierbabuena 3, Limonaria 3, Manzanilla 2, Panela 15, Agua 250'),
('Jugo Natural de temporada', null, 'Pulpa de Mango 100, Azúcar 15, Agua 200, Hielo 80'),
('Limonada de frambuesa y zarzamora', null, 'Pulpa de Frutos Rojos 60, Mora 30, Limón 40, Azúcar 25, Agua 200, Hielo 100'),
('Soda Saborizada de Lychee', null, 'Lychee en Almíbar 50, Soda 250, Limón 10, Hielo 100'),
('Sodas Saborizadas', null, 'Pulpa de Maracuyá 40, Soda 250, Azúcar 10, Hielo 100'),
('Té Chai latte', null, 'Té Chai 5, Leche 200, Canela en Polvo 0.5, Azúcar 10'),
('Te hatsu', null, 'Té Hatsu botella 1'),
('Té matcha', null, 'Té Matcha 3, Leche 200, Azúcar 10'),
('BEBIDAS PARA EL SERVICIO (Eventos Corporativos)', null, 'Agua Hatsu vidrio 300 ml 1, Gaseosa Coca-Cola vidrio 300 ml 1, Hielo 300'),
('BEBIDAS PARA EL SERVICIO (Eventos Sociales)', null, 'Agua Hatsu vidrio 300 ml 1, Gaseosa Coca-Cola vidrio 300 ml 1, Soda 300, Limón 20, Hielo 500'),
('Baldecito con papa rústica y alioli', null, 'Papa Rústica 100, Alioli 20'),
('Caldito de res con limón y cilantro', null, 'Caldo de Costilla 150, Costilla de Res 30, Papa 30, Cilantro 2, Limón 5'),
('Carrito de perros', null, 'Pan Choripan 1, Salchicha 1, Papa Chips 10, Salsa de Tomate 10, Mayonesa 10, Queso Mozzarella 15'),
('Carrito de perros gourmet', null, 'Pan Choripan 1, Chorizo Argentino 80, Cebolla Caramelizada 20, Queso Cheddar 20, Mayonesa Chipotle 10, Papa Chips 10'),
('Chips de tubérculos con suero engallado', null, 'Chip de Yuca 25, Chip de Plátano 25, Chip de Arracacha 15, Suero Costeño 30, Pico de Gallo 10'),
('Flautica de carne o pollo con sour cream', null, 'Tortilla de Harina 1, Pechuga de Pollo 50, Sour Cream 15, Guacamole 15, Aceite de Fritura 15'),
('Berry Spritz', null, 'Aperol 45, Prosecco 90, Pulpa de Frutos Rojos 30, Soda 30, Hielo 120'),
('Cocteles Tradicionales', null, 'Ron Blanco 50, Zumo de Limón 20, Azúcar 15, Hierbabuena 3, Soda 60, Hielo 120'),
('Gin & Tonic Tradicional', null, 'Ginebra 50, Agua Tónica 150, Limón 10, Hielo 120'),
('Mimosa tradicional', null, 'Prosecco 100, Zumo de Naranja 60'),
('Mocktail', null, 'Pulpa de Maracuyá 40, Pulpa de Frutos Rojos 30, Soda 150, Azúcar 10, Hierbabuena 2, Hielo 120'),
('Moscow Mule', null, 'Vodka 50, Ginger Beer 150, Zumo de Limón 15, Hielo 120'),
('Paloma', null, 'Tequila 50, Toronja 60, Soda 100, Zumo de Limón 10, Sal 1, Hielo 120'),
('Refajo Tradicional', null, 'Cerveza 200, Sprite 150, Hielo 100'),
('Vino de Verano', null, 'Vino Tinto 120, Sprite 90, Naranja Valencia 30, Hielo 100'),
('Medallones de pollo dorados', null, 'Pechuga de Pollo 180, Panko 20, Huevo 0.3, Harina de Trigo 15, Aceite Vegetal 20, Papa Criolla 120, Lechuga Romana 40, Vinagreta 10'),
('Panne Cook de Pollo', null, 'Pan Artesanal 1, Pechuga de Pollo 150, Crema de Leche 60, Champiñones frescos 40, Queso Mozzarella 30, Cebolla de Huevo Blanca 20'),
('Panne Cook Stroganoff', null, 'Pan Artesanal 1, Posta de Res 140, Crema de Leche 60, Champiñones frescos 50, Cebolla de Huevo Blanca 20, Paprika 1, Mostaza Dijon 5'),
('Panne Cook relleno', null, 'Pan Artesanal 1, Huevo 2, Jamón de Cerdo 40, Queso Mozzarella 40, Crema de Leche 30'),
('Trío de mini Arepas', null, 'Arepa de Maíz 1, Arepa de Chocolo 1, Arepa de Huevo 1, Queso Costeño 40, Guiso 30, Aguacate 30'),
('TRIO DE TOSTADAS', null, 'Pan Masa Madre 0.25, Aguacate 60, Huevo 1, Salmón 40, Queso Crema 30, Tomate Cherry 30, Rúgula 10'),
('Crema de ajiaco a dos tiempos', null, 'Papa Criolla 80, Papa 60, Guasca 2, Pechuga de Pollo 40, Mazorca 0.25, Crema de Leche 20, Alcaparras 5, Caldo de pollo 150'),
('Duo toscano', null, 'Burrata 60, Tomate Cherry 40, Pesto 15, Jamón Serrano 30, Pan Artesanal 0.5, Reducción de Balsámico 5'),
('Trio de Ceviches', null, 'Corvina 50, Camarones 3, Salmón 30, Leche de Tigre 40, Cebolla de Huevo Morada 20, Cilantro 2, Chip de Plátano 15, Aguacate 20'),
('Trío de croquetas', null, 'Croqueta de Yuca 40, Croqueta de Plátano Maduro 2, Queso Costeño 20, Alioli 15, Aceite de Fritura 20'),
('Risotto Cremoso de Champiñones con Parmesano', null, 'Arroz arborio 80, Champiñones frescos 60, Queso Parmesano 15, Mantequilla 15, Vino blanco 30, Caldo de pollo 250, Cebolla de Huevo Blanca 20'),
('Brocheta de queso asado con miel de chile y panela', null, 'Queso para Asar 50, Panela 10, Salsa de Chile Dulce 10'),
('Mini pastelito de guayaba o arequipe', null, 'Pasta Filo 15, Bocadillo de Guayaba 10, Mantequilla 3'),
('Posta Negra Cartagenera sobre pancakes de arroz con coco', null, 'Posta de Res 50, Panela 5, Salsa para Carne 5, Harina de Arroz 15, Leche de Coco 15, Huevo 0.2'),
('Ballotine De Salmón', null, 'Salmón 50, Queso Crema 10, Espinaca 10, Eneldo 1'),
('ESTACIÓN MEDITERRÁNEA', null, 'Hummus 60, Tabulé 60, Pan Pita 1, Queso Feta 25, Pepino 30, Tomate Cherry 30, Quibe 1, Aceite de Oliva 10'),
('Mini conito Mediterráneo', null, 'Pan Pita 0.5, Hummus 30, Pechuga de Pollo 40, Tabulé 20, Yogurt Griego 15'),
('Mini tablita mediterránea', null, 'Hummus 40, Queso Feta 25, Jamón Serrano 25, Tomate Seco 10, Grissini 2, Pan Pita 0.5, Aceite de Oliva 5'),
('Montaditos', 7000, 'Pan Artesanal 0.25, Jamón Serrano 10, Tomate 15, Aceite de Oliva 3'),
('Montaditos', 9500, 'Pan Artesanal 0.25, Jamón Serrano 15, Queso Crema 10, Tomate Seco 5'),
('Chicken Tenders de pollo', null, 'Pechuga de Pollo 150, Panko 25, Harina de Trigo 15, Huevo 0.3, Aceite de Fritura 30, Papa a la Francesa 120, Salsa de Tomate 20, Miel Mostaza 15'),
('Pasta corta al burro con pollo', null, 'Pasta Penne 90, Mantequilla 20, Queso Parmesano 15, Pechuga de Pollo 90'),
('MIXTO ARABE', null, 'Hummus 80, Tabulé 80, Garbanzo 60, Harina de Garbanzo 10, Pan Pita 1, Pepino 30, Tomate 30, Aceite de Oliva 10'),
('POKE BOWL', null, 'Arroz de Sushi 100, Aguacate 50, Frijoles Verdes 30, Pepino Europeo 30, Zanahoria 20, Mango 30, Salsa de Soya 15, Ajonjolí 3, Repollo Morado 20'),
('Kanikama Tempura', null, 'Palmitos de Cangrejo 40, Harina de Trigo 15, Aceite de Fritura 15, Mayonesa de Sriracha 10'),
('Mini croquetas de Salmón con salsa de chile dulce', null, 'Salmón 35, Papa 25, Panko 10, Huevo 0.2, Aceite de Fritura 15, Salsa de Chile Dulce 10'),
('Sushi bocado, Duo en canoita', null, 'Arroz de Sushi 40, Salmón 25, Queso Philadelphia 10, Aguacate 10, Salsa de Soya 5, Ajonjolí 1'),
('Barrita de frutos rojos', null, 'Granola 25, Confitura de Frutos Rojos 15, Miel de Abejas 5'),
('Bolsita Individual de Granola', null, 'Granola 60, Arándanos Deshidratados 10'),
('Brownie mini con arequipe', null, 'Chocolate 12, Mezcla para Bizcocho 15, Mantequilla 5, Huevo 0.15, Arequipe 8'),
('Croissant Mediano', null, 'Croissant 1'),
('Energy balls', null, 'Mix Frutos Secos 15, Granola 10, Miel de Abejas 8, Chocolate 5'),
('Mini brocheta de pancakes con arándanos', null, 'Harina para Pancakes 25, Leche 20, Huevo 0.2, Arándanos Deshidratados 8, Miel de Maple 8'),
('Mini Brownie', null, 'Chocolate 10, Mezcla para Bizcocho 12, Mantequilla 4, Huevo 0.1'),
('Mini Cheesecake de arequipe', null, 'Queso Crema 30, Arequipe 15, Galleta Oreo 0.5, Azúcar 5, Huevo 0.1'),
('Mini cinnamon roll', null, 'Rollo de Canela Mini 1'),
('Mini Croissant', null, 'Croissant 0.4'),
('Mini merengue', null, 'Huevo 0.1, Azúcar 8'),
('Mini muffin de queso', null, 'Harina de Trigo 15, Queso Costeño 10, Huevo 0.15, Mantequilla 5, Leche 10, Azúcar 3'),
('Mini pie de limón', null, 'Tartaleta 1, Leche Condensada 20, Zumo de Limón 8, Huevo 0.2, Azúcar 5'),
('Mini torta de zanahoria con topping de arequipe', null, 'Zanahoria 20, Harina de Trigo 15, Azúcar 10, Huevo 0.15, Aceite Vegetal 8, Arequipe 10, Canela en Polvo 0.3'),
('Pie', null, 'Harina de Trigo 40, Mantequilla 20, Leche Condensada 40, Zumo de Limón 15, Huevo 0.5, Azúcar 15'),
('Trufas de Bizcocho de Novia', null, 'Mezcla para Bizcocho 20, Arequipe 10, Chocolate 10, Vino Tinto 5, Arándanos Deshidratados 5'),
('Trufas de chocolate', null, 'Chocolate 20, Crema de Leche 10, Mantequilla 3'),
('Burrata sobre mermelada de tomates', null, 'Burrata 125, Mermelada de Tomate 50, Pan Artesanal 1, Rúgula 15, Aceite de Oliva 10, Albahaca 3'),
('Hummus Bar', null, 'Hummus 200, Pan Pita 3, Zanahoria Baby 6, Pepino 80, Garbanzo 30, Aceite de Oliva 15, Paprika 1, Queso Feta 30'),
('Brocheta de Punta de anca o Chata', null, 'Punta de Anca 150, Chimichurri 15, Papa Criolla 80, Pimentón Rojo 20, Cebolla de Huevo Morada 20'),
('Brocheta de queso papialpa con miel de chile y panela', null, 'Queso para Asar 70, Panela 10, Salsa de Chile Dulce 10'),
('Brocheta de Solomito', null, 'Solomito de Res 150, Chimichurri 15, Papa Criolla 80, Pimentón Rojo 20, Cebolla de Huevo Morada 20'),
('MENU POR TIEMPOS: 3 tiempos 3 horas', null, 'Lechuga Romana 40, Queso Parmesano 10, Crotones 10, Aderezo César 15, Solomito de Res 180, Papa Criolla 120, Demiglace 30, Espárragos 40, Chocolate 30, Crema de Leche 30, Helado 50'),
('PARRILLADA # 1', null, 'Punta de Anca 150, Cañón de Cerdo 100, Muslos de Pollo 120, Chorizo Santarrosano 80, Arepa de Maíz 1, Papa Criolla 120, Yuca 100, Chimichurri 20, Guacamole 30, Pico de Gallo 30'),
('PARRILLADA # 3: PREMIUM GRILL BAR', null, 'Solomito de Res 150, Costilla de Res 150, Pechuga de Pollo 100, Chorizo Argentino 80, Morcilla 50, Papa Criolla 120, Mazorca 0.5, Chimichurri 20, Guacamole 30'),
('PICADA INDIVIDUAL O PARA COMPARTIR', null, 'Chicharrón 120, Chorizo Santarrosano 100, Morcilla 80, Costilla 100, Papa Criolla 150, Arepa de Maíz 2, Plátano Maduro 100, Guacamole 40, Limón 20'),
('Arabe', null, 'Hummus 60, Tabulé 60, Quibe 1, Pan Pita 1, Pechuga de Pollo 100, Yogurt Griego 30, Arroz Blanco 60'),
('ESTACIÓN TOSCANA DE PASTA', null, 'Pasta Penne 80, Ravioles 60, Salsa Pomodoro 80, Salsa Bechamel 60, Pechuga de Pollo 60, Champiñones frescos 30, Queso Parmesano 20, Pan Artesanal 0.5'),
('INDIA', null, 'Pechuga de Pollo 150, Curri 4, Leche de Coco 60, Arroz Blanco 90, Cebolla de Huevo Blanca 30, Yogurt Natural 30, Pan Pita 1, Garbanzo 40'),
('Paella de mariscos', null, 'Arroz Blanco 100, Camarones 4, Langostino 2, Pulpor 60, Corvina 50, Pimentón Rojo 30, Alverja 20, Caldo de pollo 250, Aceite de Oliva 15, Color 1'),
('Paella valenciana', null, 'Arroz Blanco 100, Muslos de Pollo 120, Cañón de Cerdo 60, Camarones 2, Pimentón Rojo 30, Alverja 20, Habichuela 20, Caldo de pollo 250, Aceite de Oliva 15, Color 1'),
('THAI', null, 'Fideos de Arroz 90, Pechuga de Pollo 120, Camarones 2, Leche de Coco 50, Maní Triturado 10, Salsa de Pescado 10, Raíz China 20, Zanahoria 20, Pimentón Rojo 20, Cilantro 2, Limón 10'),
('Arroz con leche', null, 'Arroz Blanco 30, Leche 120, Leche Condensada 30, Canela en Astilla 1, Azúcar 10'),
('Brevas con arequipe y queso', null, 'Breva 80, Arequipe 30, Queso Blanco 30'),
('Brownie con helado', null, 'Chocolate 25, Mezcla para Bizcocho 30, Mantequilla 10, Huevo 0.3, Helado 60'),
('Flor de manzana y helado', null, 'Manzana Roja 80, Pasta Filo 20, Mantequilla 10, Azúcar 10, Canela en Polvo 0.5, Helado 60'),
('Genovesa de Milo', null, 'Mezcla para Bizcocho 40, Milo 15, Crema de Leche 30, Leche Condensada 15, Huevo 0.3'),
('Leche asada', null, 'Leche 120, Huevo 1, Azúcar 30, Esencia de Vainilla 2'),
('Maracuyá en su concha', null, 'Maracuyá 100, Leche Condensada 30, Crema de Leche 30, Azúcar 5'),
('Milonga (maracuya, flor de jamaica, frutos rojos, limon, coco, café, arequipe)', null, 'Pulpa de Maracuyá 15, Flor de Jamaica 2, Pulpa de Frutos Rojos 15, Zumo de Limón 5, Leche de Coco 15, Café 3, Arequipe 15, Crema de Leche 30, Azúcar 10'),
('Mousse de Chocolate amargo', null, 'Chocolate 40, Crema de Leche 60, Huevo 0.5, Azúcar 10'),
('Napoleon', null, 'Pasta Filo 30, Crema de Leche 40, Leche 40, Huevo 0.3, Azúcar 15, Fécula de Maíz 5, Fresas 30'),
('Pavlova de Fresa', null, 'Huevo 0.7, Azúcar 40, Crema de Leche 40, Fresas 60'),
('Pie de limón con merengue', null, 'Harina de Trigo 30, Mantequilla 15, Leche Condensada 50, Zumo de Limón 20, Huevo 0.8, Azúcar 20'),
('Postre cremoso de arequipe', null, 'Arequipe 50, Crema de Leche 50, Queso Crema 20, Galleta Oreo 1'),
('Postre cremoso de Limón', null, 'Leche Condensada 50, Crema de Leche 50, Zumo de Limón 20, Galleta Oreo 1'),
('Tiramisú', null, 'Mascarpone 60, Crema de Leche 30, Café 6, Mezcla para Bizcocho 30, Azúcar 15, Huevo 0.5, Chocolate 3'),
('Torta de chocolate con helado', null, 'Chocolate 30, Mezcla para Bizcocho 40, Mantequilla 10, Huevo 0.4, Helado 60'),
('Torta de Zanahoria con topping de queso crema', null, 'Zanahoria 50, Harina de Trigo 35, Azúcar 25, Huevo 0.4, Aceite Vegetal 20, Queso Crema 30, Canela en Polvo 0.5, Mix Frutos Secos 5'),
('Trio de Shots', null, 'Chocolate 15, Crema de Leche 40, Arequipe 15, Pulpa de Maracuyá 15, Leche Condensada 20, Galleta Oreo 1'),
('Vanilla Lychee', null, 'Lychee en Almíbar 50, Crema de Leche 50, Esencia de Vainilla 2, Azúcar 10, Leche 30'),
('Volcán de Chocolate', null, 'Chocolate 45, Mantequilla 25, Huevo 1, Azúcar 20, Harina de Trigo 10, Helado 50'),
('Medallones de Pollo encostrado en parmesano', null, 'Pechuga de Pollo 200, Queso Parmesano 25, Panko 15, Huevo 0.3, Papa Criolla 120, Espárragos 50, Salsa Holandesa 30, Mantequilla 10'),
('Medallones de pollo relleno', null, 'Pechuga de Pollo 200, Espinaca 30, Queso Mozzarella 30, Tomate Seco 10, Puré de Papa Criolla 120, Demiglace 30'),
('Pesca blanca con mantequilla de limón y ajo', null, 'Corvina 180, Mantequilla 25, Zumo de Limón 15, Ajo Pelado 5, Arroz de Coco (Preparación) 120, Espárragos 40'),
('Solomito café de paris', null, 'Solomito de Res 200, Mantequilla 20, Finas Hierbas 1, Mostaza Dijon 5, Papa Criolla 120, Espárragos 40, Demiglace 30'),
('Costillas Sant Louis (300g)', null, 'Costilla 300, Salsa BBQ 40, Panela 5'),
('Lomo de Cerdo x 150 gr', null, 'Solomito de Cerdo 150, Marinada 15'),
('Croissant de mantequilla', null, 'Croissant 1, Jamón de Cerdo 40, Queso Mozzarella 30, Mantequilla 5'),
('Lasaña de Pollo, Carne o Mixta', null, 'Pasta de Lasaña 60, Pechuga de Pollo 60, Carne Molida 60, Salsa Pomodoro 60, Salsa Bechamel 80, Queso Mozzarella 40, Queso Parmesano 10'),
('Mini empanadas y arepitas', null, 'Empanadas 4, Arepa de Maíz 2, Queso Costeño 30, Guacamole 30, Salsa de Ají 15'),
('Sándwich en pan campesino', null, 'Pan Artesanal 1, Jamón de Pavo 60, Queso Holandés 40, Lechuga Romana 15, Tomate 25, Mayonesa 15'),
('Demi glace y vino tinto', null, 'Demiglace 40, Vino Tinto 15'),
('Cerveza Coronita', null, 'Cerveza Coronita botella 1'),
('Cervezas Artesanales', null, 'Cerveza artesanal botella 1'),
('Cervezas Nacionales', null, 'Cerveza 330');

create temp table _rec on commit drop as
select s.plato, s.precio, (regexp_match(trim(p), '^(.*) ([0-9.]+)$'))[1] ing, (regexp_match(trim(p), '^(.*) ([0-9.]+)$'))[2]::numeric cant
from _spec s, regexp_split_to_table(s.spec, ', ') p;

do $$
declare falta text; n int;
begin
  select string_agg(distinct ing, ', ') into falta from _rec r where not exists (select 1 from public.ingredientes_catalogo i where i.nombre = r.ing);
  if falta is not null then raise exception 'Insumos que no existen: %', falta; end if;
  select string_agg(distinct plato, ', ') into falta from _rec r
   where (select count(*) from public.platos_catalogo p where p.nombre = r.plato and (r.precio is null or p.precio = r.precio)) <> 1;
  if falta is not null then raise exception 'Platos no encontrados o repetidos: %', falta; end if;
  select count(*) into n from _rec r join public.platos_catalogo p on p.nombre = r.plato and (r.precio is null or p.precio = r.precio)
   where exists (select 1 from public.plato_ingredientes pi where pi.plato_id = p.id);
  if n > 0 then raise exception '% renglones caen en platos que ya tienen receta', n; end if;
end $$;

insert into public.plato_ingredientes (plato_id, ingrediente_id, cantidad)
select p.id, i.id, r.cant
from _rec r join public.platos_catalogo p on p.nombre = r.plato and (r.precio is null or p.precio = r.precio)
join public.ingredientes_catalogo i on i.nombre = r.ing;

update public.platos_catalogo p set porciones_receta = 1, sin_insumos = false,
  notas = concat_ws(E'\n', nullif(p.notas, ''), 'Receta estimada el 2026-12-09 (recorrido): composición por porción según el nombre y la categoría, con los insumos que se compran. Cocina la confirma.')
where p.id in (select p2.id from _rec r join public.platos_catalogo p2 on p2.nombre = r.plato and (r.precio is null or p2.precio = r.precio));
update public.platos_catalogo p set porciones_estimadas = true
where p.id in (select p2.id from _rec r join public.platos_catalogo p2 on p2.nombre = r.plato and (r.precio is null or p2.precio = r.precio));

update public.platos_catalogo set sin_insumos = true,
  notas = concat_ws(E'\n', nullif(notas, ''), 'Sin receta a propósito (2026-12-09): son implementos del servicio, no comida.')
where nombre = 'IMPLEMENTOS PARA EL SERVICIO';

-- Ajuste tras revisar márgenes: porciones de pasabocas que salían por encima del precio.
update public.plato_ingredientes pi set cantidad = x.cant
from (values ('Carrito de perros gourmet','Chorizo Argentino',45), ('Caldito de res con limón y cilantro','Caldo de Costilla',90),
             ('Caldito de res con limón y cilantro','Costilla de Res',15), ('Demi glace y vino tinto','Demiglace',30)) x(plato, ing, cant),
     public.platos_catalogo p, public.ingredientes_catalogo i
where p.nombre = x.plato and i.nombre = x.ing and pi.plato_id = p.id and pi.ingrediente_id = i.id;

-- Recetas estándar de las preparaciones que cocina hace (salsas, dips, bases, mermeladas…) y
-- que estaban cargadas como insumos comprados. Pedido de JP (2026-12-06): "recetas estándar…
-- que tenga sentido con lo que se compra". Solo usan insumos que llegan en facturas de compra
-- o que ya están en la despensa del catálogo (sal, pimienta, harina, leche, especias).
--   · Cada una es una sub-receta (es_subreceta: no sale en el cotizador) con porciones_receta =
--     lo que rinde una receta completa en la unidad del insumo, y queda enlazada al insumo
--     (receta_id + rinde_receta): producirla suma a nevera y su costo sale de sus ingredientes.
--   · porciones_estimadas = true y la nota lo dice: cocina las confirma; el rinde se aprende al pesar.
--   · Sustituciones para no depender de lo que no se compra: almendras por piñones (pesto),
--     aceite de ajonjolí por tahini (hummus), salsa de pescado por anchoa (césar), zumo de limón
--     por vinagre blanco (encurtidos), parmesano por pecorino (cacio e pepe).
--   · No se crean (se compran hechas o les falta el ingrediente clave): Salsa Hoisin, Salsa Miso,
--     Masa de Gyosa, Salsa Togarashi, Aderezo de Queso Azul, Mayonesa Chipotle.

create temporary table _prep (nombre text, rinde numeric, ingredientes jsonb) on commit drop;
insert into _prep values
('Mayonesa', 1100, '{"Huevo":4,"Aceite Vegetal":900,"Zumo de Limón":40,"Mostaza":15,"Sal":10}'),
('Alioli', 1050, '{"Mayonesa":1000,"Ajo Pelado":40,"Zumo de Limón":20,"Sal":3}'),
('Pesto', 1100, '{"Albahaca":400,"Queso Parmesano":200,"Aceite de Oliva":400,"Almendras":100,"Ajo Pelado":20,"Sal":8}'),
('Salsa BBQ', 1500, '{"Pasta de Tomate":600,"Panela":300,"Vinagre Balsámico":100,"Salsa de Soya":60,"Cebolla de Huevo Blanca":300,"Ajo Pelado":30,"Paprika":15,"Agua":400,"Sal":10}'),
('Reducción de Balsámico', 350, '{"Vinagre Balsámico":1000,"Azúcar":100}'),
('Adobo de Pollo', 880, '{"Ajo Pelado":100,"Cebolla de Huevo Blanca":300,"Cebolla de Rama":100,"Zumo de Naranja":200,"Aceite Vegetal":100,"Comino":10,"Paprika":15,"Orégano":10,"Sal":40,"Pimienta negra":10}'),
('Aderezo César', 1050, '{"Mayonesa":800,"Queso Parmesano":150,"Zumo de Limón":60,"Ajo Pelado":20,"Mostaza Dijon":30,"Salsa de Pescado":15,"Pimienta negra":3}'),
('Guacamole', 1000, '{"Aguacate":1000,"Tomate Chonto":150,"Cebolla de Huevo Morada":80,"Cilantro":20,"Zumo de Limón":40,"Sal":10}'),
('Salsa Bechamel', 1000, '{"Leche":1000,"Mantequilla":60,"Harina de Trigo":60,"Nuez Moscada":1,"Sal":5}'),
('Salsa de Tomate', 1000, '{"Tomate Chonto":1200,"Cebolla de Huevo Blanca":150,"Ajo Pelado":20,"Aceite de Oliva":40,"Pasta de Tomate":100,"Azúcar":10,"Sal":10,"Albahaca":10}'),
('Aderezo de Albahaca', 600, '{"Albahaca":100,"Aceite de Oliva":300,"Zumo de Limón":50,"Mayonesa":150,"Ajo Pelado":5,"Sal":5}'),
('Hummus', 1300, '{"Garbanzo":500,"Aceite de Ajonjolí":40,"Aceite de Oliva":100,"Zumo de Limón":80,"Ajo Pelado":20,"Comino":5,"Sal":12,"Agua":300}'),
('Pico de Gallo', 950, '{"Tomate Chonto":600,"Cebolla de Huevo Morada":250,"Cilantro":40,"Zumo de Limón":60,"Sal":8,"Aceite de Oliva":20}'),
('Vinagreta', 500, '{"Aceite de Oliva":300,"Vinagre Balsámico":120,"Mostaza Dijon":30,"Miel de Abejas":40,"Sal":5,"Pimienta negra":2}'),
('Dip de Arándanos', 800, '{"Arándanos":600,"Azúcar":200,"Zumo de Naranja":100,"Canela en Astilla":2}'),
('Mermelada de Tomate', 800, '{"Tomate Chonto":1000,"Azúcar":400,"Zumo de Limón":30,"Canela en Astilla":2}'),
('Puré de Plátano Maduro', 900, '{"Plátano Maduro":1000,"Mantequilla":80,"Crema de Leche":100,"Sal":5}'),
('Salsa de Tamarindo', 600, '{"Pulpa de Tamarindo":300,"Panela":200,"Agua":300,"Salsa de Soya":30,"Ajo Pelado":10,"Jengibre":10}'),
('Salsa Pomodoro', 1000, '{"Tomate Chonto":1300,"Aceite de Oliva":60,"Ajo Pelado":25,"Albahaca":15,"Sal":10,"Azúcar":5}'),
('Aderezo Cítrico', 500, '{"Zumo de Naranja":200,"Zumo de Limón":80,"Aceite de Oliva":200,"Miel de Abejas":30,"Sal":4}'),
('Aderezo Waldorf', 1000, '{"Mayonesa":500,"Yogurt Griego":350,"Zumo de Limón":40,"Miel de Abejas":40,"Sal":5,"Pimienta negra":2}'),
('Caldo de pollo', 3000, '{"Muslos de Pollo":1500,"Zanahoria":200,"Cebolla de Rama":150,"Apio":100,"Ajo Pelado":15,"Sal":15,"Agua":4000,"Tomillo":3}'),
('Cebolla Encurtida', 900, '{"Cebolla de Huevo Morada":800,"Zumo de Limón":150,"Azúcar":30,"Sal":15}'),
('Chutney de Lulo', 700, '{"Pulpa de Lulo":600,"Azúcar":250,"Cebolla de Huevo Morada":100,"Jengibre":10,"Vinagre Balsámico":30}'),
('Crema de Cangrejo', 800, '{"Jaiba":400,"Queso Crema":300,"Crema de Leche":100,"Zumo de Limón":15,"Cebollín":10,"Sal":3}'),
('Dip de Hierbas', 600, '{"Yogurt Griego":300,"Sour Cream":200,"Perejil":20,"Cebollín":20,"Eneldo":10,"Ajo Pelado":5,"Zumo de Limón":20,"Sal":5}'),
('Guayaba (Salsa)', 800, '{"Bocadillo de Guayaba":500,"Agua":300,"Zumo de Limón":20}'),
('Marinada', 560, '{"Salsa de Soya":200,"Aceite Vegetal":150,"Ajo Pelado":30,"Jengibre":30,"Miel de Abejas":100,"Zumo de Limón":60,"Pimienta negra":3}'),
('Mayonesa de Sriracha', 600, '{"Mayonesa":500,"Sriracha":80,"Zumo de Limón":20}'),
('Mermelada', 1000, '{"Pulpa de Frutos Rojos":1000,"Azúcar":500,"Zumo de Limón":30}'),
('Mermelada de Cebolla', 600, '{"Cebolla de Huevo Morada":1000,"Azúcar":200,"Vinagre Balsámico":80,"Mantequilla":40,"Sal":5}'),
('Mermelada de Uchuva', 800, '{"Uchuva":1000,"Azúcar":400,"Zumo de Limón":20}'),
('Puré de Papa Criolla', 1100, '{"Papa Criolla":1000,"Mantequilla":80,"Crema de Leche":150,"Sal":8}'),
('Reducción de Vino Blanco', 400, '{"Vino blanco":750,"Cebolla de Huevo Blanca":50,"Mantequilla":50,"Crema de Leche":100}'),
('Salsa Agridulce', 700, '{"Piña":300,"Azúcar":150,"Salsa de Soya":50,"Pasta de Tomate":80,"Vinagre Balsámico":50,"Agua":200,"Fécula de Maíz":20}'),
('Salsa Cacio e Pepe', 600, '{"Queso Parmesano":300,"Pimienta negra":15,"Mantequilla":60,"Crema de Leche":250}'),
('Salsa de Ají', 600, '{"Rocoto":100,"Cebolla de Rama":80,"Cilantro":30,"Tomate Chonto":200,"Zumo de Limón":60,"Agua":150,"Sal":8}'),
('Salsa de Alcaparras', 600, '{"Mantequilla":150,"Alcaparras":80,"Zumo de Limón":60,"Vino blanco":150,"Crema de Leche":200,"Perejil":10}'),
('Salsa Encocada', 1000, '{"Leche de Coco":800,"Cebolla de Huevo Blanca":150,"Pimentón Rojo":100,"Ajo Pelado":15,"Cilantro":15,"Sal":8,"Aceite Vegetal":20}'),
('Salsa Holandesa', 600, '{"Huevo":6,"Mantequilla":450,"Zumo de Limón":30,"Sal":4}'),
('Salsa Oriental', 700, '{"Salsa de Soya":250,"Miel de Abejas":150,"Jengibre":20,"Ajo Pelado":20,"Aceite de Ajonjolí":30,"Agua":250,"Fécula de Maíz":20}'),
('Salsa para Carne', 1000, '{"Demiglace":600,"Vino Tinto":300,"Cebolla de Huevo Blanca":100,"Mantequilla":50,"Romero":5}'),
('Salsa Tres Pimientas', 700, '{"Demiglace":300,"Crema de Leche":400,"Pimienta negra":15,"Pimienta Blanca":5,"Paprika":5,"Cebolla de Huevo Blanca":60,"Mantequilla":30}');

do $$
declare p record; k text; v numeric; v_ing uuid; v_receta uuid; v_unidad text; faltan text := '';
begin
  -- Todo nombre debe existir tal cual: si no, no se carga nada.
  for p in select * from _prep loop
    if not exists (select 1 from public.ingredientes_catalogo where nombre = p.nombre) then faltan := faltan || 'preparación ' || p.nombre || '; '; end if;
    for k in select jsonb_object_keys(p.ingredientes) loop
      if not exists (select 1 from public.ingredientes_catalogo where nombre = k) then faltan := faltan || k || ' (en ' || p.nombre || '); '; end if;
    end loop;
  end loop;
  if faltan <> '' then raise exception 'Insumos que no existen: %', faltan; end if;

  for p in select * from _prep loop
    select id, unidad into v_ing, v_unidad from public.ingredientes_catalogo where nombre = p.nombre;
    continue when exists (select 1 from public.ingredientes_catalogo where id = v_ing and receta_id is not null);
    insert into public.platos_catalogo (nombre, precio, categoria, tipo_menu, porciones_receta, rendimiento_unidad, es_subreceta, porciones_estimadas, notas)
    values (p.nombre, 0, 'Preparaciones', 'Menu General', p.rinde, v_unidad, true, true,
            'Receta estándar cargada el 2026-12-06 con insumos que se compran; rinde estimado ' || p.rinde || ' ' || v_unidad
            || ' por receta. Confirmar con cocina (el rinde se aprende al pesar lo producido).')
    returning id into v_receta;
    for k, v in select key, value::numeric from jsonb_each_text(p.ingredientes) loop
      insert into public.plato_ingredientes (plato_id, ingrediente_id, cantidad)
      values (v_receta, (select id from public.ingredientes_catalogo where nombre = k), v);
    end loop;
    update public.ingredientes_catalogo set receta_id = v_receta, rinde_receta = p.rinde, rinde_aprendido = false where id = v_ing;
  end loop;
end $$;

-- Las preparaciones que usan otras (alioli → mayonesa) necesitan dos pasadas.
select public.fn_recalcular_preparaciones();
select public.fn_recalcular_preparaciones();

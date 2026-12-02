-- Mapas por calles sin llave de Google en el navegador: la caché de tiempos entre puntos (rutas_cache)
-- guarda también el trazado (polilínea codificada de Google) de cada par origen → destino. Lo llenan
-- el optimizador de la semana y los mapas al pedir rutas por el proxy (maps-proxy), y lo leen los
-- mapas de Logística, Mi ruta y la ficha del evento para no volver a consultar a Google.
--
-- Mientras esta columna no exista, la app sigue funcionando: guarda solo los tiempos y los mapas
-- piden el trazado al proxy (con caché en memoria) o dibujan una línea recta punteada.
-- Las políticas de rutas_cache no cambian: leen todos los usuarios con sesión; escriben admin,
-- logística, bodega y comercial (el conductor solo lee).

alter table public.rutas_cache
  add column if not exists polilinea text;

comment on column public.rutas_cache.polilinea is
  'Trazado de Google (polilínea codificada, precisión 1e-5) de origen a destino; null = sin trazado guardado.';

-- Que la API vea la columna nueva sin esperar.
notify pgrst, 'reload schema';

/**
 * Llave de Google Maps SOLO para el mapa del navegador (Maps JavaScript API), restringida al dominio
 * de la app. La llave del servidor (rutas, lugares) sigue en el proxy y nunca llega al navegador.
 * Sin esta variable, el tablero usa el mapa abierto (OpenStreetMap).
 */
export const LLAVE_MAPA_NAVEGADOR = (import.meta.env.VITE_GOOGLE_MAPS_BROWSER_KEY as string | undefined) || undefined;

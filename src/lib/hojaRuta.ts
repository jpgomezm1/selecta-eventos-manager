/** F3.2 · reglas de la hoja de ruta del conductor (sin dependencias de UI, con pruebas). */

export type TipoParada = "cargue" | "entrega_bodega" | "entrega_cocina" | "recogida" | "urgente" | "regreso";
export type EstadoParada = "pendiente" | "en_ruta" | "llego" | "hecha" | "omitida";

export const ETIQUETA_TIPO: Record<TipoParada, string> = {
  cargue: "Cargar",
  entrega_bodega: "Entregar menaje",
  entrega_cocina: "Entregar comida",
  recogida: "Descargar en bodega",
  urgente: "Envío urgente",
  regreso: "Regreso a la base",
};

/**
 * En una recogida, el plan arma dos paradas: la carga en el lugar del evento (ahí se recoge el menaje)
 * y la llegada a bodega (solo descargar; el conteo es en bodega).
 */
export const esRecogerEnEvento = (tipo: TipoParada, tramoTipo?: string | null) => tipo === "cargue" && tramoTipo === "recogida";

/** Nombre de la parada para el conductor, teniendo en cuenta el tipo del tramo. */
export function etiquetaParada(tipo: TipoParada, tramoTipo?: string | null): string {
  return esRecogerEnEvento(tipo, tramoTipo) ? "Recoger en el evento" : ETIQUETA_TIPO[tipo];
}

/** La parada es en el lugar del evento (entregas, envíos urgentes y la recogida allá), no en bodega, cocina o la base. */
export const esParadaEnEvento = (tipo: TipoParada, tramoTipo?: string | null) =>
  tipo === "entrega_bodega" || tipo === "entrega_cocina" || tipo === "urgente" || esRecogerEnEvento(tipo, tramoTipo);

/** Entregas, envíos urgentes y la recogida en el evento: al cerrarla se pide foto o firma. */
export const pideEvidencia = esParadaEnEvento;

/** Dirección que ve el conductor: la del lugar del evento solo en las paradas allá; cargar o descargar en bodega muestra la bodega. */
export function direccionParada(p: { tipo: TipoParada; tramo_tipo?: string | null; lugar: string; restricciones?: { direccion?: string | null } | null }): string {
  return esParadaEnEvento(p.tipo, p.tramo_tipo) ? (p.restricciones?.direccion ?? p.lugar) : p.lugar;
}

/** QA 21-dic (hallazgo 23): el conductor ve el nombre del lugar ("Club Laureles") además de la dirección. */
export function lugarParaMostrar(p: { tipo: TipoParada; tramo_tipo?: string | null; lugar: string; restricciones?: { direccion?: string | null } | null }): string {
  const dir = direccionParada(p);
  // El plan guarda el lugar como "Club Laureles · Cra 70 #44-10": el nombre es lo de antes del punto.
  const nombre = (p.lugar ?? "").split(" · ")[0].trim();
  return esParadaEnEvento(p.tipo, p.tramo_tipo) && nombre && dir && !dir.includes(nombre) ? `${nombre} · ${dir}` : dir;
}

/** Por qué el conductor no puede marcar esta parada todavía (null = puede). QA 21-dic, hallazgo 23. */
export function bloqueoParada(
  fechaRuta: string,
  hoy: string,
  paradaId: string,
  actual: { id: string; orden: number; tipo: TipoParada; tramo_tipo?: string | null } | null
): string | null {
  if (fechaRuta < hoy) return "Esta ruta ya pasó. Si quedó algo sin cerrar, avísale a logística.";
  if (actual && actual.id !== paradaId) return `Primero cierra la parada ${actual.orden} (${etiquetaParada(actual.tipo, actual.tramo_tipo)}).`;
  return null;
}

/** Siguiente botón que ve el conductor según el tipo y el estado de la parada. */
export function siguienteAccion(tipo: TipoParada, estado: EstadoParada, tramoTipo?: string | null): { estado: EstadoParada; etiqueta: string } | null {
  if (estado === "hecha" || estado === "omitida") return null;
  if (esRecogerEnEvento(tipo, tramoTipo)) {
    if (estado === "pendiente") return { estado: "en_ruta", etiqueta: "Salí para allá" };
    if (estado === "en_ruta") return { estado: "llego", etiqueta: "Llegué" };
    return { estado: "hecha", etiqueta: "Recogido" };
  }
  if (tipo === "recogida") return estado === "pendiente" ? { estado: "llego", etiqueta: "Llegué a bodega" } : { estado: "hecha", etiqueta: "Descargado" };
  if (tipo === "cargue") return estado === "pendiente" ? { estado: "llego", etiqueta: "Llegué a cargar" } : { estado: "hecha", etiqueta: "Cargado" };
  if (tipo === "regreso") return estado === "pendiente" ? { estado: "en_ruta", etiqueta: "Voy de regreso" } : { estado: "hecha", etiqueta: "Llegué a la base" };
  if (estado === "pendiente") return { estado: "en_ruta", etiqueta: "Salí para allá" };
  if (estado === "en_ruta") return { estado: "llego", etiqueta: "Llegué" };
  return { estado: "hecha", etiqueta: "Entregado" };
}

/** La parada en la que va el conductor: la primera sin cerrar. */
export function paradaActual<T extends { estado: EstadoParada; orden: number }>(paradas: T[]): T | null {
  return [...paradas].sort((a, b) => a.orden - b.orden).find((p) => p.estado !== "hecha" && p.estado !== "omitida") ?? null;
}

const destino = (lat: number | null, lng: number | null, lugar: string) =>
  lat != null && lng != null ? `${lat},${lng}` : lugar;

export function enlaceGoogleMaps(lat: number | null, lng: number | null, lugar: string): string {
  return `https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(destino(lat, lng, lugar))}&travelmode=driving`;
}

export function enlaceWaze(lat: number | null, lng: number | null, lugar: string): string {
  return lat != null && lng != null
    ? `https://waze.com/ul?ll=${lat},${lng}&navigate=yes`
    : `https://waze.com/ul?q=${encodeURIComponent(lugar)}&navigate=yes`;
}

/** Enlace tel: con solo dígitos y +; null si no queda un número usable. */
export function enlaceTelefono(tel: string | null | undefined): string | null {
  const limpio = (tel ?? "").replace(/[^\d+]/g, "");
  return limpio.replace(/\D/g, "").length >= 7 ? `tel:${limpio}` : null;
}

export interface ItemCarga {
  nombre: string;
  cantidad: number;
  embalaje: string;
  embalajes: number | null;
}

/** Totales por tipo de embalaje (cajas, canastas…); lo que no tiene embalaje definido va "suelto". */
export function totalesPorEmbalaje(items: ItemCarga[]): Array<{ embalaje: string; embalajes: number | null; unidades: number }> {
  const m = new Map<string, { embalaje: string; embalajes: number | null; unidades: number }>();
  for (const i of items) {
    const k = i.embalaje || "Suelto";
    const t = m.get(k) ?? { embalaje: k, embalajes: 0, unidades: 0 };
    t.unidades += Number(i.cantidad) || 0;
    t.embalajes = i.embalajes == null || t.embalajes == null ? null : t.embalajes + i.embalajes;
    m.set(k, t);
  }
  return [...m.values()].sort((a, b) => a.embalaje.localeCompare(b.embalaje, "es"));
}

/** Diferencia en minutos entre la hora real y la estimada (+ = tarde). */
export function minutosDeRetraso(estimada: string | null, real: string | null): number | null {
  if (!estimada || !real) return null;
  return Math.round((new Date(real).getTime() - new Date(estimada).getTime()) / 60000);
}

/** Día de jornada de hoy en Colombia (la madrugada es de la noche anterior), yyyy-MM-dd. */
export function hoyJornada(ahora = new Date()): string {
  const d = new Date(ahora.getTime() - 5 * 3600_000 - 5 * 3600_000);
  return d.toISOString().slice(0, 10);
}

/** "7 cajas", "1 caja", "6 canastas", "2 bolsones": plural simple en español para los embalajes. */
export function cantidadEmbalaje(n: number, nombre: string): string {
  const palabra = nombre.trim().toLowerCase();
  // QA 21-dic (hallazgo 37): las abreviaturas no se pluralizan ("70 undes").
  if (/^(und|unds|u|un|und\.)$/.test(palabra)) return `${n} ${n === 1 ? "unidad" : "unidades"}`;
  if (/^(kg|g|gr|ml|l|lt|m|cm)\.?$/.test(palabra)) return `${n} ${palabra}`;
  if (n === 1 || !palabra) return `${n} ${palabra}`.trim();
  const sinTildeFinal = palabra.replace(/([áéíóú])([ns])$/, (_, v: string, c: string) => "aeiou"["áéíóú".indexOf(v)] + c);
  const plural = /[aeiouáéó]$/.test(palabra) ? `${palabra}s` : /z$/.test(palabra) ? `${palabra.slice(0, -1)}ces` : `${sinTildeFinal}es`;
  return `${n} ${plural}`;
}

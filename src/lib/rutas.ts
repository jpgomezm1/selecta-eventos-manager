/**
 * F2.4.4 · recorrido completo de un tramo, viaje por viaje (2b §22). El camión sale de su base
 * (la cocina de Medellín) y vuelve a ella; los km sin carga también cuestan.
 *
 *   entrega (bodega, cocina, urgente):  base → origen (vacío) · origen → lugar (cargado) × viajes
 *                                       · lugar → origen (vacío) × (viajes − 1) · lugar → base (vacío)
 *   recogida:                            base → lugar (vacío) · lugar → destino (cargado) × viajes
 *                                       · destino → lugar (vacío) × (viajes − 1) · destino → base (vacío)
 * Los tramos entre puntos que son el mismo lugar (< 200 m, p. ej. base = cocina) se omiten.
 */
export interface Punto {
  lat: number;
  lng: number;
}

export interface Pierna {
  desde: Punto;
  hasta: Punto;
  veces: number;
  cargado: boolean;
}

export interface ResultadoPierna {
  km: number;
  minutos: number;
  polilinea?: string | null;
}

const RADIO_TIERRA_M = 6_371_000;

/** Distancia en línea recta (m), para saber si dos puntos son el mismo lugar. */
export function distanciaM(a: Punto, b: Punto): number {
  const rad = (g: number) => (g * Math.PI) / 180;
  const dLat = rad(b.lat - a.lat);
  const dLng = rad(b.lng - a.lng);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 2 * RADIO_TIERRA_M * Math.asin(Math.sqrt(h));
}

const mismoLugar = (a: Punto, b: Punto) => distanciaM(a, b) < 200;

export function planearPiernas(p: {
  tipo: "entrega_bodega" | "entrega_cocina" | "urgente" | "recogida" | "montaje" | "moto" | "mensajeria";
  viajes: number;
  base: Punto;
  deposito: Punto;
  lugar: Punto;
  /**
   * true = el camión sale de su base y vuelve a ella (recorrido completo).
   * false = como el Excel de tarifas: ida y vuelta entre el origen y el lugar, sin la base.
   */
  incluirBase?: boolean;
}): Pierna[] {
  const v = Math.max(1, Math.round(p.viajes || 1));
  const recogida = p.tipo === "recogida";
  const carga = recogida ? { desde: p.lugar, hasta: p.deposito } : { desde: p.deposito, hasta: p.lugar };
  const piernas: Pierna[] =
    p.incluirBase === false
      ? [
          { desde: carga.desde, hasta: carga.hasta, veces: v, cargado: true },
          { desde: carga.hasta, hasta: carga.desde, veces: v, cargado: false },
        ]
      : [
          { desde: p.base, hasta: carga.desde, veces: 1, cargado: false },
          { desde: carga.desde, hasta: carga.hasta, veces: v, cargado: true },
          { desde: carga.hasta, hasta: carga.desde, veces: v - 1, cargado: false },
          { desde: carga.hasta, hasta: p.base, veces: 1, cargado: false },
        ];
  return piernas.filter((x) => x.veces > 0 && !mismoLugar(x.desde, x.hasta));
}

/** Clave de un par de puntos (6 decimales ≈ 10 cm) para no consultar dos veces la misma ruta. */
export const clavePar = (a: Punto, b: Punto) => `${a.lat.toFixed(6)},${a.lng.toFixed(6)}>${b.lat.toFixed(6)},${b.lng.toFixed(6)}`;

export function totalizar(piernas: Pierna[], rutas: Map<string, ResultadoPierna>) {
  let kmCargado = 0;
  let kmVacio = 0;
  let minutos = 0;
  const polilineas: string[] = [];
  for (const p of piernas) {
    const r = rutas.get(clavePar(p.desde, p.hasta));
    if (!r) throw new Error("Falta una ruta del recorrido");
    if (p.cargado) kmCargado += r.km * p.veces;
    else kmVacio += r.km * p.veces;
    minutos += r.minutos * p.veces;
    if (p.cargado && r.polilinea) polilineas.push(r.polilinea);
  }
  const red = (n: number) => Math.round(n * 10) / 10;
  return { kmCargado: red(kmCargado), kmVacio: red(kmVacio), minutos: Math.round(minutos), polilineas };
}

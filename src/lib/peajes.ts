/**
 * F2.4.5 · peajes sobre una ruta. Google devuelve el trazado como polilínea codificada; se decodifica
 * y se mira qué casetas quedan a menos de RADIO_M del trazado. Las casetas de un mismo `grupo`
 * (las dos del Túnel de Oriente) cobran un solo paso.
 */
import type { Punto } from "./rutas";

export const RADIO_M = 150;

export interface Peaje {
  id: string;
  nombre: string;
  grupo: string | null;
  lat: number | null;
  lng: number | null;
  tarifas: Record<string, number>;
  restringe_carga_desde: number | null;
  activo: boolean;
  corredor?: string;
  fuente?: string | null;
}

export interface PeajeDetectado {
  id: string;
  nombre: string;
  /** Valor por paso para la categoría del vehículo; null = precio por confirmar. */
  valor: number | null;
  restringido: boolean;
}

/** Algoritmo de polilínea codificada de Google (precisión 1e-5). */
export function decodificarPolilinea(codigo: string): Punto[] {
  const puntos: Punto[] = [];
  let i = 0;
  let lat = 0;
  let lng = 0;
  while (i < codigo.length) {
    for (const eje of [0, 1]) {
      let resultado = 0;
      let corrimiento = 0;
      let b: number;
      do {
        b = codigo.charCodeAt(i++) - 63;
        resultado |= (b & 0x1f) << corrimiento;
        corrimiento += 5;
      } while (b >= 0x20);
      const delta = resultado & 1 ? ~(resultado >> 1) : resultado >> 1;
      if (eje === 0) lat += delta;
      else lng += delta;
    }
    puntos.push({ lat: lat / 1e5, lng: lng / 1e5 });
  }
  return puntos;
}

/** Codifica (para pruebas y para trazados armados a mano). */
export function codificarPolilinea(puntos: Punto[]): string {
  let salida = "";
  let pLat = 0;
  let pLng = 0;
  const cod = (v: number) => {
    let n = v < 0 ? ~(v << 1) : v << 1;
    let s = "";
    while (n >= 0x20) {
      s += String.fromCharCode((0x20 | (n & 0x1f)) + 63);
      n >>= 5;
    }
    return s + String.fromCharCode(n + 63);
  };
  for (const p of puntos) {
    const lat = Math.round(p.lat * 1e5);
    const lng = Math.round(p.lng * 1e5);
    salida += cod(lat - pLat) + cod(lng - pLng);
    pLat = lat;
    pLng = lng;
  }
  return salida;
}

/** Distancia (m) de un punto a un segmento, en proyección local (sirve a escala de pocos km). */
function distanciaASegmentoM(p: Punto, a: Punto, b: Punto): number {
  const kLat = 111_320;
  const kLng = 111_320 * Math.cos((p.lat * Math.PI) / 180);
  const ax = (a.lng - p.lng) * kLng;
  const ay = (a.lat - p.lat) * kLat;
  const bx = (b.lng - p.lng) * kLng;
  const by = (b.lat - p.lat) * kLat;
  const dx = bx - ax;
  const dy = by - ay;
  const largo2 = dx * dx + dy * dy;
  const t = largo2 === 0 ? 0 : Math.max(0, Math.min(1, -(ax * dx + ay * dy) / largo2));
  const x = ax + t * dx;
  const y = ay + t * dy;
  return Math.sqrt(x * x + y * y);
}

export function pasaCerca(trazado: Punto[], p: Punto, radio = RADIO_M): boolean {
  if (trazado.length === 1) return distanciaASegmentoM(p, trazado[0], trazado[0]) <= radio;
  for (let i = 1; i < trazado.length; i++) {
    if (distanciaASegmentoM(p, trazado[i - 1], trazado[i]) <= radio) return true;
  }
  return false;
}

/** Peajes que cruza un trazado, con el valor de la categoría del vehículo. */
export function detectarPeajes(trazado: Punto[], peajes: Peaje[], categoria: number): PeajeDetectado[] {
  const vistos = new Set<string>();
  const salida: PeajeDetectado[] = [];
  for (const pj of peajes) {
    if (!pj.activo || pj.lat == null || pj.lng == null) continue;
    const clave = pj.grupo ?? pj.id;
    if (vistos.has(clave)) continue;
    if (!pasaCerca(trazado, { lat: pj.lat, lng: pj.lng })) continue;
    vistos.add(clave);
    const valor = pj.tarifas?.[String(categoria)];
    salida.push({
      id: pj.id,
      nombre: pj.grupo === "tunel_oriente" ? "Túnel de Oriente" : pj.nombre,
      valor: typeof valor === "number" ? valor : null,
      restringido: pj.restringe_carga_desde != null && categoria >= pj.restringe_carga_desde,
    });
  }
  return salida;
}

/**
 * Lógica pura de los mapas (sin Leaflet ni red, con pruebas): qué líneas dibujar entre paradas,
 * de dónde sale cada trazado (polilínea guardada, caché o línea recta de respaldo), cómo numerar
 * los marcadores y qué encuadre usar.
 */
import { decodificarPolilinea } from "./peajes";
import { distanciaM, type Punto } from "./rutas";

/** Un trayecto que se quiere dibujar: de un punto a otro, con el color de su camión. */
export interface TrayectoMapa {
  desde: Punto;
  hasta: Punto;
  color: string;
  /** Polilínea de Google ya conocida (guardada al costear el tramo). */
  polilinea?: string | null;
}

/** Línea lista para el mapa. "calle" = trazado real; "recta" = respaldo punteado. */
export interface LineaMapa {
  puntos: Punto[];
  color: string;
  tipo: "calle" | "recta";
}

/** Misma clave que la caché de tiempos (rutas_cache): "lat,lng" con 5 decimales. */
export const clavePunto = (p: Punto) => `${p.lat.toFixed(5)},${p.lng.toFixed(5)}`;
export const claveTrayecto = (a: Punto, b: Punto) => `${clavePunto(a)}>${clavePunto(b)}`;

/** Dos puntos a menos de esto son el mismo lugar (no se dibuja línea entre ellos). */
export const MISMO_LUGAR_M = 60;
/** Una polilínea guardada sirve para un trayecto si sus extremos caen a menos de esto de las paradas. */
export const TOLERANCIA_EXTREMOS_M = 800;

export const puntoValido = (p: { lat: number | null | undefined; lng: number | null | undefined } | null | undefined): p is Punto =>
  !!p && typeof p.lat === "number" && typeof p.lng === "number" && Number.isFinite(p.lat) && Number.isFinite(p.lng) &&
  Math.abs(p.lat) <= 90 && Math.abs(p.lng) <= 180 && !(p.lat === 0 && p.lng === 0);

/** Trayectos parada a parada de un recorrido (omite paradas sin ubicación y saltos al mismo lugar). */
export function trayectosDeParadas(paradas: Array<{ lat: number | null; lng: number | null }>, color: string): TrayectoMapa[] {
  const validas = paradas.filter(puntoValido).map((p) => ({ lat: p.lat, lng: p.lng }));
  const out: TrayectoMapa[] = [];
  for (let i = 1; i < validas.length; i++) {
    const a = validas[i - 1];
    const b = validas[i];
    if (distanciaM(a, b) < MISMO_LUGAR_M) continue;
    out.push({ desde: a, hasta: b, color });
  }
  return out;
}

/** Decodifica sin romper: una polilínea dañada se trata como si no hubiera. */
export function decodificarSeguro(codigo: string | null | undefined): Punto[] | null {
  if (!codigo) return null;
  try {
    const puntos = decodificarPolilinea(codigo).filter(puntoValido);
    return puntos.length >= 2 ? puntos : null;
  } catch {
    return null;
  }
}

/** ¿La polilínea va de `desde` a `hasta`? (sus extremos caen cerca de las dos paradas). */
export function polilineaCubre(puntos: Punto[], desde: Punto, hasta: Punto, tolerancia = TOLERANCIA_EXTREMOS_M): boolean {
  if (puntos.length < 2) return false;
  return distanciaM(puntos[0], desde) <= tolerancia && distanciaM(puntos[puntos.length - 1], hasta) <= tolerancia;
}

/** Trayectos a los que les falta trazado (ni polilínea propia ni en la caché), sin repetir. */
export function trayectosSinTrazado(trayectos: TrayectoMapa[], cache: ReadonlyMap<string, string | null>): Array<{ desde: Punto; hasta: Punto }> {
  const vistos = new Set<string>();
  const out: Array<{ desde: Punto; hasta: Punto }> = [];
  for (const t of trayectos) {
    if (decodificarSeguro(t.polilinea)) continue;
    const k = claveTrayecto(t.desde, t.hasta);
    if (cache.has(k) || vistos.has(k)) continue;
    vistos.add(k);
    out.push({ desde: t.desde, hasta: t.hasta });
  }
  return out;
}

/**
 * Líneas del mapa: polilínea propia del trayecto → polilínea de la caché → línea recta (punteada).
 * La caché guarda `null` cuando ya se preguntó y no hubo trazado (no se vuelve a pedir).
 */
export function armarLineas(trayectos: TrayectoMapa[], cache: ReadonlyMap<string, string | null>): LineaMapa[] {
  return trayectos.map((t) => {
    const propia = decodificarSeguro(t.polilinea);
    const calle = propia ?? decodificarSeguro(cache.get(claveTrayecto(t.desde, t.hasta)));
    return calle
      ? { puntos: calle, color: t.color, tipo: "calle" as const }
      : { puntos: [t.desde, t.hasta], color: t.color, tipo: "recta" as const };
  });
}

/**
 * Asigna polilíneas guardadas (las de un tramo del evento) a los trayectos que cubren; los que no
 * encuentran una quedan sin polilínea para pedirla aparte o dibujarla recta.
 */
export function asignarPolilineas(trayectos: TrayectoMapa[], polilineas: Array<string | null | undefined>): TrayectoMapa[] {
  const decodificadas = polilineas.map((c) => ({ codigo: c, puntos: decodificarSeguro(c) })).filter((x) => x.puntos);
  return trayectos.map((t) => {
    if (decodificarSeguro(t.polilinea)) return t;
    const hallada = decodificadas.find((d) => polilineaCubre(d.puntos!, t.desde, t.hasta));
    return hallada ? { ...t, polilinea: hallada.codigo } : t;
  });
}

/** Tramo del evento, con lo mínimo para el mapa. */
export interface TramoParaMapa {
  id: string;
  tipo: string;
  estado: string;
  /** Nombre del origen y del destino ("Bodega", "Cocina", el lugar). */
  origen: string;
  destino: string;
  destino_lat?: number | null;
  destino_lng?: number | null;
  polilineas?: string[] | null;
}

/** Tipos de tramo que no van en camión (no se dibujan). */
const SIN_RECORRIDO = new Set(["montaje", "moto", "mensajeria"]);

/**
 * Recorrido de cada tramo del evento: bodega/cocina → lugar (en la recogida, al revés).
 * La bodega sale de `depositos` (fn_datos_ruteo) o, si no se pudo leer, del extremo de la polilínea guardada.
 */
export function trayectosDeTramos(
  tramos: TramoParaMapa[],
  puntos: ReadonlyMap<string, { deposito: Punto | null; lugar: Punto | null }>,
  colorDe: (i: number) => string
): { trayectos: TrayectoMapa[]; lugar: Punto | null; depositos: Array<{ punto: Punto; nombre: string; color: string }> } {
  const trayectos: TrayectoMapa[] = [];
  const depositos: Array<{ punto: Punto; nombre: string; color: string }> = [];
  let lugar: Punto | null = null;
  const activos = tramos.filter((t) => t.estado !== "cancelado" && !SIN_RECORRIDO.has(t.tipo));
  activos.forEach((t, i) => {
    const color = colorDe(i);
    const datos = puntos.get(t.id);
    const propio = { lat: t.destino_lat ?? null, lng: t.destino_lng ?? null };
    const sitio = puntoValido(propio) ? propio : puntoValido(datos?.lugar) ? datos!.lugar! : null;
    if (sitio && !lugar) lugar = sitio;
    const recogida = t.tipo === "recogida";
    const trazos = (t.polilineas ?? []).map(decodificarSeguro).filter((x): x is Punto[] => !!x);
    // Sin depósito conocido, el extremo de la polilínea con carga que no es el lugar.
    const delTrazo = trazos[0] ? (recogida ? trazos[0][trazos[0].length - 1] : trazos[0][0]) : null;
    const deposito = puntoValido(datos?.deposito) ? datos!.deposito! : delTrazo;
    if (!sitio || !deposito) return;
    const nombreDeposito = recogida ? t.destino : t.origen;
    if (!depositos.some((d) => distanciaM(d.punto, deposito) < MISMO_LUGAR_M)) depositos.push({ punto: deposito, nombre: nombreDeposito, color });
    if (distanciaM(deposito, sitio) < MISMO_LUGAR_M) return;
    const [desde, hasta] = recogida ? [sitio, deposito] : [deposito, sitio];
    trayectos.push(...asignarPolilineas([{ desde, hasta, color }], t.polilineas ?? []));
  });
  return { trayectos, lugar, depositos };
}

/** Marcador numerado. Las paradas de un mismo camión en el mismo lugar se juntan ("1 · 6"). */
export interface MarcadorParada {
  punto: Punto;
  color: string;
  etiqueta: string;
  titulo: string;
}

export function marcadoresDeParadas(
  paradas: Array<{ lat: number | null; lng: number | null; numero: number; titulo: string }>,
  color: string
): MarcadorParada[] {
  const grupos: Array<{ punto: Punto; numeros: number[]; titulos: string[] }> = [];
  for (const p of paradas) {
    if (!puntoValido(p)) continue;
    const punto = { lat: p.lat, lng: p.lng };
    const g = grupos.find((x) => distanciaM(x.punto, punto) < MISMO_LUGAR_M);
    if (g) {
      g.numeros.push(p.numero);
      g.titulos.push(`${p.numero}. ${p.titulo}`);
    } else grupos.push({ punto, numeros: [p.numero], titulos: [`${p.numero}. ${p.titulo}`] });
  }
  return grupos.map((g) => ({
    punto: g.punto,
    color,
    etiqueta: g.numeros.length > 2 ? `${g.numeros[0]}+` : g.numeros.join(" · "),
    titulo: g.titulos.join("\n"),
  }));
}

/** Límites [[sur, oeste], [norte, este]] de todos los puntos; null si no hay ninguno. */
export function limites(puntos: Punto[]): [[number, number], [number, number]] | null {
  const v = puntos.filter(puntoValido);
  if (v.length === 0) return null;
  let s = v[0].lat, n = v[0].lat, o = v[0].lng, e = v[0].lng;
  for (const p of v) {
    s = Math.min(s, p.lat);
    n = Math.max(n, p.lat);
    o = Math.min(o, p.lng);
    e = Math.max(e, p.lng);
  }
  return [[s, o], [n, e]];
}

/** Escapa texto para meterlo en el HTML de un marcador. */
export const escaparHtml = (t: string) =>
  t.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);

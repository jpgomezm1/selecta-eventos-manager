import { FunctionsHttpError } from "@supabase/supabase-js";
import { supabase } from "./client";

/** Llamadas al proxy de Google Maps (edge function maps-proxy, F0.6.1). */
export type SugerenciaLugar = { placeId: string; principal: string; secundario: string; ciudad: string | null };
export type LugarGoogle = {
  nombre: string;
  direccion: string;
  ciudad: string | null;
  lat: number;
  lng: number;
  place_id: string;
  direccion_normalizada: string;
};

async function llamar(body: Record<string, unknown>): Promise<unknown | "no_configurado"> {
  const { data, error } = await supabase.functions.invoke("maps-proxy", { body });
  if (error) {
    // 503 = sin llave; 403 = la llave existe pero la API no está activa en Google Cloud.
    // En ambos casos el buscador se oculta y el lugar se escribe a mano.
    const status = error instanceof FunctionsHttpError ? error.context?.status : undefined;
    if (status === 503 || status === 403) return "no_configurado";
    throw error;
  }
  // Geocoding responde 200 con status REQUEST_DENIED cuando la API está apagada.
  if ((data as { status?: string })?.status === "REQUEST_DENIED") return "no_configurado";
  return data;
}

/** "Rionegro, Antioquia, Colombia" → "Rionegro" */
function ciudadDe(texto?: string): string | null {
  const primera = texto?.split(",")[0]?.trim();
  return primera || null;
}

export async function buscarLugares(texto: string, sessionToken: string): Promise<SugerenciaLugar[] | "no_configurado"> {
  const r = await llamar({ op: "autocomplete", input: texto, sessionToken });
  if (r === "no_configurado") return r;
  type Pred = { placePrediction?: { placeId: string; text?: { text: string }; structuredFormat?: { mainText?: { text: string }; secondaryText?: { text: string } } } };
  return ((r as { suggestions?: Pred[] })?.suggestions ?? [])
    .map((s) => s.placePrediction)
    .filter((p): p is NonNullable<Pred["placePrediction"]> => !!p)
    .map((p) => ({
      placeId: p.placeId,
      principal: p.structuredFormat?.mainText?.text ?? p.text?.text ?? "",
      secundario: p.structuredFormat?.secondaryText?.text ?? "",
      ciudad: ciudadDe(p.structuredFormat?.secondaryText?.text),
    }));
}

export async function detalleLugar(placeId: string, sessionToken: string): Promise<LugarGoogle | null | "no_configurado"> {
  const r = await llamar({ op: "details", placeId, sessionToken });
  if (r === "no_configurado") return r;
  const d = r as { id?: string; displayName?: { text: string }; formattedAddress?: string; location?: { latitude: number; longitude: number } };
  if (!d?.location) return null;
  const partes = (d.formattedAddress ?? "").split(",").map((x) => x.trim());
  return {
    nombre: d.displayName?.text ?? "",
    direccion: partes[0] ?? "",
    ciudad: partes.length > 2 ? partes[partes.length - 3] ?? null : null,
    lat: d.location.latitude,
    lng: d.location.longitude,
    place_id: d.id ?? placeId,
    direccion_normalizada: d.formattedAddress ?? "",
  };
}

/** F2.4.4 · ruta en carro entre dos puntos, con tráfico previsto si la salida es futura. */
export async function rutaGoogle(
  desde: { lat: number; lng: number },
  hasta: { lat: number; lng: number },
  salida: string | null,
  via?: { lat: number; lng: number } | null
): Promise<{ km: number; minutos: number; polilinea: string | null; peajes: unknown } | "no_configurado" | null> {
  const r = await llamar({ op: "route", origin: desde, destination: hasta, departureTime: salida, via: via ?? undefined });
  if (r === "no_configurado") return r;
  type Ruta = { distanceMeters?: number; duration?: string; polyline?: { encodedPolyline?: string }; travelAdvisory?: { tollInfo?: unknown } };
  const ruta = (r as { routes?: Ruta[] })?.routes?.[0];
  if (!ruta?.distanceMeters || !ruta.duration) return null;
  return {
    km: ruta.distanceMeters / 1000,
    minutos: Math.round(parseInt(ruta.duration, 10) / 60),
    polilinea: ruta.polyline?.encodedPolyline ?? null,
    peajes: ruta.travelAdvisory?.tollInfo ?? null,
  };
}

/* ───────────── Trazados por calles para los mapas (sin llave en el navegador) ───────────── */

/**
 * Caché en memoria de trazados: clave "lat,lng>lat,lng" (5 decimales, la misma de rutas_cache)
 * → polilínea codificada, o null si ya se preguntó y Google no dio trazado.
 */
const trazados = new Map<string, string | null>();
const clave5 = (p: { lat: number; lng: number }) => `${p.lat.toFixed(5)},${p.lng.toFixed(5)}`;
const claveTr = (a: { lat: number; lng: number }, b: { lat: number; lng: number }) => `${clave5(a)}>${clave5(b)}`;

/** Lo que ya se sabe en esta sesión (para pintar sin esperar). */
export const trazadosConocidos = (): ReadonlyMap<string, string | null> => trazados;

/** El optimizador y el costeo ya piden rutas a Google: guardan aquí el trazado para el mapa. */
export function recordarTrazado(a: { lat: number; lng: number }, b: { lat: number; lng: number }, polilinea: string | null | undefined) {
  if (polilinea) trazados.set(claveTr(a, b), polilinea);
}

/** Tope de rutas nuevas que un mapa pide a Google de una vez (el proxy deja 60 por minuto). */
const MAX_RUTAS_POR_MAPA = 20;

type TablaTrazados = {
  from: (t: string) => {
    select: (c: string) => {
      in: (c: string, v: string[]) => PromiseLike<{ data: Array<{ origen: string; destino: string; polilinea: string | null }> | null; error: unknown }>;
    };
    upsert: (v: Record<string, unknown>[]) => PromiseLike<{ error: unknown }>;
  };
};

/**
 * Trazados para los trayectos de un mapa: memoria → rutas_cache.polilinea → Google (proxy).
 * Nunca falla: lo que no se consiga queda sin trazado y el mapa dibuja una línea recta punteada.
 * Si la columna rutas_cache.polilinea aún no existe (migración sin aplicar), se salta la caché.
 */
export async function trazadosEntre(
  pares: Array<{ desde: { lat: number; lng: number }; hasta: { lat: number; lng: number } }>
): Promise<ReadonlyMap<string, string | null>> {
  const faltan = pares.filter((p) => !trazados.has(claveTr(p.desde, p.hasta)));
  if (faltan.length === 0) return new Map(trazados);
  const db = supabase as unknown as TablaTrazados;

  try {
    const origenes = [...new Set(faltan.map((p) => clave5(p.desde)))];
    const { data, error } = await db.from("rutas_cache").select("origen, destino, polilinea").in("origen", origenes);
    if (!error) for (const r of data ?? []) if (r.polilinea) trazados.set(`${r.origen}>${r.destino}`, r.polilinea);
  } catch {
    /* sin caché compartida: se sigue con Google */
  }

  const nuevos: Record<string, unknown>[] = [];
  let consultas = 0;
  for (const p of faltan) {
    const k = claveTr(p.desde, p.hasta);
    if (trazados.has(k)) continue;
    if (consultas >= MAX_RUTAS_POR_MAPA) break; // el resto queda recto hasta la próxima vez
    consultas++;
    try {
      const r = await rutaGoogle(p.desde, p.hasta, null);
      if (r === "no_configurado") break;
      trazados.set(k, r?.polilinea ?? null);
      if (r?.polilinea) {
        nuevos.push({
          origen: clave5(p.desde), destino: clave5(p.hasta), km: r.km, minutos: r.minutos,
          polilinea: r.polilinea, fuente: "google", updated_at: new Date().toISOString(),
        });
      }
    } catch {
      break; // proxy caído o tope: el resto queda recto y se reintenta en otra visita
    }
  }
  // Guardar en la caché compartida es un favor, no un requisito (el conductor no tiene permiso de escribir).
  if (nuevos.length) {
    try {
      await db.from("rutas_cache").upsert(nuevos);
    } catch {
      /* sin columna polilinea o sin permiso: queda en memoria */
    }
  }
  return new Map(trazados);
}

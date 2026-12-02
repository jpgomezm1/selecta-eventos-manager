import { supabase } from "./client";
import { rpc } from "./rpc";
import { rutaGoogle } from "./apiMapas";
import { matrizEstimada, planear, trabajosDesdeTramos, type DiaPlan, type Matriz, type Punto, type VehiculoPlan } from "@/lib/optimizador";

/** F3.1.1 · plan de la semana con el optimizador propio. */
const clave = (p: Punto) => `${p.lat.toFixed(5)},${p.lng.toFixed(5)}`;
/** Tope de consultas nuevas a Google por planeación (el proxy deja 60 por minuto). */
const MAX_CONSULTAS = 45;

type Cache = { from: (t: string) => {
  select: (c: string) => { in: (c: string, v: string[]) => Promise<{ data: Array<{ origen: string; destino: string; km: number; minutos: number }> | null; error: Error | null }> };
  upsert: (v: Record<string, unknown>[]) => Promise<{ error: Error | null }>;
} };

/** Tiempos entre todos los puntos: caché → Google → estimación por distancia. */
export async function construirMatriz(puntos: Punto[]): Promise<{ matriz: Matriz; google: number; cache: number; estimados: number }> {
  const unicos = [...new Map(puntos.map((p) => [clave(p), p])).values()];
  const claves = unicos.map(clave);
  const tabla = new Map<string, { km: number; min: number }>();
  const db = supabase as unknown as Cache;
  const { data } = await db.from("rutas_cache").select("origen, destino, km, minutos").in("origen", claves);
  for (const r of data ?? []) tabla.set(`${r.origen}>${r.destino}`, { km: Number(r.km), min: Number(r.minutos) });
  const desdeCache = tabla.size;

  let consultas = 0;
  let googleDisponible = true;
  const nuevos: Record<string, unknown>[] = [];
  for (const a of unicos) {
    for (const b of unicos) {
      const k = `${clave(a)}>${clave(b)}`;
      if (clave(a) === clave(b) || tabla.has(k) || !googleDisponible || consultas >= MAX_CONSULTAS) continue;
      consultas++;
      try {
        const r = await rutaGoogle(a, b, null);
        if (r === "no_configurado") {
          googleDisponible = false;
          continue;
        }
        if (r) {
          tabla.set(k, { km: r.km, min: r.minutos });
          nuevos.push({ origen: clave(a), destino: clave(b), km: r.km, minutos: r.minutos, fuente: "google", updated_at: new Date().toISOString() });
        }
      } catch {
        googleDisponible = false;
      }
    }
  }
  if (nuevos.length) await db.from("rutas_cache").upsert(nuevos);

  let estimados = 0;
  const matriz: Matriz = (a, b) => {
    if (clave(a) === clave(b)) return { km: 0, min: 0 };
    const r = tabla.get(`${clave(a)}>${clave(b)}`);
    if (r) return r;
    estimados++;
    return matrizEstimada(a, b);
  };
  return { matriz, google: nuevos.length, cache: desdeCache, get estimados() { return estimados; } };
}

interface FlotaRuteo {
  vehiculos: Array<Omit<VehiculoPlan, "base"> & { base_lat: number | null; base_lng: number | null; placa: string | null; tipo: string }>;
  jornada_inicio: number;
  jornada_max_horas: number;
  max_minutos_alimentos: number;
  factor_costo_apoyo: number;
  min_embalaje: number;
  auxiliares: number;
  espera_horas: number;
}

export interface PlanSemana {
  dias: DiaPlan[];
  sinDatos: Array<{ tramoId: string; evento: string; motivo: string }>;
  tramos: number;
  vehiculosSinBase: string[];
  tiempos: { google: number; cache: number; estimados: number };
}

export async function planearSemana(desde: string, hasta: string): Promise<PlanSemana> {
  const [tramos, flota] = await Promise.all([
    rpc<Parameters<typeof trabajosDesdeTramos>[0]>("fn_tramos_semana", { p_desde: desde, p_hasta: hasta }),
    rpc<FlotaRuteo>("fn_flota_ruteo"),
  ]);
  const { trabajos, sinDatos } = trabajosDesdeTramos(tramos ?? [], { minEmbalaje: Number(flota.min_embalaje), auxiliares: Number(flota.auxiliares) });
  const vehiculos: VehiculoPlan[] = flota.vehiculos
    .filter((v) => v.base_lat != null && v.base_lng != null)
    .map((v) => ({
      id: v.id, nombre: v.placa ? `${v.nombre} (${v.placa})` : v.nombre, base: { lat: v.base_lat!, lng: v.base_lng! },
      capacidad_m3: Number(v.capacidad_m3), capacidad_kg: Number(v.capacidad_kg), costo_km: Number(v.costo_km), costo_hora: Number(v.costo_hora),
      dia_pico_placa: v.dia_pico_placa, apto_alimentos: v.apto_alimentos,
    }));
  const puntos = [...vehiculos.map((v) => v.base), ...trabajos.flatMap((t) => [t.origen, t.destino])];
  const m = await construirMatriz(puntos);
  const dias = planear(trabajos, vehiculos, m.matriz, {
    jornadaInicioHora: Number(flota.jornada_inicio),
    jornadaMaxHoras: Number(flota.jornada_max_horas),
    maxMinAlimentos: Number(flota.max_minutos_alimentos),
    factorApoyo: Number(flota.factor_costo_apoyo),
    esperaMin: Number(flota.espera_horas) * 60,
  });
  return {
    dias,
    sinDatos,
    tramos: (tramos ?? []).length,
    vehiculosSinBase: flota.vehiculos.filter((v) => v.base_lat == null).map((v) => v.nombre),
    tiempos: { google: m.google, cache: m.cache, estimados: m.estimados },
  };
}

/** F3.1.3 · todos los tramos de la semana (cualquier estado) para el tablero. */
export interface TramoTablero {
  tramo_id: string;
  evento_id: string;
  evento: string;
  fecha_evento: string;
  tipo: string;
  estado: "pendiente" | "programado" | "realizado" | "cancelado";
  origen: string;
  destino: string;
  ventana_inicio: string | null;
  ventana_fin: string | null;
  volumen_m3: number;
  viajes: number;
  tarifa: number | null;
  con_ubicacion: boolean;
  vehiculo: string | null;
}

export async function tableroTramos(desde: string, hasta: string): Promise<TramoTablero[]> {
  return (await rpc<TramoTablero[]>("fn_tablero_tramos", { p_desde: desde, p_hasta: hasta })) ?? [];
}

import { supabase } from "./client";
import { rpc } from "./rpc";
import { recordarTrazado, rutaGoogle } from "./apiMapas";
import { matrizEstimada, planear, trabajosDesdeTramos, type ConfigPlan, type DiaPlan, type Matriz, type Punto, type Trabajo, type VehiculoPlan } from "@/lib/optimizador";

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
          recordarTrazado(a, b, r.polilinea);
          nuevos.push({
            origen: clave(a), destino: clave(b), km: r.km, minutos: r.minutos, polilinea: r.polilinea,
            fuente: "google", updated_at: new Date().toISOString(),
          });
        }
      } catch {
        googleDisponible = false;
      }
    }
  }
  if (nuevos.length) {
    // El trazado va a rutas_cache.polilinea (para el mapa). Si la columna aún no existe, se guardan solo los tiempos.
    const { error } = await db.from("rutas_cache").upsert(nuevos);
    if (error) await db.from("rutas_cache").upsert(nuevos.map(({ polilinea: _p, ...resto }) => resto));
  }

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

export interface EntradasPlan {
  trabajos: Trabajo[];
  vehiculos: VehiculoPlan[];
  matriz: Matriz;
  cfg: ConfigPlan;
}

export interface PlanSemana {
  dias: DiaPlan[];
  /** Para recalcular en el navegador con los ajustes de logística (F3.1.4). */
  entradas: EntradasPlan;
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
  const cfg: ConfigPlan = {
    jornadaInicioHora: Number(flota.jornada_inicio),
    jornadaMaxHoras: Number(flota.jornada_max_horas),
    maxMinAlimentos: Number(flota.max_minutos_alimentos),
    factorApoyo: Number(flota.factor_costo_apoyo),
    esperaMin: Number(flota.espera_horas) * 60,
  };
  const dias = planear(trabajos, vehiculos, m.matriz, cfg);
  return {
    dias,
    entradas: { trabajos, vehiculos, matriz: m.matriz, cfg },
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

/** F3.1.4 · recalcula con los trabajos que logística movió de camión. */
export const replanear = (e: EntradasPlan, forzados: Record<string, string>) => planear(e.trabajos, e.vehiculos, e.matriz, e.cfg, forzados);

/** id del tramo a partir del id del trabajo ("<tramo>#<viaje>"). */
export const tramoDeTrabajo = (trabajoId: string | null) => (trabajoId ? trabajoId.split("#")[0] : null);

/** F3.1.4 · aprueba el plan de un día: rutas y paradas con horas estimadas; tramos a "programado". */
export async function aprobarPlanDia(dia: DiaPlan): Promise<number> {
  const iso = (ms: number) => new Date(ms).toISOString();
  return rpc<number>("fn_aprobar_plan_dia", {
    p_fecha: dia.fecha,
    p_rutas: dia.rutas.map((r) => ({
      vehiculo_id: r.vehiculo.apoyo ? null : r.vehiculo.id,
      vehiculo_nombre: r.vehiculo.nombre,
      es_apoyo: !!r.vehiculo.apoyo,
      km: r.km,
      horas: r.horasActivas,
      costo: r.costo,
      salida: iso(r.salidaBase),
      regreso: iso(r.regresoBase),
      avisos: r.avisos,
      paradas: r.paradas.map((p) => ({
        tipo: p.tipo, tramo_id: tramoDeTrabajo(p.trabajoId), evento: p.evento, lugar: p.lugar,
        lat: p.punto.lat, lng: p.punto.lng, llegada: iso(p.llegada), salida: iso(p.salida),
      })),
    })),
  });
}

export interface RutaAprobada {
  id: string;
  fecha: string;
  vehiculo_id: string | null;
  vehiculo_nombre: string;
  es_apoyo: boolean;
  km: number;
  costo: number;
  estado: string;
  aprobada_at: string;
  aprobada_por: string | null;
  /** F3.1.5 · cambió algún tramo del día después de aprobar. */
  requiere_revision: boolean;
  motivo_revision: string | null;
  /** F3.1.7 · contratación del vehículo de apoyo. */
  apoyo_costo: number | null;
  costo_estimado: number | null;
  apoyo_proveedor_id: string | null;
  apoyo_proveedor: string | null;
  apoyo_cxp_estado: "pendiente" | "pagada" | "anulada" | null;
  paradas: Array<{ orden: number; tipo: string; tramo_id: string | null; evento: string | null; lugar: string; llegada: string; salida: string; estado: string }>;
}

export async function rutasAprobadas(desde: string, hasta: string): Promise<RutaAprobada[]> {
  return (await rpc<RutaAprobada[]>("fn_rutas_aprobadas", { p_desde: desde, p_hasta: hasta })) ?? [];
}

/** Firma comparable de un plan del día (camión → secuencia de paradas) para saber si cambió frente al aprobado. */
export function firmaPlanDia(rutas: Array<{ vehiculo: string; paradas: Array<{ tipo: string; tramo: string | null }> }>): string {
  return rutas
    .map((r) => `${r.vehiculo}:${r.paradas.filter((p) => p.tipo !== "regreso").map((p) => `${p.tipo}/${p.tramo ?? ""}`).join(",")}`)
    .sort()
    .join("|");
}

/** F3.1.7 · registra el vehículo de apoyo contratado: cuenta por pagar y costo real de la ruta. */
export async function registrarApoyo(rutaId: string, proveedorId: string, costo: number, factura?: string): Promise<string> {
  return rpc<string>("fn_registrar_apoyo", { p_ruta_id: rutaId, p_proveedor_id: proveedorId, p_costo: costo, p_numero_factura: factura?.trim() || null });
}

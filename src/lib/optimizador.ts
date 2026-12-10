/**
 * F3.1.1 / F3.1.2 · optimizador de rutas propio (decisión de JP: en vez de Google Route Optimization).
 *
 * Cada viaje de un tramo es un trabajo: ir (vacío) al origen, cargar, llevar al destino y descargar.
 * Por día de jornada se asignan los trabajos en orden de urgencia (fin de ventana) al camión que los
 * hace más barato sin romper las reglas:
 *   · llegar al destino dentro de la ventana (si llega antes, sale más tarde para no esperar); en la
 *     recogida la ventana es la de llegar al evento a cargar (recorrido #73);
 *   · no pasar de la jornada máxima si otro camión puede hacerlo (recorrido #74);
 *   · capacidad del camión (m³ útiles y kg) por viaje;
 *   · pico y placa (el camión no sale ese día hábil);
 *   · la comida solo en camiones aptos y máximo N minutos dentro del camión.
 *   · si el camión tendría que esperar en el sitio más de `esperaMaxSitioHoras` (por defecto 3 h),
 *     vuelve a la base y regresa (decisión de JP en el tour del 2026-12-09: no dejarlo parado);
 * La jornada larga no bloquea: avisa. Lo que no cabe se intenta con un vehículo de apoyo (más caro)
 * y, si tampoco, queda sin asignar con el motivo.
 */
export interface Punto {
  lat: number;
  lng: number;
}

export interface Trabajo {
  id: string;
  tramoId: string;
  evento: string;
  tipo: "entrega_bodega" | "entrega_cocina" | "recogida" | "urgente";
  origen: Punto;
  destino: Punto;
  origenNombre: string;
  destinoNombre: string;
  /** Ventana de llegada al destino (ms). */
  ventanaIni: number;
  ventanaFin: number;
  m3: number;
  kg: number;
  minCargue: number;
  minDescargue: number;
  comida: boolean;
}

export interface VehiculoPlan {
  id: string;
  nombre: string;
  base: Punto;
  capacidad_m3: number;
  capacidad_kg: number;
  costo_km: number;
  costo_hora: number;
  /** 1 = lunes … 5 = viernes; null = sin pico y placa. */
  dia_pico_placa: number | null;
  apto_alimentos: boolean;
  apoyo?: boolean;
}

export interface ConfigPlan {
  jornadaInicioHora: number;
  jornadaMaxHoras: number;
  maxMinAlimentos: number;
  factorApoyo: number;
  esperaMin: number;
  /** Espera máxima en el sitio antes de volver a la base y regresar (horas). Por defecto 3. */
  esperaMaxSitioHoras?: number;
}

export type Matriz = (a: Punto, b: Punto) => { km: number; min: number };

export interface Parada {
  tipo: "cargue" | Trabajo["tipo"] | "regreso";
  trabajoId: string | null;
  evento: string | null;
  lugar: string;
  punto: Punto;
  llegada: number;
  salida: number;
}

export interface RutaDia {
  vehiculo: VehiculoPlan;
  paradas: Parada[];
  km: number;
  horasActivas: number;
  costo: number;
  salidaBase: number;
  regresoBase: number;
  jornadaHoras: number;
  avisos: string[];
}

export interface DiaPlan {
  fecha: string;
  rutas: RutaDia[];
  sinAsignar: Array<{ trabajo: Trabajo; motivo: string }>;
}

const HORA = 3_600_000;
const MIN = 60_000;
const OFFSET_COLOMBIA = -5 * HORA;

/** Día de jornada en Colombia: la madrugada (antes de las 5 a. m.) cuenta como la noche anterior. */
export function diaJornada(ts: number): string {
  const d = new Date(ts + OFFSET_COLOMBIA - 5 * HORA);
  return d.toISOString().slice(0, 10);
}

/** 1 = lunes … 7 = domingo. */
const diaSemana = (fecha: string) => {
  const d = new Date(`${fecha}T12:00:00Z`).getUTCDay();
  return d === 0 ? 7 : d;
};

/** Inicio de la jornada (hora de Colombia) de una fecha. */
const inicioJornada = (fecha: string, hora: number) => Date.parse(`${fecha}T00:00:00Z`) - OFFSET_COLOMBIA + hora * HORA;

/** Distancia por carretera estimada (para cuando Google no está): línea recta × 1,4 a 30 km/h. */
export const matrizEstimada: Matriz = (a, b) => {
  const rad = (g: number) => (g * Math.PI) / 180;
  const h = Math.sin(rad(b.lat - a.lat) / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(rad(b.lng - a.lng) / 2) ** 2;
  const km = 2 * 6371 * Math.asin(Math.sqrt(h)) * 1.4;
  return { km, min: (km / 30) * 60 };
};

interface Estado {
  v: VehiculoPlan;
  pos: Punto;
  t: number;
  km: number;
  minActivos: number;
  costo: number;
  paradas: Parada[];
  salidaBase: number | null;
}

type Prueba = { ok: true; costo: number; plan: Omit<Parada, "evento">[]; km: number; min: number; fin: number; inicio: number } | { ok: false; motivo: string };

const mismoPunto = (a: Punto, b: Punto) => Math.abs(a.lat - b.lat) < 1e-6 && Math.abs(a.lng - b.lng) < 1e-6;

/** Prueba el trabajo; si el camión quedaría parado en el sitio más de lo permitido, vuelve a la base y regresa. */
function probar(e: Estado, j: Trabajo, m: Matriz, cfg: ConfigPlan, respetarJornada = false): Prueba {
  const r = probarDesde(e, j, m, cfg, respetarJornada);
  const maxEspera = (cfg.esperaMaxSitioHoras ?? 3) * HORA;
  if (!r.ok || e.v.apoyo || e.paradas.length === 0 || mismoPunto(e.pos, e.v.base) || r.inicio - e.t <= maxEspera) return r;
  const vuelta = m(e.pos, e.v.base);
  const enBase = e.t + vuelta.min * MIN;
  const r2 = probarDesde({ ...e, pos: e.v.base, t: enBase }, j, m, cfg, respetarJornada);
  if (!r2.ok) return r;
  return {
    ...r2,
    km: r2.km + vuelta.km,
    min: r2.min + vuelta.min,
    costo: r2.costo + vuelta.km * e.v.costo_km + (vuelta.min / 60) * e.v.costo_hora,
    plan: [{ tipo: "regreso", trabajoId: null, lugar: "Base", punto: e.v.base, llegada: enBase, salida: r2.inicio }, ...r2.plan],
  };
}

function probarDesde(e: Estado, j: Trabajo, m: Matriz, cfg: ConfigPlan, respetarJornada = false): Prueba {
  if (j.m3 > e.v.capacidad_m3 + 1e-9 || j.kg > e.v.capacidad_kg + 1e-9) return { ok: false, motivo: "No cabe en el camión (volumen o peso)" };
  if (j.comida && !e.v.apto_alimentos) return { ok: false, motivo: "El camión no lleva alimentos" };
  const ida = m(e.pos, j.origen);
  const tramo = m(j.origen, j.destino);
  if (j.comida && tramo.min > cfg.maxMinAlimentos) return { ok: false, motivo: `La comida estaría más de ${cfg.maxMinAlimentos} min en el camión` };
  let inicio = e.t;
  let llegada: number;
  if (j.tipo === "recogida") {
    // #73 · la ventana de la recogida es la de cargar en el evento (cuando termina), no la de llegar a bodega
    let enEvento = inicio + ida.min * MIN;
    if (enEvento < j.ventanaIni) {
      inicio += j.ventanaIni - enEvento;
      enEvento = j.ventanaIni;
    }
    if (enEvento > j.ventanaFin) return { ok: false, motivo: "No alcanza a llegar al evento dentro de la ventana de recogida" };
    llegada = enEvento + (j.minCargue + tramo.min) * MIN;
  } else {
    llegada = inicio + (ida.min + j.minCargue + tramo.min) * MIN;
    if (llegada < j.ventanaIni) {
      inicio += j.ventanaIni - llegada; // sale más tarde para llegar justo cuando abre la ventana
      llegada = j.ventanaIni;
    }
    if (llegada > j.ventanaFin) return { ok: false, motivo: "No alcanza a llegar dentro de la ventana" };
  }
  const enOrigen = inicio + ida.min * MIN;
  const salidaOrigen = enOrigen + j.minCargue * MIN;
  const fin = llegada + (j.minDescargue + cfg.esperaMin) * MIN;
  if (respetarJornada && !e.v.apoyo) {
    const regreso = fin + m(j.destino, e.v.base).min * MIN;
    const horas = (regreso - (e.salidaBase ?? inicio)) / HORA;
    if (horas > cfg.jornadaMaxHoras) return { ok: false, motivo: `Pasaría de ${cfg.jornadaMaxHoras} h de jornada` };
  }
  const minActivos = ida.min + j.minCargue + tramo.min + j.minDescargue + cfg.esperaMin;
  const km = ida.km + tramo.km;
  const factor = e.v.apoyo ? cfg.factorApoyo : 1;
  return {
    ok: true,
    costo: (km * e.v.costo_km + (minActivos / 60) * e.v.costo_hora) * factor,
    km,
    min: minActivos,
    fin,
    inicio,
    plan: [
      { tipo: "cargue", trabajoId: j.id, lugar: j.origenNombre, punto: j.origen, llegada: enOrigen, salida: salidaOrigen },
      { tipo: j.tipo, trabajoId: j.id, lugar: j.destinoNombre, punto: j.destino, llegada, salida: fin },
    ],
  };
}

/**
 * @param forzados F3.1.4 · trabajos que logística asignó a mano a un camión (id del trabajo → id del
 *   vehículo). Solo se prueban en ese camión; si no le cabe, quedan sin asignar con el motivo.
 * @param orden Recorrido #77 · orden a mano: clave de orden por trabajo (en ms, comparable con el fin de
 *   la ventana). Sin clave, el trabajo va por el fin de su ventana.
 */
export function planear(trabajos: Trabajo[], vehiculos: VehiculoPlan[], m: Matriz, cfg: ConfigPlan, forzados: Record<string, string> = {}, orden: Record<string, number> = {}): DiaPlan[] {
  const porDia = new Map<string, Trabajo[]>();
  for (const j of trabajos) {
    const d = diaJornada(j.ventanaIni);
    porDia.set(d, [...(porDia.get(d) ?? []), j]);
  }

  return [...porDia.keys()].sort().map((fecha) => {
    const dow = diaSemana(fecha);
    const inicio = inicioJornada(fecha, cfg.jornadaInicioHora);
    const propios = vehiculos.filter((v) => !v.apoyo && !(v.dia_pico_placa != null && v.dia_pico_placa === dow));
    const estados: Estado[] = propios.map((v) => ({ v, pos: v.base, t: inicio, km: 0, minActivos: 0, costo: 0, paradas: [], salidaBase: null }));
    const sinAsignar: DiaPlan["sinAsignar"] = [];
    const clave = (j: Trabajo) => orden[j.id] ?? j.ventanaFin;
    const pendientes = [...(porDia.get(fecha) ?? [])].sort((a, b) => clave(a) - clave(b) || a.ventanaIni - b.ventanaIni);

    for (const j of pendientes) {
      // Los trabajos que empiezan antes de la jornada (madrugada) arrancan cuando haga falta.
      for (const e of estados) if (e.paradas.length === 0) e.t = Math.min(inicio, j.ventanaIni - 3 * HORA);
      let mejor: { e: Estado; r: Extract<ReturnType<typeof probar>, { ok: true }> } | null = null;
      const motivos: string[] = [];
      const forzado = forzados[j.id];
      // Primero sin pasar de la jornada; si ningún camión puede, se acepta la jornada larga (avisa).
      for (const respetar of [true, false]) {
        for (const e of estados) {
          if (forzado && e.v.id !== forzado) continue;
          const r = probar(e, j, m, cfg, respetar && !forzado);
          if (r.ok === false) { if (!respetar || forzado) motivos.push(r.motivo); }
          else if (!mejor || r.costo < mejor.r.costo || (r.costo === mejor.r.costo && r.fin < mejor.r.fin)) mejor = { e, r };
        }
        if (mejor || forzado) break;
      }
      if (!mejor && forzado) {
        const elegido = vehiculos.find((v) => v.id === forzado);
        const motivo = !elegido ? "El camión elegido no existe"
          : !estados.some((e) => e.v.id === forzado) ? `${elegido.nombre} no sale ese día (pico y placa)`
          : `${elegido.nombre}: ${motivos[0] ?? "no le cabe"}`;
        sinAsignar.push({ trabajo: j, motivo });
        continue;
      }
      if (!mejor) {
        // Vehículo de apoyo: aparece en el origen, más caro.
        const base = propios[0] ?? vehiculos[0];
        if (base) {
          const apoyo: VehiculoPlan = { ...base, id: `apoyo-${j.id}`, nombre: "Vehículo de apoyo", base: j.origen, dia_pico_placa: null, apto_alimentos: true, apoyo: true, capacidad_m3: Math.max(base.capacidad_m3, j.m3), capacidad_kg: Math.max(base.capacidad_kg, j.kg) };
          const e: Estado = { v: apoyo, pos: j.origen, t: j.ventanaIni - 3 * HORA, km: 0, minActivos: 0, costo: 0, paradas: [], salidaBase: null };
          const r = probar(e, j, m, cfg);
          if (r.ok) {
            estados.push(e);
            mejor = { e, r };
          }
        }
      }
      if (!mejor) {
        sinAsignar.push({ trabajo: j, motivo: motivos[0] ?? "No hay camiones disponibles ese día" });
        continue;
      }
      const { e, r } = mejor;
      if (e.salidaBase == null) e.salidaBase = r.inicio;
      e.paradas.push(...r.plan.map((p) => ({ ...p, evento: p.tipo === "regreso" ? null : j.evento })));
      e.km += r.km;
      e.minActivos += r.min;
      e.costo += r.costo;
      e.t = r.fin;
      e.pos = j.destino;
    }

    const rutas: RutaDia[] = estados
      .filter((e) => e.paradas.length > 0)
      .map((e) => {
        const vuelta = e.v.apoyo ? { km: 0, min: 0 } : m(e.pos, e.v.base);
        const regreso = e.t + vuelta.min * MIN;
        const factor = e.v.apoyo ? cfg.factorApoyo : 1;
        const km = e.km + vuelta.km;
        const costo = e.costo + (vuelta.km * e.v.costo_km + (vuelta.min / 60) * e.v.costo_hora) * factor;
        const jornadaHoras = (regreso - (e.salidaBase ?? regreso)) / HORA;
        const avisos: string[] = [];
        if (e.v.apoyo) avisos.push("Requiere contratar un vehículo de apoyo");
        if (jornadaHoras > cfg.jornadaMaxHoras) avisos.push(`Jornada de ${jornadaHoras.toFixed(1)} h (máximo ${cfg.jornadaMaxHoras} h)`);
        return {
          vehiculo: e.v,
          paradas: e.v.apoyo ? e.paradas : [...e.paradas, { tipo: "regreso" as const, trabajoId: null, evento: null, lugar: "Base", punto: e.v.base, llegada: regreso, salida: regreso }],
          km: Math.round(km * 10) / 10,
          horasActivas: Math.round(((e.minActivos + vuelta.min) / 60) * 100) / 100,
          costo: Math.round(costo),
          salidaBase: e.salidaBase ?? regreso,
          regresoBase: regreso,
          jornadaHoras: Math.round(jornadaHoras * 10) / 10,
          avisos,
        };
      });
    return { fecha, rutas, sinAsignar };
  });
}

/** Convierte los tramos de la base en trabajos (un trabajo por viaje). */
export function trabajosDesdeTramos(
  tramos: Array<{
    tramo_id: string;
    evento: string;
    tipo: string;
    origen: string;
    destino: string;
    origen_lat: number | null;
    origen_lng: number | null;
    destino_lat: number | null;
    destino_lng: number | null;
    ventana_inicio: string | null;
    ventana_fin: string | null;
    volumen_m3: number;
    peso_kg: number;
    embalajes: number;
    viajes: number;
  }>,
  cfg: { minEmbalaje: number; auxiliares: number }
): { trabajos: Trabajo[]; sinDatos: Array<{ tramoId: string; evento: string; motivo: string }> } {
  const trabajos: Trabajo[] = [];
  const sinDatos: Array<{ tramoId: string; evento: string; motivo: string }> = [];
  for (const t of tramos) {
    if (t.origen_lat == null || t.origen_lng == null || t.destino_lat == null || t.destino_lng == null) {
      sinDatos.push({ tramoId: t.tramo_id, evento: t.evento, motivo: "Sin ubicación en el mapa" });
      continue;
    }
    if (!t.ventana_inicio || !t.ventana_fin) {
      sinDatos.push({ tramoId: t.tramo_id, evento: t.evento, motivo: "Sin ventana" });
      continue;
    }
    const v = Math.max(1, t.viajes);
    const minPorLado = (Number(t.embalajes) / v) * cfg.minEmbalaje / Math.max(1, cfg.auxiliares);
    for (let i = 1; i <= v; i++) {
      trabajos.push({
        id: `${t.tramo_id}#${i}`,
        tramoId: t.tramo_id,
        evento: t.evento,
        tipo: t.tipo as Trabajo["tipo"],
        origen: { lat: t.origen_lat, lng: t.origen_lng },
        destino: { lat: t.destino_lat, lng: t.destino_lng },
        origenNombre: t.origen,
        destinoNombre: t.destino,
        ventanaIni: Date.parse(t.ventana_inicio),
        ventanaFin: Date.parse(t.ventana_fin),
        m3: Number(t.volumen_m3) / v,
        kg: Number(t.peso_kg) / v,
        minCargue: minPorLado,
        minDescargue: minPorLado,
        comida: t.tipo === "entrega_cocina",
      });
    }
  }
  return { trabajos, sinDatos };
}

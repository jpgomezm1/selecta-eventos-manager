import { rpc } from "./rpc";
import { supabase } from "./client";
import { recordarTrazado, rutaGoogle } from "./apiMapas";
import { clavePar, planearPiernas, totalizar } from "@/lib/rutas";
import { decodificarPolilinea, detectarPeajes, type Peaje, type PeajeDetectado } from "@/lib/peajes";
import { firmaTransporte, type EntradasTransporte } from "@/lib/transporteCotizacion";

/** F2.4.3 · tramos de transporte del evento, generados por el sistema. */
export type TipoTramo = "entrega_bodega" | "entrega_cocina" | "recogida" | "urgente" | "montaje" | "moto" | "mensajeria";
export type EstadoTramo = "pendiente" | "programado" | "realizado" | "cancelado";

export interface Tramo {
  id: string;
  evento_id: string;
  tipo: TipoTramo;
  origen: string;
  destino: string;
  ventana_inicio: string | null;
  ventana_fin: string | null;
  ventana_estimada: boolean;
  ventana_manual: boolean;
  motivo_ajuste: string | null;
  volumen_m3: number;
  peso_kg: number;
  embalajes: number;
  viajes: number;
  km: number | null;
  horas: number | null;
  costo: number | null;
  tarifa: number | null;
  estado: EstadoTramo;
  /** F2.4.4 · ruta real (Google): km con y sin carga y minutos de conducción de todo el recorrido. */
  km_cargado: number | null;
  km_vacio: number | null;
  minutos_conduccion: number | null;
  ruta_at: string | null;
  ruta_firma: string | null;
  ruta_nota: string | null;
  /** F2.4.5 · peajes de todo el recorrido (con y sin carga) para la categoría del vehículo. */
  peajes_valor: number | null;
  peajes_detalle: { peajes: PeajeTramo[]; avisos: string[] } | null;
  /** F2.4.6 · costo y tarifa con la fórmula del Excel de tarifas. */
  margen_pct: number | null;
  /** F2.4.4 · trazados de Google de las piernas con carga (para el mapa). */
  polilineas?: string[] | null;
  /** Ubicación del lugar del evento (el destino de cada tramo). */
  destino_lat?: number | null;
  destino_lng?: number | null;
  recargo_mo: boolean | null;
  costo_detalle: {
    combustible: number;
    peajes: number;
    conductor: number;
    auxiliares: number;
    desgaste: number;
    costo: number;
    horas: number;
    km_cobrados?: number;
    cruza_zona: boolean;
    viaje_largo: boolean;
  } | null;
}

export const TIPO_TRAMO: Record<TipoTramo, string> = {
  entrega_bodega: "Entrega de bodega",
  entrega_cocina: "Entrega de comida",
  recogida: "Recogida",
  urgente: "Envío urgente",
  montaje: "Montaje",
  moto: "Entrega en moto",
  mensajeria: "Mensajería externa",
};

export async function tramosEvento(eventoId: string): Promise<Tramo[]> {
  const filas = (await rpc<Tramo[]>("fn_tramos_evento", { p_evento_id: eventoId })) ?? [];
  return filas.map((t) => ({ ...t, volumen_m3: Number(t.volumen_m3), peso_kg: Number(t.peso_kg) }));
}

export async function costearEvento(eventoId: string): Promise<number> {
  return rpc<number>("fn_costear_evento", { p_evento_id: eventoId });
}

export async function generarTramos(eventoId: string): Promise<number> {
  return rpc<number>("fn_generar_tramos", { p_evento_id: eventoId });
}

export async function ajustarVentanaTramo(tramoId: string, inicio: string, fin: string, motivo: string): Promise<void> {
  await rpc("fn_ajustar_ventana_tramo", { p_tramo_id: tramoId, p_inicio: inicio, p_fin: fin, p_motivo: motivo });
}

/** F2.4.4 + F2.4.5 · recorre los tramos del evento: rutas reales en Google y peajes sobre cada trazado. */
interface DatosRuteo {
  tramo_id: string;
  tipo: TipoTramo;
  viajes: number;
  ventana_inicio: string | null;
  base_lat: number | null;
  base_lng: number | null;
  deposito_lat: number | null;
  deposito_lng: number | null;
  lugar_lat: number | null;
  lugar_lng: number | null;
  categoria_peaje: number;
  incluir_base: boolean;
  firma: string;
  ruta_firma: string | null;
  falta: string | null;
}

export interface PeajeTramo {
  nombre: string;
  pasos: number;
  valor: number | null;
}

/** Paso obligado cuando Google manda el camión por el Túnel de Oriente (restringido para carga). */
const VIA_LAS_PALMAS = { lat: 6.17063, lng: -75.47879 };

export async function listarPeajes(): Promise<Peaje[]> {
  return ((await rpc<Peaje[]>("fn_listar_peajes")) ?? []).map((p) => ({ ...p, tarifas: p.tarifas ?? {} }));
}

/** Recorrido de un tramo en Google con sus peajes (lo usan el evento y el cotizador). */
export async function rutearRecorrido(p: {
  tipo: TipoTramo;
  viajes: number;
  base: { lat: number; lng: number } | null;
  deposito: { lat: number; lng: number };
  lugar: { lat: number; lng: number };
  incluirBase: boolean;
  categoria: number;
  salida: string | null;
  peajes: Peaje[];
}) {
  const piernas = planearPiernas({
    tipo: p.tipo,
    viajes: p.viajes,
    base: p.base ?? p.deposito,
    deposito: p.deposito,
    lugar: p.lugar,
    incluirBase: p.incluirBase && !!p.base,
  });
  const rutas = new Map<string, { km: number; minutos: number; polilinea: string | null; peajes: PeajeDetectado[] }>();
  const googlePeajes: unknown[] = [];
  let restringida = false;
  for (const pierna of piernas) {
    const k = clavePar(pierna.desde, pierna.hasta);
    if (rutas.has(k)) continue;
    let r = await rutaGoogle(pierna.desde, pierna.hasta, p.salida);
    if (r === "no_configurado") return "no_configurado" as const;
    if (!r) throw new Error("Google no encontró una ruta en carro para uno de los trayectos.");
    let detectados = r.polilinea ? detectarPeajes(decodificarPolilinea(r.polilinea), p.peajes, p.categoria) : [];
    if (detectados.some((x) => x.restringido)) {
      // El túnel no deja pasar camiones de carga: se pide la ruta por la Variante Las Palmas.
      const alterna = await rutaGoogle(pierna.desde, pierna.hasta, p.salida, VIA_LAS_PALMAS);
      if (alterna && alterna !== "no_configurado") {
        r = alterna;
        detectados = r.polilinea ? detectarPeajes(decodificarPolilinea(r.polilinea), p.peajes, p.categoria) : [];
      }
      if (detectados.some((x) => x.restringido)) restringida = true;
    }
    rutas.set(k, { ...r, peajes: detectados });
    recordarTrazado(pierna.desde, pierna.hasta, r.polilinea);
    if (r.peajes && pierna.cargado) googlePeajes.push(r.peajes);
  }
  const t = totalizar(piernas, rutas);

  // Peajes: cada pierna paga los suyos tantas veces como se repite.
  const porPeaje = new Map<string, PeajeTramo>();
  for (const pierna of piernas) {
    for (const pj of rutas.get(clavePar(pierna.desde, pierna.hasta))!.peajes) {
      const actual = porPeaje.get(pj.nombre) ?? { nombre: pj.nombre, pasos: 0, valor: pj.valor };
      actual.pasos += pierna.veces;
      porPeaje.set(pj.nombre, actual);
    }
  }
  const detalle = [...porPeaje.values()];
  const sinPrecio = detalle.filter((x) => x.valor == null).map((x) => x.nombre);
  const avisos = [
    restringida && "La única ruta que encontró Google pasa por el Túnel de Oriente, que no deja pasar camiones de carga",
    sinPrecio.length > 0 && `Peaje sin precio para la categoría ${p.categoria}: ${sinPrecio.join(", ")}`,
  ].filter((x): x is string => !!x);
  return {
    ...t,
    peajesValor: detalle.reduce((s, x) => s + (x.valor ?? 0) * x.pasos, 0),
    peajes: detalle,
    avisos,
    googlePeajes,
  };
}

/** Bodega/cocina y lugar de cada tramo, para el mapa del evento (vacío para roles sin acceso al ruteo). */
export async function puntosMapaEvento(eventoId: string): Promise<Map<string, { deposito: { lat: number; lng: number } | null; lugar: { lat: number; lng: number } | null }>> {
  let datos: DatosRuteo[] = [];
  try {
    datos = (await rpc<DatosRuteo[]>("fn_datos_ruteo", { p_evento_id: eventoId })) ?? [];
  } catch {
    datos = [];
  }
  return new Map(
    datos.map((d) => [
      d.tramo_id,
      {
        deposito: d.deposito_lat != null && d.deposito_lng != null ? { lat: d.deposito_lat, lng: d.deposito_lng } : null,
        lugar: d.lugar_lat != null && d.lugar_lng != null ? { lat: d.lugar_lat, lng: d.lugar_lng } : null,
      },
    ])
  );
}

export async function calcularRutasEvento(eventoId: string, opciones: { forzar?: boolean } = {}) {
  const datos = (await rpc<DatosRuteo[]>("fn_datos_ruteo", { p_evento_id: eventoId })) ?? [];
  const resumen = { calculados: 0, sinCambios: 0, sinUbicacion: 0, noConfigurado: false };
  const pendientes = datos.filter((d) => opciones.forzar || d.ruta_firma !== d.firma);
  resumen.sinCambios = datos.length - pendientes.length;
  if (pendientes.length === 0) return resumen;
  const peajes = await listarPeajes();

  for (const d of pendientes) {
    if (d.falta || d.deposito_lat == null || d.lugar_lat == null) {
      await rpc("fn_guardar_ruta_tramo", {
        p_tramo_id: d.tramo_id, p_km_cargado: 0, p_km_vacio: 0, p_minutos: 0,
        p_polilineas: null, p_peajes: null, p_firma: null, p_nota: d.falta ?? "Faltan ubicaciones",
      });
      resumen.sinUbicacion++;
      continue;
    }
    // Salida planeada: una hora antes de que abra la ventana.
    const salida = d.ventana_inicio ? new Date(new Date(d.ventana_inicio).getTime() - 3_600_000).toISOString() : null;
    const r = await rutearRecorrido({
      tipo: d.tipo,
      viajes: d.viajes,
      base: d.base_lat != null ? { lat: d.base_lat, lng: d.base_lng! } : null,
      deposito: { lat: d.deposito_lat, lng: d.deposito_lng! },
      lugar: { lat: d.lugar_lat, lng: d.lugar_lng! },
      incluirBase: d.incluir_base,
      categoria: d.categoria_peaje,
      salida,
      peajes,
    });
    if (r === "no_configurado") {
      resumen.noConfigurado = true;
      return resumen;
    }
    await rpc("fn_guardar_ruta_tramo", {
      p_tramo_id: d.tramo_id, p_km_cargado: r.kmCargado, p_km_vacio: r.kmVacio, p_minutos: r.minutos,
      p_polilineas: r.polilineas, p_peajes: r.googlePeajes.length ? r.googlePeajes : null, p_firma: d.firma,
      p_nota: null, p_peajes_valor: r.peajesValor, p_peajes_detalle: { peajes: r.peajes, avisos: r.avisos },
    });
    resumen.calculados++;
  }
  return resumen;
}

/** F2.4.7 · tramos calculados para una cotización (sin evento): plan, rutas, peajes y costo. */
export interface TramoCotizado {
  tipo: TipoTramo;
  descripcion: string;
  tarifa: number;
  costo: number;
  calculo: Record<string, unknown>;
  avisos: string[];
}

interface PlanTransporte {
  tramos: Array<{
    tipo: TipoTramo;
    origen: string;
    destino: string;
    deposito_lat: number | null;
    deposito_lng: number | null;
    ventana_inicio: string;
    ventana_fin: string;
    estimada: boolean;
    volumen_m3: number;
    peso_kg: number;
    embalajes: number;
    viajes: number;
  }>;
  volumen: { bodega: { sin_datos: Array<{ nombre: string; cantidad: number }> } };
  base_lat: number | null;
  base_lng: number | null;
  categoria_peaje: number;
  incluir_base: boolean;
}

export async function calcularTransporteCotizacion(
  e: EntradasTransporte
): Promise<{ tramos: TramoCotizado[]; sinDatos: Array<{ nombre: string; cantidad: number }> } | "no_configurado" | "sin_lugar"> {
  const lugar = e.lugar;
  if (!lugar || lugar.lat == null || lugar.lng == null) return "sin_lugar";
  const destino = { lat: lugar.lat, lng: lugar.lng };
  const plan = await rpc<PlanTransporte>("fn_plan_transporte", {
    p: {
      menaje: e.menaje, porciones: e.porciones, fecha: e.fecha, hora_inicio: e.horaInicio, hora_fin: e.horaFin,
      hora_montaje: e.horaMontaje, lugar: { nombre: lugar.nombre, lat: lugar.lat, lng: lugar.lng },
    },
  });
  const peajes = await listarPeajes();
  const firma = firmaTransporte(e);
  const tramos: TramoCotizado[] = [];
  for (const t of plan.tramos) {
    if (t.deposito_lat == null || t.deposito_lng == null) throw new Error("La bodega o la cocina no tiene ubicación en el mapa.");
    const salida = new Date(new Date(t.ventana_inicio).getTime() - 3_600_000).toISOString();
    const r = await rutearRecorrido({
      tipo: t.tipo,
      viajes: t.viajes,
      base: plan.base_lat != null && plan.base_lng != null ? { lat: plan.base_lat, lng: plan.base_lng } : null,
      deposito: { lat: t.deposito_lat, lng: t.deposito_lng },
      lugar: destino,
      incluirBase: plan.incluir_base,
      categoria: plan.categoria_peaje,
      salida,
      peajes,
    });
    if (r === "no_configurado") return "no_configurado";
    const c = await rpc<Record<string, unknown> & { tarifa_final: number; costo_final: number }>("fn_costeo_transporte", {
      p_km_ida: r.kmCargado, p_km_total: r.kmCargado + r.kmVacio, p_minutos: r.minutos, p_embalajes: t.embalajes,
      p_viajes: t.viajes, p_peajes: r.peajesValor, p_salida: salida, p_origen_lng: t.deposito_lng, p_lugar_lng: destino.lng,
    });
    tramos.push({
      tipo: t.tipo,
      descripcion: `${TIPO_TRAMO[t.tipo]} · ${t.origen} → ${t.destino}`,
      tarifa: Number(c.tarifa_final),
      costo: Number(c.costo_final),
      avisos: [...r.avisos, ...(t.estimada ? ["Fecha u horas del evento sin definir: la ventana es estimada"] : [])],
      calculo: {
        ...c,
        firma,
        km_ida: r.kmCargado,
        km_regreso: r.kmVacio,
        minutos: r.minutos,
        viajes: t.viajes,
        volumen_m3: t.volumen_m3,
        peso_kg: t.peso_kg,
        embalajes: t.embalajes,
        peajes_detalle: r.peajes,
        ventana_inicio: t.ventana_inicio,
        ventana_fin: t.ventana_fin,
      },
    });
  }
  return { tramos, sinDatos: plan.volumen?.bodega?.sin_datos ?? [] };
}

/** F2.4.8 · zonas de moto (hoja MOTO del Excel de tarifas). */
export interface ZonaMoto {
  id: string;
  nombre: string;
  tarifa: number;
  municipios: string[];
  orden: number;
  activo: boolean;
}

export async function listarZonasMoto(): Promise<ZonaMoto[]> {
  const { data, error } = await (supabase as unknown as {
    from: (t: string) => { select: (c: string) => { order: (c: string) => Promise<{ data: ZonaMoto[] | null; error: Error | null }> } };
  })
    .from("zonas_moto")
    .select("*")
    .order("orden");
  if (error) throw error;
  return (data ?? []).map((z) => ({ ...z, tarifa: Number(z.tarifa) }));
}

export async function zonaMoto(ciudad: string | null, direccion: string | null): Promise<ZonaMoto | null> {
  const filas = (await rpc<Array<{ id: string; nombre: string; tarifa: number }>>("fn_zona_moto", { p_ciudad: ciudad, p_direccion: direccion })) ?? [];
  const z = filas[0];
  return z ? { ...z, tarifa: Number(z.tarifa), municipios: [], orden: 0, activo: true } : null;
}

export async function guardarTarifaZonaMoto(id: string, tarifa: number): Promise<void> {
  const { error } = await (supabase as unknown as {
    from: (t: string) => { update: (v: Record<string, unknown>) => { eq: (c: string, v: string) => Promise<{ error: Error | null }> } };
  })
    .from("zonas_moto")
    .update({ tarifa, updated_at: new Date().toISOString() })
    .eq("id", id);
  if (error) throw error;
}

import { rpc } from "./rpc";
import { rutaGoogle } from "./apiMapas";
import { clavePar, planearPiernas, totalizar } from "@/lib/rutas";
import { decodificarPolilinea, detectarPeajes, type Peaje, type PeajeDetectado } from "@/lib/peajes";

/** F2.4.3 · tramos de transporte del evento, generados por el sistema. */
export type TipoTramo = "entrega_bodega" | "entrega_cocina" | "recogida" | "urgente" | "montaje";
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

export async function calcularRutasEvento(eventoId: string, opciones: { forzar?: boolean } = {}) {
  const datos = (await rpc<DatosRuteo[]>("fn_datos_ruteo", { p_evento_id: eventoId })) ?? [];
  const resumen = { calculados: 0, sinCambios: 0, sinUbicacion: 0, noConfigurado: false };
  const pendientes = datos.filter((d) => opciones.forzar || d.ruta_firma !== d.firma);
  resumen.sinCambios = datos.length - pendientes.length;
  if (pendientes.length === 0) return resumen;
  const peajes = await listarPeajes();

  for (const d of pendientes) {
    if (d.falta || d.base_lat == null || d.deposito_lat == null || d.lugar_lat == null) {
      await rpc("fn_guardar_ruta_tramo", {
        p_tramo_id: d.tramo_id, p_km_cargado: 0, p_km_vacio: 0, p_minutos: 0,
        p_polilineas: null, p_peajes: null, p_firma: null, p_nota: d.falta ?? "Faltan ubicaciones",
      });
      resumen.sinUbicacion++;
      continue;
    }
    const piernas = planearPiernas({
      tipo: d.tipo,
      viajes: d.viajes,
      base: { lat: d.base_lat, lng: d.base_lng! },
      deposito: { lat: d.deposito_lat, lng: d.deposito_lng! },
      lugar: { lat: d.lugar_lat, lng: d.lugar_lng! },
      incluirBase: d.incluir_base,
    });
    // Salida planeada: una hora antes de que abra la ventana.
    const salida = d.ventana_inicio ? new Date(new Date(d.ventana_inicio).getTime() - 3_600_000).toISOString() : null;
    const rutas = new Map<string, { km: number; minutos: number; polilinea: string | null; peajes: PeajeDetectado[] }>();
    const googlePeajes: unknown[] = [];
    let restringida = false;
    for (const p of piernas) {
      const k = clavePar(p.desde, p.hasta);
      if (rutas.has(k)) continue;
      let r = await rutaGoogle(p.desde, p.hasta, salida);
      if (r === "no_configurado") {
        resumen.noConfigurado = true;
        return resumen;
      }
      if (!r) throw new Error("Google no encontró una ruta en carro para uno de los trayectos.");
      let detectados = r.polilinea ? detectarPeajes(decodificarPolilinea(r.polilinea), peajes, d.categoria_peaje) : [];
      if (detectados.some((x) => x.restringido)) {
        // El túnel no deja pasar camiones de carga: se pide la ruta por la Variante Las Palmas.
        const alterna = await rutaGoogle(p.desde, p.hasta, salida, VIA_LAS_PALMAS);
        if (alterna && alterna !== "no_configurado") {
          r = alterna;
          detectados = r.polilinea ? detectarPeajes(decodificarPolilinea(r.polilinea), peajes, d.categoria_peaje) : [];
        }
        if (detectados.some((x) => x.restringido)) restringida = true;
      }
      rutas.set(k, { ...r, peajes: detectados });
      if (r.peajes && p.cargado) googlePeajes.push(r.peajes);
    }
    const t = totalizar(piernas, rutas);

    // Peajes: cada pierna paga los suyos tantas veces como se repite (con y sin carga).
    const porPeaje = new Map<string, PeajeTramo>();
    for (const p of piernas) {
      for (const pj of rutas.get(clavePar(p.desde, p.hasta))!.peajes) {
        const actual = porPeaje.get(pj.nombre) ?? { nombre: pj.nombre, pasos: 0, valor: pj.valor };
        actual.pasos += p.veces;
        porPeaje.set(pj.nombre, actual);
      }
    }
    const detalle = [...porPeaje.values()];
    const valorPeajes = detalle.reduce((s, x) => s + (x.valor ?? 0) * x.pasos, 0);
    const sinPrecio = detalle.filter((x) => x.valor == null).map((x) => x.nombre);
    const notas = [
      restringida && "La única ruta que encontró Google pasa por el Túnel de Oriente, que no deja pasar camiones de carga",
      sinPrecio.length > 0 && `Peaje sin precio para la categoría ${d.categoria_peaje}: ${sinPrecio.join(", ")}`,
    ].filter(Boolean);

    await rpc("fn_guardar_ruta_tramo", {
      p_tramo_id: d.tramo_id, p_km_cargado: t.kmCargado, p_km_vacio: t.kmVacio, p_minutos: t.minutos,
      p_polilineas: t.polilineas, p_peajes: googlePeajes.length ? googlePeajes : null, p_firma: d.firma,
      p_nota: null, p_peajes_valor: valorPeajes, p_peajes_detalle: { peajes: detalle, avisos: notas },
    });
    resumen.calculados++;
  }
  return resumen;
}

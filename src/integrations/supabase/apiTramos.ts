import { rpc } from "./rpc";
import { rutaGoogle } from "./apiMapas";
import { clavePar, planearPiernas, totalizar } from "@/lib/rutas";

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

export async function generarTramos(eventoId: string): Promise<number> {
  return rpc<number>("fn_generar_tramos", { p_evento_id: eventoId });
}

export async function ajustarVentanaTramo(tramoId: string, inicio: string, fin: string, motivo: string): Promise<void> {
  await rpc("fn_ajustar_ventana_tramo", { p_tramo_id: tramoId, p_inicio: inicio, p_fin: fin, p_motivo: motivo });
}

/** F2.4.4 · recorre los tramos del evento, consulta cada par de puntos en Google y guarda los totales. */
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
  firma: string;
  ruta_firma: string | null;
  falta: string | null;
}

export async function calcularRutasEvento(eventoId: string, opciones: { forzar?: boolean } = {}) {
  const datos = (await rpc<DatosRuteo[]>("fn_datos_ruteo", { p_evento_id: eventoId })) ?? [];
  const resumen = { calculados: 0, sinCambios: 0, sinUbicacion: 0, noConfigurado: false };

  for (const d of datos) {
    if (!opciones.forzar && d.ruta_firma === d.firma) {
      resumen.sinCambios++;
      continue;
    }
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
    });
    // Salida planeada: una hora antes de que abra la ventana.
    const salida = d.ventana_inicio ? new Date(new Date(d.ventana_inicio).getTime() - 3_600_000).toISOString() : null;
    const rutas = new Map<string, { km: number; minutos: number; polilinea: string | null }>();
    const peajes: unknown[] = [];
    for (const p of piernas) {
      const k = clavePar(p.desde, p.hasta);
      if (rutas.has(k)) continue;
      const r = await rutaGoogle(p.desde, p.hasta, salida);
      if (r === "no_configurado") {
        resumen.noConfigurado = true;
        return resumen;
      }
      if (!r) throw new Error("Google no encontró una ruta en carro para uno de los trayectos.");
      rutas.set(k, r);
      if (r.peajes && p.cargado) peajes.push(r.peajes);
    }
    const t = totalizar(piernas, rutas);
    await rpc("fn_guardar_ruta_tramo", {
      p_tramo_id: d.tramo_id, p_km_cargado: t.kmCargado, p_km_vacio: t.kmVacio, p_minutos: t.minutos,
      p_polilineas: t.polilineas, p_peajes: peajes.length ? peajes : null, p_firma: d.firma, p_nota: null,
    });
    resumen.calculados++;
  }
  return resumen;
}

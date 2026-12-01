/**
 * F2.4.7 · transporte calculado en el cotizador. Los tramos calculados viven en el estado del
 * asistente como ítems de transporte con id "calc:<tipo>"; al guardar, el id va nulo y se guardan
 * descripción, tipo, cálculo, tarifa del sistema y motivo del ajuste.
 */
import type { CotizacionTransporteLocal } from "@/types/cotizador";

export const PREFIJO_CALC = "calc:";
export const esCalculado = (t: Pick<CotizacionTransporteLocal, "transporte_id">) => t.transporte_id.startsWith(PREFIJO_CALC);

export interface EntradasTransporte {
  menaje: Array<{ menaje_id: string; cantidad: number }>;
  porciones: number;
  fecha: string | null;
  horaInicio: string | null;
  horaFin: string | null;
  horaMontaje: string | null;
  lugar: { nombre: string; lat: number | null; lng: number | null; ciudad?: string | null; direccion?: string | null } | null;
}

/** Resumen estable de lo que determina el transporte: si cambia, el cálculo quedó viejo. */
export function firmaTransporte(e: EntradasTransporte): string {
  const menaje = [...e.menaje]
    .filter((m) => m.cantidad > 0)
    .sort((a, b) => a.menaje_id.localeCompare(b.menaje_id))
    .map((m) => `${m.menaje_id}:${m.cantidad}`)
    .join(",");
  const lugar = e.lugar && e.lugar.lat != null && e.lugar.lng != null ? `${e.lugar.lat.toFixed(5)},${e.lugar.lng.toFixed(5)}` : "-";
  return [menaje, Math.round(e.porciones), e.fecha ?? "-", e.horaInicio ?? "-", e.horaFin ?? "-", e.horaMontaje ?? "-", lugar].join("|");
}

/** La firma con la que se calcularon los tramos que hay en la opción (null si no hay calculados). */
export function firmaGuardada(items: CotizacionTransporteLocal[]): string | null {
  const c = items.find(esCalculado);
  const f = c?.calculo?.firma;
  return typeof f === "string" ? f : c ? "" : null;
}

/** Ítem tal como lo espera la base (create_cotizacion_with_versions / fn_update_version_cotizacion_atomic). */
export function transporteParaGuardar(t: CotizacionTransporteLocal) {
  const calc = esCalculado(t);
  return {
    transporte_id: calc ? null : t.transporte_id,
    cantidad: t.cantidad,
    tarifa_unitaria: t.tarifa_unitaria,
    descripcion: calc ? t.lugar : null,
    tipo_tramo: calc ? (t.tipo_tramo ?? t.transporte_id.slice(PREFIJO_CALC.length)) : null,
    calculo: calc ? (t.calculo ?? null) : null,
    tarifa_calculada: calc ? (t.tarifa_calculada ?? null) : null,
    motivo_ajuste: calc && t.tarifa_calculada != null && t.tarifa_unitaria !== t.tarifa_calculada ? (t.motivo_ajuste ?? null) : null,
  };
}

/** Fila guardada → ítem del asistente. */
export function transporteDesdeFila(x: {
  transporte_id: string | null;
  tarifa_unitaria: number;
  cantidad: number;
  descripcion?: string | null;
  tipo_tramo?: string | null;
  calculo?: Record<string, unknown> | null;
  tarifa_calculada?: number | null;
  motivo_ajuste?: string | null;
  transporte_tarifas?: { lugar: string } | null;
}): CotizacionTransporteLocal {
  if (!x.transporte_id) {
    return {
      transporte_id: `${PREFIJO_CALC}${x.tipo_tramo ?? "tramo"}`,
      lugar: x.descripcion ?? "Transporte calculado",
      tarifa_unitaria: Number(x.tarifa_unitaria) || 0,
      cantidad: x.cantidad,
      tipo_tramo: x.tipo_tramo ?? null,
      calculo: x.calculo ?? null,
      tarifa_calculada: x.tarifa_calculada != null ? Number(x.tarifa_calculada) : null,
      motivo_ajuste: x.motivo_ajuste ?? null,
    };
  }
  return {
    transporte_id: x.transporte_id,
    lugar: x.transporte_tarifas?.lugar || "Lugar sin especificar",
    tarifa_unitaria: Number(x.tarifa_unitaria) || 0,
    cantidad: x.cantidad,
  };
}

/** Arma las entradas del cálculo desde el estado del asistente. */
export function entradasDesdeCotizacion(p: {
  items: { platos: Array<{ plato_id: string; cantidad: number }>; menaje?: Array<{ menaje_id: string; cantidad: number }> };
  platosReventa: Set<string>;
  fecha?: string | null;
  horaInicio?: string | null;
  horaFin?: string | null;
  horaMontaje?: string | null;
  lugares: Array<{ nombre: string; es_seleccionado: boolean; lat?: number | null; lng?: number | null; ciudad?: string | null; direccion?: string | null; direccion_normalizada?: string | null }>;
}): EntradasTransporte {
  const sel = p.lugares.find((l) => l.es_seleccionado) ?? p.lugares[0];
  const hora = (h?: string | null) => (h ? h.slice(0, 5) : null);
  return {
    menaje: (p.items.menaje ?? []).map((m) => ({ menaje_id: m.menaje_id, cantidad: m.cantidad })),
    porciones: p.items.platos.filter((x) => !p.platosReventa.has(x.plato_id)).reduce((s, x) => s + x.cantidad, 0),
    fecha: p.fecha || null,
    horaInicio: hora(p.horaInicio),
    horaFin: hora(p.horaFin),
    horaMontaje: hora(p.horaMontaje),
    lugar: sel
      ? { nombre: sel.nombre, lat: sel.lat ?? null, lng: sel.lng ?? null, ciudad: sel.ciudad ?? null, direccion: sel.direccion_normalizada ?? sel.direccion ?? null }
      : null,
  };
}

/** true si hay tarifas calculadas cambiadas sin motivo (bloquea guardar). */
export const faltaMotivoTransporte = (items: CotizacionTransporteLocal[]) =>
  items.some((t) => esCalculado(t) && t.tarifa_calculada != null && t.tarifa_unitaria !== t.tarifa_calculada && !t.motivo_ajuste?.trim());

/**
 * Seguimiento de compras: qué se pidió, qué llegó y qué falta (lo lee fn_seguimiento_compras).
 */

export interface LineaSeguimiento {
  item_id: string;
  pedido_id: string;
  numero: string;
  estado: string;
  proveedor: string;
  telefono: string | null;
  fecha_requerida: string | null;
  enviado_at: string | null;
  ultima_recepcion: string | null;
  ingrediente_id: string;
  insumo: string;
  unidad: string | null;
  cantidad_pedida: number;
  cantidad_recibida: number;
  pendiente: number;
  costo_estimado: number;
  costo_real: number | null;
  destinos: { nombre: string; fecha: string | null }[];
}

export type EstadoSeguimiento = "atrasado" | "por_llegar" | "parcial" | "llego" | "cerrado_incompleto";

/** hoy en YYYY-MM-DD (hora local). */
export function hoyISO(d = new Date()): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

export function estadoSeguimiento(l: Pick<LineaSeguimiento, "estado" | "pendiente" | "cantidad_recibida" | "cantidad_pedida" | "fecha_requerida">, hoy: string): EstadoSeguimiento {
  if (l.pendiente <= 0) {
    // Pedido cerrado: llegó completo o se cerró con faltante.
    return l.cantidad_recibida < l.cantidad_pedida * 0.98 ? "cerrado_incompleto" : "llego";
  }
  if (l.fecha_requerida && l.fecha_requerida < hoy) return "atrasado";
  return l.cantidad_recibida > 0 ? "parcial" : "por_llegar";
}

export const ESTADO_SEGUIMIENTO_LABEL: Record<EstadoSeguimiento, string> = {
  atrasado: "Atrasado",
  por_llegar: "Por llegar",
  parcial: "Llegó una parte",
  llego: "Llegó",
  cerrado_incompleto: "Cerrado con faltante",
};

const ORDEN: Record<EstadoSeguimiento, number> = { atrasado: 0, parcial: 1, por_llegar: 2, cerrado_incompleto: 3, llego: 4 };

/** Atrasados primero, luego lo que llegó en parte, lo que está por llegar y lo cerrado. */
export function ordenarSeguimiento<T extends LineaSeguimiento>(lineas: T[], hoy: string): T[] {
  return [...lineas].sort((a, b) => {
    const d = ORDEN[estadoSeguimiento(a, hoy)] - ORDEN[estadoSeguimiento(b, hoy)];
    if (d !== 0) return d;
    return (a.fecha_requerida ?? "9999").localeCompare(b.fecha_requerida ?? "9999") || a.insumo.localeCompare(b.insumo, "es");
  });
}

/** Lo que viene en camino por insumo (pedidos enviados o recibidos en parte). */
export function porLlegarPorInsumo(lineas: Pick<LineaSeguimiento, "ingrediente_id" | "pendiente">[]): Map<string, number> {
  const m = new Map<string, number>();
  for (const l of lineas) if (l.pendiente > 0) m.set(l.ingrediente_id, (m.get(l.ingrediente_id) ?? 0) + l.pendiente);
  return m;
}

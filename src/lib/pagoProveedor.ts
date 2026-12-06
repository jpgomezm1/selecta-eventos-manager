/**
 * Pago a un proveedor (B2): una transferencia que cubre una o varias de sus cuentas, completas o por
 * partes, con las retenciones que practica Selecta y las notas crédito que se descuentan.
 * Lógica pura para el diálogo; la base valida lo mismo (no deja pasar del saldo).
 */

export type TipoRetencion = "retefuente" | "reteica" | "reteiva";
export const TIPOS_RETENCION: TipoRetencion[] = ["retefuente", "reteica", "reteiva"];
export const LABEL_RETENCION: Record<TipoRetencion, string> = {
  retefuente: "ReteFuente",
  reteica: "ReteICA",
  reteiva: "ReteIVA",
};

export interface CuentaParaPagar {
  id: string;
  saldo: number;
  /** Base gravable de la factura (antes de IVA); null si no hay factura electrónica. */
  subtotal: number | null;
  iva: number | null;
}

/**
 * Base de cada retención: ReteFuente y ReteICA sobre el subtotal (si no se conoce, el saldo);
 * ReteIVA sobre el IVA (sin IVA conocido no hay base).
 */
export function baseRetencion(c: CuentaParaPagar, tipo: TipoRetencion): number {
  if (tipo === "reteiva") return Math.max(0, c.iva ?? 0);
  return Math.max(0, c.subtotal ?? c.saldo);
}

/** Valor de una retención con tarifa en porcentaje, redondeado a pesos. */
export const valorRetencion = (base: number, tarifaPct: number) => Math.round((base * (tarifaPct || 0)) / 100);

/**
 * Reparte las notas crédito disponibles entre las cuentas elegidas, de la primera a la última, sin
 * pasar del saldo de cada cuenta ni de lo disponible de cada nota.
 * Devuelve, por cuenta, la lista de {id de la nota, monto}.
 */
export function repartirNotasCredito(
  cuentas: { id: string; saldo: number }[],
  notas: { id: string; disponible: number }[]
): Record<string, { id: string; monto: number }[]> {
  const out: Record<string, { id: string; monto: number }[]> = {};
  const quedan = notas.map((n) => ({ ...n, resto: Math.max(0, Math.round(n.disponible)) }));
  for (const c of cuentas) {
    let falta = Math.max(0, Math.round(c.saldo));
    out[c.id] = [];
    for (const n of quedan) {
      if (falta <= 0) break;
      const m = Math.min(falta, n.resto);
      if (m <= 0) continue;
      out[c.id].push({ id: n.id, monto: m });
      n.resto -= m;
      falta -= m;
    }
  }
  return out;
}

/** Lo que queda por pagar en plata de una cuenta: saldo − notas crédito − retenciones (nunca negativo). */
export function netoAPagar(saldo: number, notaCredito: number, retenciones: number): number {
  return Math.max(0, Math.round(saldo - notaCredito - retenciones));
}

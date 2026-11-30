/**
 * Cómo se presenta el IVA de una cotización (acordado con JP el 2026-11-30).
 * Una sola función para cotizador, propuesta pública y PDF.
 */
export type ModoIva = "sumado_visible" | "sumado_indicado" | "incluido" | "no_aplica";

export const MODO_IVA_LABEL: Record<ModoIva, string> = {
  sumado_visible: "IVA sumado y visible (subtotal, IVA y total)",
  sumado_indicado: "IVA sumado, solo indicado (\"+ IVA 19%\", sin monto)",
  incluido: "IVA incluido en los precios",
  no_aplica: "No lleva IVA",
};

export interface DesgloseIva {
  /** Lo que vale antes de IVA. */
  base: number;
  /** Monto del IVA (0 si no aplica). */
  iva: number;
  /** Lo que paga el cliente. */
  total: number;
  /** Si la propuesta muestra el monto del IVA. */
  mostrarMonto: boolean;
  /** Nota que acompaña al total en la propuesta. */
  nota: string | null;
}

/**
 * @param totalCotizado el total de la cotización tal como se cotizó (precios de portafolio)
 * @param pct tarifa de IVA, p. ej. 19
 */
export function desgloseIva(totalCotizado: number, modo: ModoIva | null | undefined, pct = 19): DesgloseIva {
  const t = Number(totalCotizado) || 0;
  const tasa = (Number(pct) || 0) / 100;
  switch (modo ?? "sumado_indicado") {
    case "sumado_visible": {
      const iva = Math.round(t * tasa);
      return { base: t, iva, total: t + iva, mostrarMonto: true, nota: null };
    }
    case "incluido": {
      const base = Math.round(t / (1 + tasa));
      return { base, iva: t - base, total: t, mostrarMonto: false, nota: "IVA incluido" };
    }
    case "no_aplica":
      return { base: t, iva: 0, total: t, mostrarMonto: false, nota: "Este cliente no lleva IVA" };
    case "sumado_indicado":
    default: {
      const iva = Math.round(t * tasa);
      return { base: t, iva, total: t + iva, mostrarMonto: false, nota: `+ IVA ${pct}%` };
    }
  }
}

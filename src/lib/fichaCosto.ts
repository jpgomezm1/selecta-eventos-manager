/**
 * Ficha de costo de un plato (F2.3.2), igual al Excel "ESTANDARIZACIÓN COSTOS 2025":
 * materia prima + empaque + mano de obra (minutos × costo del minuto) + CIF (% sobre lo
 * anterior) = costo → precio sugerido = costo ÷ (1 − margen), redondeado hacia arriba.
 * Todo se calcula para la receta completa y se divide por sus porciones.
 */

export interface ParametrosCosteo {
  costoMinutoDirecta: number;
  costoMinutoIndirecta: number;
  cifPct: number;
  margenPct: number;
  redondeo: number;
}

export interface EntradaFicha {
  /** Materia prima de la receta completa (ingredientes + sub-recetas). */
  materiaPrimaReceta: number;
  porciones: number | null | undefined;
  /** Por porción. */
  costoEmpaque?: number | null;
  /** Por receta. */
  minutosDirecta?: number | null;
  minutosIndirecta?: number | null;
  /** Precio de venta vigente por porción. */
  precioVigente?: number | null;
  /** F2.3.9 · producto de reventa (botella): sin CIF ni mano de obra, el costo es la compra. */
  esReventa?: boolean;
}

export interface FichaCosto {
  porciones: number;
  materiaPrima: number;
  empaque: number;
  manoObraDirecta: number;
  manoObraIndirecta: number;
  cif: number;
  costoReceta: number;
  costoPorcion: number;
  precioSugerido: number;
  /** null si no hay precio vigente. */
  margenReal: number | null;
  semaforo: "verde" | "amarillo" | "rojo" | "sin_precio" | "sin_costo";
  sinManoObra: boolean;
}

export const PARAMETROS_EXCEL: ParametrosCosteo = {
  costoMinutoDirecta: 133.2,
  costoMinutoIndirecta: 60,
  cifPct: 5,
  margenPct: 43,
  redondeo: 1000,
};

/** Redondea hacia arriba al múltiplo (1000 → 53.457 queda en 54.000). */
export const redondearArriba = (valor: number, multiplo: number) => (multiplo > 0 ? Math.ceil(valor / multiplo) * multiplo : Math.round(valor));

export function calcularFicha(e: EntradaFicha, p: ParametrosCosteo): FichaCosto {
  const porciones = e.porciones && e.porciones > 0 ? e.porciones : 1;
  const materiaPrima = e.materiaPrimaReceta || 0;
  const empaque = (e.costoEmpaque ?? 0) * porciones;
  const manoObraDirecta = (e.minutosDirecta ?? 0) * p.costoMinutoDirecta;
  const manoObraIndirecta = (e.minutosIndirecta ?? 0) * p.costoMinutoIndirecta;
  const base = materiaPrima + empaque + manoObraDirecta + manoObraIndirecta;
  const cif = e.esReventa ? 0 : base * (p.cifPct / 100);
  const costoReceta = base + cif;
  const costoPorcion = costoReceta / porciones;
  const margen = Math.min(Math.max(p.margenPct, 0), 95) / 100;
  const precioSugerido = costoPorcion > 0 ? redondearArriba(costoPorcion / (1 - margen), p.redondeo) : 0;

  const precio = e.precioVigente ?? 0;
  const margenReal = precio > 0 ? ((precio - costoPorcion) / precio) * 100 : null;
  let semaforo: FichaCosto["semaforo"];
  if (costoPorcion <= 0) semaforo = "sin_costo";
  else if (!precio) semaforo = "sin_precio";
  else if (margenReal! >= p.margenPct) semaforo = "verde";
  else if (margenReal! >= p.margenPct - 5) semaforo = "amarillo";
  else semaforo = "rojo";

  return {
    porciones,
    materiaPrima,
    empaque,
    manoObraDirecta,
    manoObraIndirecta,
    cif,
    costoReceta,
    costoPorcion,
    precioSugerido,
    margenReal,
    semaforo,
    sinManoObra: !e.esReventa && !e.minutosDirecta && !e.minutosIndirecta,
  };
}

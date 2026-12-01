import { useParametro } from "@/hooks/useParametro";
import { PARAMETROS_EXCEL, type ParametrosCosteo } from "@/lib/fichaCosto";

/** Parámetros de la ficha de costo (F2.3.2); por defecto, los del Excel de costos. */
export function useParametrosCosteo(): ParametrosCosteo {
  return {
    costoMinutoDirecta: Number(useParametro("mo_costo_minuto_directa", PARAMETROS_EXCEL.costoMinutoDirecta)),
    costoMinutoIndirecta: Number(useParametro("mo_costo_minuto_indirecta", PARAMETROS_EXCEL.costoMinutoIndirecta)),
    cifPct: Number(useParametro("cif_pct", PARAMETROS_EXCEL.cifPct)),
    margenPct: Number(useParametro("margen_alimentos_pct", PARAMETROS_EXCEL.margenPct)),
    redondeo: Number(useParametro("precio_redondeo", PARAMETROS_EXCEL.redondeo)),
  };
}

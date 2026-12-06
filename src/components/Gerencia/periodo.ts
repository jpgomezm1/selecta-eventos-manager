import { addMonths, endOfMonth, endOfYear, format, startOfMonth, startOfYear, subMonths } from "date-fns";

/** Periodos del módulo de gerencia. Las fechas van como yyyy-MM-dd (día local). */
export type Periodo = "amplio" | "mes" | "trimestre" | "anio" | "12m" | "proximos";

export const PERIODO_LABEL: Record<Periodo, string> = {
  amplio: "Últimos 12 meses y próximos 6",
  mes: "Este mes",
  trimestre: "Últimos 3 meses",
  anio: "Este año",
  "12m": "Últimos 12 meses",
  proximos: "Próximos 3 meses",
};

const iso = (d: Date) => format(d, "yyyy-MM-dd");

export function rango(p: Periodo, hoy = new Date()): { desde: string; hasta: string } {
  switch (p) {
    case "mes":
      return { desde: iso(startOfMonth(hoy)), hasta: iso(endOfMonth(hoy)) };
    case "trimestre":
      return { desde: iso(startOfMonth(subMonths(hoy, 2))), hasta: iso(endOfMonth(hoy)) };
    case "anio":
      return { desde: iso(startOfYear(hoy)), hasta: iso(endOfYear(hoy)) };
    case "12m":
      return { desde: iso(startOfMonth(subMonths(hoy, 11))), hasta: iso(endOfMonth(hoy)) };
    case "proximos":
      return { desde: iso(hoy), hasta: iso(endOfMonth(addMonths(hoy, 3))) };
    default:
      return { desde: iso(startOfMonth(subMonths(hoy, 12))), hasta: iso(endOfMonth(addMonths(hoy, 6))) };
  }
}

export const esPeriodo = (v: string | null): v is Periodo => v != null && v in PERIODO_LABEL;

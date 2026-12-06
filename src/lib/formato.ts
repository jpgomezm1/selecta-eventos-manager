/**
 * Formato único de la app (F0.7.3 / F0.7.4). Todo con idioma explícito: sin
 * él, un navegador en inglés muestra "$12,066,000" y "12/5/2026".
 */
import { format, parseISO } from "date-fns";
import { es } from "date-fns/locale";

const cop = new Intl.NumberFormat("es-CO", {
  style: "currency",
  currency: "COP",
  maximumFractionDigits: 0,
});
const numero = new Intl.NumberFormat("es-CO", { maximumFractionDigits: 2 });

/** $ 12.066.000 */
export function formatCOP(valor: number | string | null | undefined): string {
  const n = Number(valor);
  return cop.format(Number.isFinite(n) ? n : 0).replace(/\u00a0/g, " ");
}

/** Precio de una línea de la propuesta: en $0 dice "Incluido" (p. ej. el menaje de una opción con menaje incluido). */
export function formatPrecioLinea(valor: number | string | null | undefined): string {
  const n = Number(valor);
  return Number.isFinite(n) && n > 0 ? formatCOP(n) : "Incluido";
}

/** 12.066 · 1,5 */
export function formatNumero(valor: number | string | null | undefined): string {
  const n = Number(valor);
  return numero.format(Number.isFinite(n) ? n : 0);
}

/**
 * Convierte "2026-12-05" en una fecha LOCAL. `new Date("2026-12-05")` la toma
 * como UTC y en Colombia (UTC−5) muestra el 4 de diciembre.
 */
export function fechaLocal(valor: string | Date): Date {
  if (valor instanceof Date) return valor;
  return /^\d{4}-\d{2}-\d{2}$/.test(valor) ? parseISO(valor) : new Date(valor);
}

/** 05/12/2026 */
export function formatFecha(valor: string | Date | null | undefined): string {
  if (!valor) return "—";
  return format(fechaLocal(valor), "dd/MM/yyyy", { locale: es });
}

/** sábado, 5 de diciembre de 2026 */
export function formatFechaLarga(valor: string | Date | null | undefined): string {
  if (!valor) return "—";
  return format(fechaLocal(valor), "EEEE, d 'de' MMMM 'de' yyyy", { locale: es });
}

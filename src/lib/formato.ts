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

/**
 * Recorrido #29 · cantidad de compra legible: gramos, mililitros y unidades en entero (2.534 ml, 66 gr);
 * kilos y litros con hasta 2 decimales (1,25 kg). Siempre hacia arriba: nunca se pide de menos.
 */
export function formatCantidad(valor: number | string | null | undefined, unidad?: string | null): string {
  const n = Number(valor);
  if (!Number.isFinite(n)) return "0";
  const u = (unidad ?? "").toLowerCase().trim();
  const entero = /^(g|gr|gramos?|ml|mililitros?|und|unidad(es)?|u|cc)$/.test(u);
  const v = entero ? Math.ceil(n - 1e-9) : Math.ceil(n * 100 - 1e-6) / 100;
  return numero.format(v);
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

/** Fecha de hoy en Colombia como yyyy-MM-dd (la del navegador, que está en Colombia). */
export function hoyISO(d: Date = new Date()): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

/** "1 plato", "3 platos", "1 cotización", "2 cotizaciones" (QA 21-dic, hallazgo 40). */
export function contar(n: number, singular: string, plural?: string): string {
  const pl = plural ?? (/[aeiouáéó]$/i.test(singular) ? `${singular}s` : `${singular.replace(/ón$/, "on")}es`);
  return `${formatNumero(n)} ${n === 1 ? singular : pl}`;
}

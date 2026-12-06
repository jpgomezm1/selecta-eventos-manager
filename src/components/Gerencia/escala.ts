import { format, parseISO } from "date-fns";
import { es } from "date-fns/locale";

/**
 * Escala del módulo de gerencia.
 * Colores validados con la guía de visualización contra la superficie #fdfcf6 (todos pasan):
 * oliva, azul, pétalo, ocre en ese orden fijo; una sola serie va en oliva; "Otras" en gris neutro.
 * Las cifras van en tinta de texto, nunca en el color de la serie.
 */
export const GRIS = "#a8a29e";
export const PALETA = ["#6e6604", "#1a7fb8", "#b2437e", "#a96d0c"] as const;
export const SERIE = { vendido: "#6e6604", facturado: "#1a7fb8", cobrado: "#b2437e", gastado: "#a96d0c" } as const;
export const UNA = "#6e6604";
export const EJE = { fontSize: 11, fill: "hsl(var(--muted-foreground))" };
export const REJILLA = "hsl(var(--border))";
/** $12,3 M · $850 mil: para ejes y etiquetas cortas. */
export function corto(n: number): string {
  const a = Math.abs(n);
  const s = n < 0 ? "−" : "";
  if (a >= 1e9) return `${s}$${(a / 1e9).toLocaleString("es-CO", { maximumFractionDigits: 1 })} mil M`;
  if (a >= 1e6) return `${s}$${(a / 1e6).toLocaleString("es-CO", { maximumFractionDigits: 1 })} M`;
  if (a >= 1e3) return `${s}$${Math.round(a / 1e3).toLocaleString("es-CO")} mil`;
  return `${s}$${Math.round(a)}`;
}
export const mesCorto = (iso: string) => format(parseISO(iso), "MMM yy", { locale: es });

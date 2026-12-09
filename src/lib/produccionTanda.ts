/** Recorrido R6 · reglas puras de la producción por tandas. */
export interface LineaFalta {
  cantidad: number;
  producido: number;
  en_curso: number;
  en_nevera: number | null;
}

/**
 * Lo que falta por hacer de una línea del plan. En una preparación lo producido ya está en la nevera:
 * no se cuenta dos veces (#48 decía "alcanza" con 11.500 de 12.000 g).
 */
export function faltaPorHacer(l: LineaFalta): number {
  const disponible = Math.max(l.producido, l.en_nevera ?? 0);
  return Math.max(0, Math.round((l.cantidad - disponible - l.en_curso) * 100) / 100);
}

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

export interface LineaAtrasable extends LineaFalta {
  fecha_produccion: string;
  eventos: { fecha: string }[];
}

/**
 * Tour con la simulación (2026-12-09): lo que se debía producir en días anteriores y no se terminó,
 * para eventos que todavía no pasan. Antes desaparecía del plan al cambiar de día (la cena del 10-dic
 * tocaba el 8 y "Hoy" decía "Nada que producir").
 */
export function lineasAtrasadas<T extends LineaAtrasable>(lineas: T[], hoy: string): T[] {
  return lineas.filter(
    (l) => l.fecha_produccion < hoy && faltaPorHacer(l) > 0 && l.eventos.some((e) => e.fecha >= hoy)
  );
}

/**
 * QA3 #8 · antes de guardar lo que salió: una cantidad muy lejos de lo planeado casi siempre es un error de
 * dedo o de unidad (gramos en vez de kilos). Devuelve el aviso para confirmar, o null si se ve normal.
 */
/** QA4 #10 · más de 20 veces lo planeado no se guarda: es la unidad equivocada (gramos por kilos), no una tanda. */
export const SALIDA_MAXIMA_VECES = 20;
export function salidaImposible(planeada: number, salio: number, unidad: string): string | null {
  if (!(salio > 0) || planeada <= 0 || salio / planeada <= SALIDA_MAXIMA_VECES) return null;
  return `Se planearon ${planeada} ${unidad} y escribiste ${salio}: son más de ${SALIDA_MAXIMA_VECES} veces. Revisa la unidad (¿${unidad} o kilos/litros?) y escríbelo otra vez.`;
}

export function avisoSalida(planeada: number, salio: number, unidad: string): string | null {
  if (!(salio >= 0) || planeada <= 0) return null;
  const r = salio / planeada;
  if (salio === 0) return `Vas a registrar que no salió nada (se planearon ${planeada} ${unidad}).`;
  if (r > 1.5) return `Salieron ${salio} ${unidad} y se planearon ${planeada}: es ${r.toFixed(1).replace(".", ",")} veces más.`;
  if (r < 0.5) return `Salieron ${salio} ${unidad} y se planearon ${planeada}: es menos de la mitad.`;
  return null;
}

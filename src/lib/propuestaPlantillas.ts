/**
 * Plantillas de la propuesta pública (/compartido/:token).
 *
 * Cada cotización se muestra con una de cuatro diagramaciones. La elige el
 * comercial a mano (cotizaciones.plantilla_propuesta) o, si no eligió, sale
 * del tipo de evento: boda, corporativo, social, cóctel; "otro" usa la de boda.
 */
export type Plantilla = "boda" | "corporativo" | "social" | "coctel";

export const PLANTILLAS: Plantilla[] = ["boda", "corporativo", "social", "coctel"];

export const PLANTILLA_INFO: Record<Plantilla, { nombre: string; descripcion: string }> = {
  boda: { nombre: "Boda", descripcion: "Romántica y editorial, menú como carta" },
  corporativo: { nombre: "Corporativo", descripcion: "Sobria, resumen ejecutivo y tablas claras" },
  social: { nombre: "Social", descripcion: "Cálida, secciones cortas y fotos de ambiente" },
  coctel: { nombre: "Cóctel", descripcion: "Visual y compacta, pasabocas y barra" },
};

export function esPlantilla(v: unknown): v is Plantilla {
  return typeof v === "string" && (PLANTILLAS as string[]).includes(v);
}

/** "Cóctel" → "coctel": minúsculas y sin tildes. */
export function normalizarTipoEvento(tipo: string | null | undefined): string {
  return (tipo ?? "")
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .trim()
    .toLowerCase();
}

/** Plantilla que corresponde al tipo de evento (otro o vacío → boda). */
export function plantillaPorTipoEvento(tipo: string | null | undefined): Plantilla {
  const t = normalizarTipoEvento(tipo);
  if (t.startsWith("corporativ")) return "corporativo";
  if (t.startsWith("social") || t.includes("cumple") || t.includes("grado") || t.includes("aniversario")) return "social";
  if (t.startsWith("coctel") || t.startsWith("cocktail")) return "coctel";
  return "boda";
}

/** La elegida a mano si es válida; si no, la del tipo de evento. */
export function resolverPlantilla(elegida: string | null | undefined, tipoEvento: string | null | undefined): Plantilla {
  return esPlantilla(elegida) ? elegida : plantillaPorTipoEvento(tipoEvento);
}

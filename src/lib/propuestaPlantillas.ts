/**
 * Plantillas de la propuesta pública (/compartido/:token).
 *
 * Cada cotización se muestra con una de cinco diagramaciones. La elige el
 * comercial a mano (cotizaciones.plantilla_propuesta) o, si no eligió, sale
 * del tipo de evento: boda, corporativo, social, cóctel o Selecta To Go
 * (pedido para llevar); "otro" usa la de boda.
 */
export type Plantilla = "boda" | "corporativo" | "social" | "coctel" | "togo";

export const PLANTILLAS: Plantilla[] = ["boda", "corporativo", "social", "coctel", "togo"];

export const PLANTILLA_INFO: Record<Plantilla, { nombre: string; descripcion: string }> = {
  boda: { nombre: "Boda", descripcion: "Romántica y editorial, menú como carta" },
  corporativo: { nombre: "Corporativo", descripcion: "Sobria, resumen ejecutivo y tablas claras" },
  social: { nombre: "Social", descripcion: "Cálida, secciones cortas y fotos de ambiente" },
  coctel: { nombre: "Cóctel", descripcion: "Visual y compacta, pasabocas y barra" },
  togo: { nombre: "Selecta To Go", descripcion: "Pedido para llevar: cajas, refrigerios y entrega" },
};

/** true si la plantilla es de un pedido para llevar (sin invitados ni montaje). */
export function esPedidoToGo(plantilla: Plantilla): boolean {
  return plantilla === "togo";
}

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

/** Plantilla que corresponde al tipo de evento ("otro" → boda; vacío → social, la más neutra). */
export function plantillaPorTipoEvento(tipo: string | null | undefined): Plantilla {
  const t = normalizarTipoEvento(tipo);
  // QA 21-dic (hallazgo 27): sin tipo elegido no se presume una boda.
  if (!t) return "social";
  if (t.startsWith("corporativ")) return "corporativo";
  if (t.startsWith("social") || t.includes("cumple") || t.includes("grado") || t.includes("aniversario")) return "social";
  if (t.startsWith("coctel") || t.startsWith("cocktail")) return "coctel";
  if (t.replace(/[\s_-]/g, "").includes("togo") || t.includes("para llevar")) return "togo";
  return "boda";
}

/** La elegida a mano si es válida; si no, la del tipo de evento. */
export function resolverPlantilla(elegida: string | null | undefined, tipoEvento: string | null | undefined): Plantilla {
  return esPlantilla(elegida) ? elegida : plantillaPorTipoEvento(tipoEvento);
}

/** Nombre del tipo de evento para leer ("togo" → "Selecta To Go", "coctel" → "Cóctel"). QA 21-dic, hallazgo 40. */
export function nombreTipoEvento(tipo: string | null | undefined): string {
  if (!tipo) return "Sin tipo";
  if (esPlantilla(tipo)) return PLANTILLA_INFO[tipo].nombre;
  return tipo.charAt(0).toUpperCase() + tipo.slice(1);
}

/**
 * Plato a pedido: tipos y la conversión pura de la respuesta de la IA (sin red), para probarla.
 * La IA devuelve los insumos por su número en la lista que se le pasó, nunca por id.
 */

export interface InsumoReceta {
  id: string;
  nombre: string;
  unidad: string;
  costo_por_unidad: number;
  con_factura: boolean;
  es_preparacion: boolean;
}

export interface LineaRecetaIA {
  insumo: InsumoReceta;
  /** Cantidad para la receta completa, en la unidad del insumo. */
  cantidad: number;
}

export interface RecetaIA {
  nombre: string;
  categoria: string | null;
  porciones: number;
  procedimiento: string;
  lineas: LineaRecetaIA[];
  /** Ingredientes que el plato necesita y no se compran (no entran al costo). */
  faltantes: string[];
}

export interface RespuestaIA {
  nombre?: string;
  categoria?: string | null;
  porciones?: number;
  procedimiento?: string;
  ingredientes?: Array<{ n?: number; cantidad?: number }>;
  faltantes?: string[];
}

/** Saca el primer objeto JSON del texto (por si el modelo lo envuelve en ```json). */
export function extraerJson(texto: string): unknown {
  const ini = texto.indexOf("{");
  const fin = texto.lastIndexOf("}");
  if (ini < 0 || fin <= ini) throw new Error("La IA no devolvió una receta. Intenta de nuevo con más detalle.");
  return JSON.parse(texto.slice(ini, fin + 1));
}

/** Convierte la respuesta de la IA (insumos por número de la lista) en líneas con su insumo. */
export function armarReceta(r: RespuestaIA, insumos: InsumoReceta[], porcionesPedidas: number): RecetaIA {
  const porId = new Map<number, number>();
  for (const x of r.ingredientes ?? []) {
    const n = Number(x.n);
    const c = Number(x.cantidad);
    if (!Number.isInteger(n) || n < 1 || n > insumos.length || !(c > 0)) continue;
    porId.set(n, (porId.get(n) ?? 0) + c);
  }
  return {
    nombre: (r.nombre ?? "").trim(),
    categoria: r.categoria?.trim() || null,
    porciones: Number(r.porciones) > 0 ? Number(r.porciones) : porcionesPedidas,
    procedimiento: (r.procedimiento ?? "").trim(),
    lineas: [...porId.entries()].map(([n, cantidad]) => ({ insumo: insumos[n - 1], cantidad })),
    faltantes: (r.faltantes ?? []).map((f) => String(f).trim()).filter(Boolean),
  };
}

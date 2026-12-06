import { supabase } from "./client";
import { rpc } from "./rpc";
import { armarReceta, extraerJson, type InsumoReceta, type LineaRecetaIA, type RecetaIA, type RespuestaIA } from "@/lib/recetaIA";

export type { InsumoReceta, LineaRecetaIA, RecetaIA };

/**
 * Plato a pedido (2026-12-06): comercial quiere vender un plato que no está en el portafolio.
 * La IA arma la receta con los insumos que se compran, la app la precostea con el costo de las
 * facturas y el plato queda vendible, marcado "receta por confirmar" hasta que cocina lo revise.
 */

export async function insumosParaReceta(): Promise<InsumoReceta[]> {
  const d = await rpc<InsumoReceta[]>("fn_insumos_para_receta");
  return (d ?? []).map((i) => ({ ...i, costo_por_unidad: Number(i.costo_por_unidad) || 0 }));
}

export async function armarRecetaConIA(
  descripcion: string,
  porciones: number,
  insumos: InsumoReceta[],
  categorias: string[]
): Promise<RecetaIA> {
  // Por número de la lista y no por id: menos texto y la IA no puede inventar un id.
  const lista = insumos
    .map((i, k) => `${k + 1}|${i.nombre}|${i.unidad}${i.es_preparacion ? "|preparación de la casa" : ""}`)
    .join("\n");

  const system = `Eres el chef de Selecta, un catering de eventos en Medellín/Rionegro (Colombia). Comercial quiere vender un plato que no está en el portafolio y tú escribes la receta estándar para producirlo en la cocina de Selecta.

Insumos que Selecta compra (número|nombre|unidad). Usa SOLO estos, por su número:
${lista}

Reglas:
- Solo insumos de la lista. No inventes ni uses salsas o productos que no estén (nada importado raro). Si el plato necesita algo que no está, usa el sustituto más razonable de la lista; si no hay sustituto, ponlo en "faltantes".
- Las "preparaciones de la casa" (mayonesa, salsas, dips) se pueden usar como ingrediente: ya las hace cocina.
- Cantidades para la receta COMPLETA, en la unidad del insumo (gr, ml o unidades). Gramajes de catering de eventos: porción de proteína de plato fuerte 180–220 gr crudo, pasabocas 30–60 gr por unidad.
- "porciones": cuántas porciones rinde la receta (usa las que pide el usuario).
- "procedimiento": pasos numerados, cortos, como los escribiría un jefe de cocina.
- "categoria": una de estas: ${categorias.join(", ")}.

Responde SOLO con JSON válido, sin texto antes ni después:
{"nombre":"string","categoria":"string","porciones":number,"procedimiento":"string","ingredientes":[{"n":number,"cantidad":number}],"faltantes":["string"]}`;

  const { data, error } = await supabase.functions.invoke("generate-recipe", {
    body: {
      model: "claude-haiku-4-5-20251001",
      max_tokens: 2048,
      system,
      messages: [{ role: "user", content: `${descripcion.trim()}\n\nPorciones de la receta: ${porciones}` }],
    },
  });
  if (error) {
    const ctx = (error as { context?: Response }).context;
    let msg = error.message;
    try {
      const j = ctx ? await ctx.json() : null;
      if (j?.message) msg = j.message;
    } catch {
      /* sin cuerpo */
    }
    throw new Error(msg);
  }
  const texto: string | undefined = data?.content?.[0]?.text;
  if (!texto) throw new Error("La IA no respondió. Intenta de nuevo.");
  return armarReceta(extraerJson(texto) as RespuestaIA, insumos, porciones);
}

export async function crearPlatoSolicitado(p: {
  nombre: string;
  categoria: string | null;
  porciones: number;
  precio: number;
  procedimiento: string;
  notas?: string;
  lineas: LineaRecetaIA[];
}): Promise<string> {
  return rpc<string>("fn_crear_plato_solicitado", {
    p: {
      nombre: p.nombre,
      categoria: p.categoria,
      porciones: p.porciones,
      precio: p.precio,
      procedimiento: p.procedimiento,
      notas: p.notas ?? null,
      ingredientes: p.lineas.map((l) => ({ ingrediente_id: l.insumo.id, cantidad: l.cantidad })),
    },
  });
}

export async function confirmarRecetaPlato(platoId: string): Promise<void> {
  await rpc("fn_confirmar_receta_plato", { p_plato: platoId });
}

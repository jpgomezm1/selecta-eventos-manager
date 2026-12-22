import { supabase } from "./client";
import { rpc } from "./rpc";
import type { getCotizacionDetalle } from "./apiCotizador";
import { generateSelectaPremiumPDF } from "@/lib/selecta-premium-pdf";
import { formatFechaLarga } from "@/lib/formato";

type Detalle = Awaited<ReturnType<typeof getCotizacionDetalle>>;

/**
 * Descarga el PDF de la propuesta con la tasa de IVA de la empresa que factura,
 * la vigencia y las condiciones comerciales (QA2 #25: antes no las traía).
 */
export async function descargarPropuestaPDF(detalle: Detalle, versionIds?: string[]): Promise<void> {
  const c = detalle.cotizacion as typeof detalle.cotizacion & { empresa_emisora_id?: string | null; vence_at?: string | null };
  const [{ data: ivaPct }, condiciones] = await Promise.all([
    supabase.rpc("get_parametro", { p_clave: "iva_pct", p_contexto: { emisora_id: c.empresa_emisora_id ?? null } }),
    rpc<string[] | null>("fn_condiciones_comerciales", { p_cotizacion_id: c.id }).catch(() => null),
  ]);
  await generateSelectaPremiumPDF(
    { ...detalle, cotizacion: { ...detalle.cotizacion, iva_pct: Number(ivaPct ?? 19) } as typeof detalle.cotizacion },
    versionIds,
    { validez: c.vence_at ? formatFechaLarga(c.vence_at) : null, condiciones: condiciones ?? [] }
  );
}

import type { CandidatoTraslado } from "@/integrations/supabase/apiTraslados";

export interface OrigenTraslado {
  eventoId: string;
  evento: string;
  fecha: string;
  lugar: string | null;
  piezas: Array<CandidatoTraslado & { sugerido: number; maximo: number }>;
}

/**
 * Agrupa por evento de origen lo que se puede traer directo y sugiere cuánto:
 * lo que falta en este evento (según la disponibilidad), sin pasar de lo que el
 * origen puede mandar. `faltan` es por pieza; sin dato, la sugerencia es lo que ya viene.
 */
export function agruparCandidatos(cands: CandidatoTraslado[], faltan: Record<string, number> = {}): OrigenTraslado[] {
  const grupos = new Map<string, OrigenTraslado>();
  for (const c of cands) {
    let g = grupos.get(c.desde_evento_id);
    if (!g) {
      g = { eventoId: c.desde_evento_id, evento: c.desde_evento, fecha: c.desde_fecha, lugar: c.desde_lugar, piezas: [] };
      grupos.set(c.desde_evento_id, g);
    }
    const maximo = Math.max(0, Math.min(c.libre_en_origen, c.necesita));
    const falta = Math.max(0, faltan[c.menaje_id] ?? 0);
    const sugerido = c.ya_viene > 0 ? c.ya_viene : Math.min(maximo, falta);
    g.piezas.push({ ...c, sugerido, maximo });
  }
  // Primero el evento más cercano (el del día anterior).
  return [...grupos.values()].sort((a, b) => (a.fecha < b.fecha ? 1 : a.fecha > b.fecha ? -1 : a.evento.localeCompare(b.evento)));
}

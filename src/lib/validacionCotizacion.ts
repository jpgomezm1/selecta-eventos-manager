import type { CotizacionItemsState } from "@/types/cotizador";
import { formatFecha, formatNumero } from "@/lib/formato";

/**
 * QA2 #27 · lo que no impide guardar pero casi seguro es un error de digitación:
 * fecha pasada y cantidades fuera de toda proporción con los invitados.
 * `fecha` y `hoy` en yyyy-MM-dd.
 */
export function avisosCotizacion(a: {
  items: CotizacionItemsState[];
  invitados: number;
  fecha?: string | null;
  hoy: string;
}): string[] {
  const out: string[] = [];
  const inv = Math.max(Number(a.invitados) || 0, 1);
  if (a.fecha && a.fecha < a.hoy) out.push(`La fecha del evento (${formatFecha(a.fecha)}) ya pasó.`);
  const vistos = new Set<string>();
  const agregar = (t: string) => {
    if (!vistos.has(t)) {
      vistos.add(t);
      out.push(t);
    }
  };
  for (const it of a.items) {
    for (const p of it.personal) {
      if (p.cantidad > Math.max(inv, 20)) agregar(`${formatNumero(p.cantidad)} de ${p.rol} para ${formatNumero(inv)} invitados.`);
    }
    for (const p of it.platos) {
      if (p.cantidad > Math.max(inv * 4, 50)) agregar(`${formatNumero(p.cantidad)} de "${p.nombre}" para ${formatNumero(inv)} invitados.`);
    }
    for (const m of it.menaje ?? []) {
      if (m.cantidad > Math.max(inv * 10, 100)) agregar(`${formatNumero(m.cantidad)} de "${m.nombre}" para ${formatNumero(inv)} invitados.`);
    }
  }
  return out;
}

import { formatNumero } from "@/lib/formato";
import { cantidadEmbalaje, totalesPorEmbalaje, type EstadoParada } from "@/lib/hojaRuta";
import type { ParadaHoja } from "@/integrations/supabase/apiHojaRuta";

export const hora = (iso: string | null) =>
  iso ? new Date(iso).toLocaleTimeString("es-CO", { hour: "numeric", minute: "2-digit", timeZone: "America/Bogota" }) : "—";

export const ESTADO_PARADA: Record<EstadoParada, string> = {
  pendiente: "Pendiente",
  en_ruta: "En camino",
  llego: "En el sitio",
  hecha: "Hecha",
  omitida: "Saltada",
};

/** Resumen corto de la carga: "7 caja · 6 canasta" o "120 porciones · 2 cavas". */
export function resumenCarga(p: ParadaHoja): string | null {
  if (p.alimentos) return `${formatNumero(p.alimentos.porciones)} porciones · ${p.alimentos.cavas} cavas`;
  if (!p.carga?.length) return null;
  return totalesPorEmbalaje(p.carga)
    .map((t) => (t.embalajes != null ? cantidadEmbalaje(t.embalajes, t.embalaje) : `${formatNumero(t.unidades)} u.`))
    .join(" · ");
}

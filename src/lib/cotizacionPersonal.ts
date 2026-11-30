/**
 * Precio del personal en la cotización.
 *
 * Un cargo "por hora" se cobra tarifa × personas × horas de la jornada del
 * evento. Antes se cobraba tarifa × personas (una sola hora por persona) y una
 * boda de 100 invitados dejaba de cobrar ≈ $4M (diagnóstico 1, hallazgo #3).
 * Los cargos de tarifa fija (jornada, por evento) no llevan horas y
 * multiplican por 1.
 *
 * La misma fórmula vive en SQL (create_cotizacion_with_versions,
 * fn_update_version_cotizacion_atomic): subtotal = tarifa × cantidad × coalesce(horas, 1).
 */

export function cobraPorHora(modalidad: string | null | undefined): boolean {
  return modalidad === "por_hora";
}

export interface ItemPersonalPrecio {
  tarifa_estimada_por_persona: number;
  cantidad: number;
  horas?: number | null;
}

export function subtotalPersonal(item: ItemPersonalPrecio): number {
  const tarifa = Number(item.tarifa_estimada_por_persona) || 0;
  const cantidad = Number(item.cantidad) || 0;
  const horas = item.horas != null && Number(item.horas) > 0 ? Number(item.horas) : 1;
  return tarifa * cantidad * horas;
}

export function totalPersonal(items: ItemPersonalPrecio[]): number {
  return items.reduce((a, p) => a + subtotalPersonal(p), 0);
}

/** "por hora" / "por persona" según cómo se cobra el cargo. */
export function unidadTarifaPersonal(modalidad: string | null | undefined): string {
  if (cobraPorHora(modalidad)) return "Por hora";
  return "Por persona";
}

/** Texto de cantidad para resúmenes, PDF y link: "8 × 12 h" o "8". */
export function cantidadPersonalTexto(item: { cantidad: number; horas?: number | null }): string {
  if (item.horas != null && Number(item.horas) > 0) {
    const h = Number(item.horas);
    const hTxt = Number.isInteger(h) ? String(h) : h.toLocaleString("es-CO", { maximumFractionDigits: 2 });
    return `${item.cantidad} × ${hTxt} h`;
  }
  return String(item.cantidad);
}

/** Precio por persona de la jornada: tarifa × horas (o la tarifa si es fija). */
export function precioPorPersona(item: ItemPersonalPrecio): number {
  const horas = item.horas != null && Number(item.horas) > 0 ? Number(item.horas) : 1;
  return (Number(item.tarifa_estimada_por_persona) || 0) * horas;
}

/** "Mesero · 12 h" para cargos por hora; el rol tal cual si es tarifa fija. */
export function nombrePersonal(item: { rol: string; horas?: number | null }): string {
  if (item.horas != null && Number(item.horas) > 0) {
    const h = Number(item.horas);
    const hTxt = Number.isInteger(h) ? String(h) : h.toLocaleString("es-CO", { maximumFractionDigits: 2 });
    return `${item.rol} · ${hTxt} h`;
  }
  return item.rol;
}

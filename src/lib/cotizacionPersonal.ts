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
  /** Recargo de ley de la línea (noche, domingo, festivo), ya por todas las personas. Lo calcula la base. */
  recargo?: number | null;
}

/** Un tramo del recargo: horas de ese tipo, % y valor. */
export interface RecargoDetalle {
  tipo: string;
  horas: number;
  pct: number;
  valor: number;
}

export function subtotalPersonal(item: ItemPersonalPrecio): number {
  const tarifa = Number(item.tarifa_estimada_por_persona) || 0;
  const cantidad = Number(item.cantidad) || 0;
  const horas = item.horas != null && Number(item.horas) > 0 ? Number(item.horas) : 1;
  return tarifa * cantidad * horas;
}

/** Total del personal con el recargo de ley incluido (decisión de JP, 21-dic). */
export function totalPersonal(items: ItemPersonalPrecio[]): number {
  return items.reduce((a, p) => a + subtotalPersonal(p), 0) + recargoPersonal(items);
}

/** Suma del recargo de ley de las líneas. subtotalPersonal no lo incluye: va en una línea aparte. */
export function recargoPersonal(items: ItemPersonalPrecio[]): number {
  return items.reduce((a, p) => a + (Number(p.recargo) || 0), 0);
}

const NOMBRE_RECARGO: Record<string, string> = { nocturno: "nocturnas", dominical: "dominicales", festivo: "festivas" };

/** "7 h nocturnas al 35 %, 2 h dominicales al 90 %" sumando las líneas. */
export function textoRecargo(detalles: Array<RecargoDetalle[] | null | undefined>): string {
  const porTipo = new Map<string, { horas: number; pct: number }>();
  for (const d of detalles) for (const r of d ?? []) {
    const prev = porTipo.get(r.tipo);
    porTipo.set(r.tipo, { horas: Math.max(prev?.horas ?? 0, Number(r.horas) || 0), pct: Number(r.pct) || 0 });
  }
  return ["nocturno", "dominical", "festivo"]
    .filter((t) => porTipo.has(t))
    .map((t) => {
      const x = porTipo.get(t)!;
      return `${x.horas.toLocaleString("es-CO", { maximumFractionDigits: 2 })} h ${NOMBRE_RECARGO[t]} al ${x.pct} %`;
    })
    .join(", ");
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

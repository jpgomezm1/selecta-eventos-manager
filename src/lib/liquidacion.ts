/** Liquidación quincenal (F2.1.9): quincenas, agrupación por persona y export. Lógica pura. */

export interface LineaLiquidacion {
  linea_id: string;
  evento_personal_id: string;
  personal_id: string;
  nombre: string;
  cedula: string | null;
  telefono: string | null;
  evento_id: string;
  evento: string;
  fecha: string;
  cargo: string;
  modalidad: string | null;
  horas: number | null;
  horas_base: number | null;
  base: number;
  pago_extra: number;
  recargos: number;
  recargos_detalle: { tipo: string; horas: number; pct: number; valor: number }[];
  ajuste: number;
  motivo_ajuste: string | null;
  total: number;
  avisos: string[];
  numero_comprobante: string | null;
}

/** Almuerzo del equipo que se descuenta en la quincena (consumos internos por descontar). */
export interface DescuentoLiquidacion {
  id: string;
  personal_id: string;
  fecha: string;
  concepto: string;
  monto: number;
}

export interface PersonaLiquidacion {
  personal_id: string;
  nombre: string;
  cedula: string | null;
  telefono: string | null;
  numero_comprobante: string | null;
  lineas: LineaLiquidacion[];
  /** Lo trabajado (suma de los turnos). */
  bruto: number;
  descuentos: DescuentoLiquidacion[];
  /** Lo que se paga: bruto menos descuentos. */
  total: number;
  avisos: number;
}

const iso = (y: number, m: number, d: number) => `${y}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`;

/** Quincena que contiene la fecha: 1–15 o 16–último día del mes. */
export function quincenaDe(fecha: Date): { desde: string; hasta: string } {
  const y = fecha.getFullYear();
  const m = fecha.getMonth() + 1;
  if (fecha.getDate() <= 15) return { desde: iso(y, m, 1), hasta: iso(y, m, 15) };
  const ultimo = new Date(y, m, 0).getDate();
  return { desde: iso(y, m, 16), hasta: iso(y, m, ultimo) };
}

/** Quincena anterior a la que contiene la fecha. */
export function quincenaAnterior(fecha: Date): { desde: string; hasta: string } {
  const q = quincenaDe(fecha);
  const [y, m, d] = q.desde.split("-").map(Number);
  return quincenaDe(new Date(y, m - 1, d - 1));
}

export function agruparPorPersona(lineas: LineaLiquidacion[], descuentos: DescuentoLiquidacion[] = []): PersonaLiquidacion[] {
  const m = new Map<string, PersonaLiquidacion>();
  for (const l of lineas) {
    const p =
      m.get(l.personal_id) ??
      { personal_id: l.personal_id, nombre: l.nombre, cedula: l.cedula, telefono: l.telefono, numero_comprobante: l.numero_comprobante, lineas: [], bruto: 0, descuentos: [], total: 0, avisos: 0 };
    p.lineas.push(l);
    p.bruto += l.total;
    p.total += l.total;
    p.avisos += l.avisos.length;
    m.set(l.personal_id, p);
  }
  for (const d of descuentos) {
    const p = m.get(d.personal_id);
    if (!p) continue;
    p.descuentos.push(d);
    p.total -= d.monto;
  }
  return [...m.values()].sort((a, b) => a.nombre.localeCompare(b.nombre, "es"));
}

/** Lista de pagos para el banco / Sandra: una fila por persona. */
export function filasListaPagos(personas: PersonaLiquidacion[]) {
  return personas.map((p) => ({
    Comprobante: p.numero_comprobante ?? "",
    Cédula: p.cedula ?? "",
    Nombre: p.nombre,
    Celular: p.telefono ?? "",
    Turnos: p.lineas.length,
    Trabajado: Math.round(p.bruto),
    "Almuerzos descontados": Math.round(p.bruto - p.total),
    "Total a pagar": Math.round(p.total),
  }));
}

/** Detalle por turno. */
export function filasDetalle(lineas: LineaLiquidacion[]) {
  return lineas.map((l) => ({
    Cédula: l.cedula ?? "",
    Nombre: l.nombre,
    Fecha: l.fecha,
    Evento: l.evento,
    Cargo: l.cargo,
    Horas: l.horas ?? "",
    Base: Math.round(l.base),
    "Horas extra": Math.round(l.pago_extra),
    Recargos: Math.round(l.recargos),
    Ajuste: Math.round(l.ajuste),
    "Motivo del ajuste": l.motivo_ajuste ?? "",
    Total: Math.round(l.total),
  }));
}

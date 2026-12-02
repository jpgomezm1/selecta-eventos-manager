/** F3.3.2 · agenda de pagos: qué se paga en la semana o el mes, por empresa que paga. */

export type ModoAgenda = "semana" | "mes";

export interface CuentaAgenda {
  id: string;
  monto: number;
  estado: "pendiente" | "pagada" | "anulada";
  vencimiento: string;
  fecha_programada: string;
  empresa_emisora_id: string | null;
  empresa: string | null;
}

const aFecha = (s: string) => new Date(`${s}T12:00:00Z`);
const aISO = (d: Date) => d.toISOString().slice(0, 10);

export function sumarDiasISO(fecha: string, n: number): string {
  const d = aFecha(fecha);
  d.setUTCDate(d.getUTCDate() + n);
  return aISO(d);
}

/** Lunes a domingo de la semana, o del 1 al último día del mes, que contiene la fecha. */
export function rangoAgenda(modo: ModoAgenda, fecha: string): { desde: string; hasta: string } {
  const d = aFecha(fecha);
  if (modo === "semana") {
    const desde = sumarDiasISO(fecha, -((d.getUTCDay() + 6) % 7));
    return { desde, hasta: sumarDiasISO(desde, 6) };
  }
  const desde = aISO(new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), 1, 12)));
  const hasta = aISO(new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0, 12)));
  return { desde, hasta };
}

/** Periodo anterior o siguiente. */
export function moverAgenda(modo: ModoAgenda, fecha: string, paso: 1 | -1): string {
  if (modo === "semana") return sumarDiasISO(rangoAgenda("semana", fecha).desde, 7 * paso);
  const d = aFecha(rangoAgenda("mes", fecha).desde);
  return aISO(new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + paso, 1, 12)));
}

export const SIN_EMPRESA = "Sin empresa asignada";

export interface GrupoEmpresa<T> {
  empresaId: string | null;
  empresa: string;
  total: number;
  cuentas: T[];
}

/**
 * Pendientes del periodo agrupadas por empresa que paga (orden por fecha programada) y, aparte, las que
 * vencieron antes del periodo y siguen sin pagar programadas para antes: no se pierden de vista.
 */
export function armarAgenda<T extends CuentaAgenda>(cuentas: T[], desde: string, hasta: string, hoy: string) {
  const pendientes = cuentas.filter((c) => c.estado === "pendiente");
  const enPeriodo = pendientes
    .filter((c) => c.fecha_programada >= desde && c.fecha_programada <= hasta)
    .sort((a, b) => a.fecha_programada.localeCompare(b.fecha_programada) || b.monto - a.monto);
  const atrasadas = pendientes
    .filter((c) => c.fecha_programada < desde && c.fecha_programada < hoy)
    .sort((a, b) => a.fecha_programada.localeCompare(b.fecha_programada));

  const grupos = new Map<string, GrupoEmpresa<T>>();
  for (const c of enPeriodo) {
    const k = c.empresa_emisora_id ?? "";
    const g = grupos.get(k) ?? { empresaId: c.empresa_emisora_id, empresa: c.empresa ?? SIN_EMPRESA, total: 0, cuentas: [] };
    g.total += c.monto;
    g.cuentas.push(c);
    grupos.set(k, g);
  }
  const porEmpresa = [...grupos.values()].sort((a, b) =>
    a.empresaId === null ? 1 : b.empresaId === null ? -1 : a.empresa.localeCompare(b.empresa, "es")
  );
  const suma = (l: T[]) => l.reduce((s, c) => s + c.monto, 0);
  return { porEmpresa, atrasadas, totalPeriodo: suma(enPeriodo), totalAtrasadas: suma(atrasadas) };
}

/** Vencida = pendiente con vencimiento antes de hoy (resaltada en la agenda aunque esté programada después). */
export const estaVencida = (c: CuentaAgenda, hoy: string) => c.estado === "pendiente" && c.vencimiento < hoy;

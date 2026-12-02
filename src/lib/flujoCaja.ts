/** F3.3.3 · flujo de caja proyectado por semana (sin dependencias de UI, con pruebas). */
import { rangoAgenda, sumarDiasISO } from "./agendaPagos";

export interface MovimientoCaja {
  tipo: "cobro" | "pago";
  fuente: string;
  fecha: string;
  vence: string;
  monto: number;
  descripcion: string;
  empresa: string | null;
}

export interface SemanaCaja {
  desde: string;
  hasta: string;
  cobros: number;
  pagos: number;
  neto: number;
  saldo: number;
  movimientos: MovimientoCaja[];
}

/**
 * Reparte los movimientos por semana (lunes a domingo) desde la semana de hoy, con saldo acumulado.
 * Lo que tenía fecha antes de hoy y sigue pendiente:
 *  - pagos atrasados: entran en la primera semana (hay que pagarlos ya);
 *  - cobros atrasados: aparte, y solo entran en la primera semana si se pide (no es seguro que lleguen).
 */
export function proyectarFlujo(
  movimientos: MovimientoCaja[],
  saldoInicial: number,
  hoy: string,
  semanas: number,
  incluirCobrosAtrasados = false
) {
  const inicio = rangoAgenda("semana", hoy).desde;
  const fin = sumarDiasISO(inicio, 7 * semanas - 1);
  const atrasados = movimientos.filter((m) => m.fecha < hoy);
  const cobrosAtrasados = atrasados.filter((m) => m.tipo === "cobro");
  const pagosAtrasados = atrasados.filter((m) => m.tipo === "pago");

  const lista: SemanaCaja[] = [];
  let saldo = saldoInicial;
  for (let i = 0; i < semanas; i++) {
    const desde = sumarDiasISO(inicio, 7 * i);
    const hasta = sumarDiasISO(desde, 6);
    const movs = movimientos.filter((m) => m.fecha >= hoy && m.fecha >= desde && m.fecha <= hasta);
    if (i === 0) movs.unshift(...pagosAtrasados, ...(incluirCobrosAtrasados ? cobrosAtrasados : []));
    const cobros = movs.filter((m) => m.tipo === "cobro").reduce((s, m) => s + m.monto, 0);
    const pagos = movs.filter((m) => m.tipo === "pago").reduce((s, m) => s + m.monto, 0);
    saldo += cobros - pagos;
    lista.push({ desde, hasta, cobros, pagos, neto: cobros - pagos, saldo, movimientos: movs });
  }
  const suma = (l: MovimientoCaja[]) => l.reduce((s, m) => s + m.monto, 0);
  const despues = movimientos.filter((m) => m.fecha > fin);
  return {
    semanas: lista,
    cobrosAtrasados: { total: suma(cobrosAtrasados), movimientos: cobrosAtrasados },
    pagosAtrasados: { total: suma(pagosAtrasados), movimientos: pagosAtrasados },
    despues: { cobros: suma(despues.filter((m) => m.tipo === "cobro")), pagos: suma(despues.filter((m) => m.tipo === "pago")) },
    /** Primera semana en la que el saldo queda negativo, si alguna. */
    primeraNegativa: lista.find((s) => s.saldo < 0) ?? null,
  };
}

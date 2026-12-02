import { rpc } from "./rpc";
import type { MovimientoCaja } from "@/lib/flujoCaja";
import type { DatosResultados } from "@/lib/estadoResultados";

/** F3.3.3 · movimientos esperados de caja y saldo en bancos. */
export const flujoCaja = () =>
  rpc<{ hoy: string; saldo_inicial: number; saldo_fecha: string | null; movimientos: MovimientoCaja[] }>("fn_flujo_caja").then((d) => ({
    hoy: d.hoy,
    saldoInicial: Number(d.saldo_inicial) || 0,
    saldoFecha: d.saldo_fecha,
    movimientos: (d.movimientos ?? []).map((m) => ({ ...m, monto: Number(m.monto) || 0 })),
  }));

export const guardarSaldoCaja = (monto: number) => rpc("fn_guardar_saldo_caja", { p_monto: monto });

/** F3.3.4 · datos del estado de resultados del periodo. */
export const datosResultados = (desde: string, hasta: string) =>
  rpc<DatosResultados>("fn_datos_resultados", { p_desde: desde, p_hasta: hasta }).then((d) => ({
    eventos: d?.eventos ?? [],
    gastos: d?.gastos ?? [],
    meta_mensual: Number(d?.meta_mensual) || 0,
  }));

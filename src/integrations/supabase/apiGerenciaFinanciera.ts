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

/** F3.4 · indicadores de gerencia guardados (los refresca el cron cada hora). */
export interface IndicadoresSemana {
  semana: string;
  hasta: string;
  calculado_at?: string;
  ventas_confirmadas: { monto: number; cotizaciones: number };
  margen_cerrados: { eventos: number; ventas: number; margen: number; pct: number | null; bajo_umbral: { evento: string; pct: number | null }[] };
  cartera_vencida: { monto: number; facturas: number; mas_de_30: number };
  uso_camiones: { horas: number; disponibles: number; pct: number | null; rutas: number; apoyos: number };
  menaje_perdido: { perdido_valor: number; perdidos: number; roto_valor: number; rotos: number };
  aprobaciones: { tipo: string; motivo: string; dias: number }[];
  eficiencia: {
    desde: string;
    hasta: string;
    costo_real_vs_teorico: { teorico: number; real: number; eventos: number };
    compras_urgencia: { cantidad: number; monto: number; por_causa: Record<string, number> };
    envios_urgentes: { cantidad: number; error_despacho: number; pedido_cliente: number; otro: number };
    horas_extra: { cobradas: number; pagadas: number };
    cambios_tardios: { cantidad: number; eventos: number; aprobados: number; rechazados: number };
    entregas: { total: number; a_tiempo: number };
    apoyo: { rutas: number; de: number; costo: number; sin_contratar: number };
  };
  alertas: string[];
}

export const indicadoresGerencia = (lunes: string, refrescar = false) =>
  rpc<{ actual: IndicadoresSemana | null; anterior: IndicadoresSemana | null }>("fn_indicadores_gerencia", {
    p_lunes: lunes,
    p_refrescar: refrescar,
  });

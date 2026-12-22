import { rpc } from "./rpc";
import type { MovimientoCaja } from "@/lib/flujoCaja";
import type { DatosResultados } from "@/lib/estadoResultados";
import type { EstadoEvento } from "@/lib/estadosEvento";
import type { RentabilidadGerencia, SenalesEvento } from "@/lib/senalesEvento";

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
    cif_pct: Number(d?.cif_pct) || 0,
    cancelaciones: d?.cancelaciones ?? [],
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

/** Panorama de gerencia (2026-12-06): series y listas del inicio de gerencia. */
export interface PanoramaGerencia {
  hoy: string;
  meses: { mes: string; vendido: number; facturado: number; cobrado: number; gastado: number }[];
  margen: { mes: string; eventos: number; ventas: number; margen: number; pct: number | null }[];
  gastos_categoria: { categoria: string; monto: number }[];
  cartera: {
    total: number;
    vencida: number;
    mas_de_30: number;
    tramos: Record<string, number>;
    deudores: { cliente: string; saldo: number; vencido: number | null; facturas: number; mora_max: number }[];
  };
  pagos: {
    vencido: number;
    n_vencido: number;
    semana: number;
    mes: number;
    total: number;
    proximos: { proveedor: string; monto: number; fecha: string | null; vencimiento: string | null; categoria: string | null; programado: boolean }[];
  };
  comercial: { abiertas: number; abiertas_monto: number; aceptadas_mes: number; aceptadas_mes_monto: number };
  eventos: { id: string; fecha: string; nombre: string; cliente: string | null; invitados: number | null; valor: number | null; estado: string }[];
}

export const panoramaGerencia = (meses = 12) => rpc<PanoramaGerencia>("fn_panorama_gerencia", { p_meses: meses });

/** Gerencia · eventos del periodo con su rentabilidad y las señales de cómo salieron. */
export interface EventoGerencia {
  id: string;
  fecha: string;
  nombre: string;
  estado: EstadoEvento;
  tipo: string | null;
  invitados: number | null;
  cliente: string | null;
  comercial: string | null;
  empresa: string | null;
  rentabilidad: RentabilidadGerencia;
  senales: SenalesEvento;
}
export const eventosGerencia = (desde: string, hasta: string) =>
  rpc<EventoGerencia[]>("fn_eventos_gerencia", { p_desde: desde, p_hasta: hasta }).then((d) => d ?? []);

/** Gerencia · todo lo de un evento. */
export interface FichaEventoGerencia {
  evento: Omit<EventoGerencia, "rentabilidad" | "senales"> & { ubicacion: string | null; cotizacion_id: string | null; hora_inicio: string | null; hora_fin: string | null };
  rentabilidad: RentabilidadGerencia;
  senales: SenalesEvento;
  menu: { nombre: string; cantidad: number; precio: number; subtotal: number; costo_porcion: number }[];
  alimentos: { insumo: string; unidad: string; necesario: number; teorico: number; comprado: number; consumido?: number; costo_compra: number; real: number }[];
  /** QA3 · `_fn_cocina_evento`. */
  cocina?: { mermas: number; mano_obra: number; minutos: number; consumido: number; producciones: number } | null;
  compras: { fecha: string; insumo: string | null; unidad: string | null; cantidad: number; costo: number; proveedor: string | null; factura: string | null; pedido: string | null }[];
  facturas_compra: { fecha: string; numero: string; proveedor: string | null; total: number }[];
  costos_manuales: { categoria: string; descripcion: string | null; proveedor: string | null; monto: number; estado_pago: string | null }[];
  urgencias: { fecha: string; descripcion: string; proveedor: string | null; monto: number; causa: string | null }[];
  envios_urgentes: { fecha: string; causa: string; estado: string; items: number }[];
  personal: {
    personas: number; ausentes: number; horas: number; horas_extra: number; pago: number; pago_extra: number; cotizado: number;
    por_rol: { rol: string; personas: number; horas: number; pago: number }[];
  };
  menaje: { pieza: string; despachado: number; rotos: number; perdidos: number; valor: number }[];
  logistica: { tramos: number; costo: number; costo_rutas: number };
  cambios: { tipo: string; estado: string; motivo: string | null; fecha: string }[];
  mermas: { fecha: string; que: string; costo: number; motivo: string | null }[];
  facturas: { numero: string; fecha: string; valor: number; abonado: number; retenido: number; saldo: number; dias_mora: number; vence: string | null }[];
}
export const fichaEventoGerencia = (id: string) => rpc<FichaEventoGerencia>("fn_ficha_evento_gerencia", { p_evento: id });

/** Gerencia · estadísticas del periodo. */
export interface StatsGerencia {
  eventos: { n: number; ventas: number; margen: number; invitados: number };
  por_tipo: { tipo: string; eventos: number; ventas: number; margen: number; invitados: number }[];
  por_comercial: { comercial: string; cotizaciones: number; aceptadas: number; cotizado: number; aceptado: number }[];
  embudo: { estado: string; n: number; monto: number }[];
  clientes: { cliente: string; facturado: number; saldo: number; facturas: number }[];
  proveedores: { proveedor: string; monto: number; facturas: number; categoria: string | null }[];
  insumos: { insumo: string; monto: number; compras: number }[];
  gastos_mes: { mes: string; categoria: string; monto: number }[];
  cocina: { mermas: number; mermas_n: number; almuerzos: number; almuerzos_n: number };
  cobro: { cartera: number; facturado_90: number; dias_cobro: number | null; retenciones: number; cobrado: number };
}
export const statsGerencia = (desde: string, hasta: string) => rpc<StatsGerencia>("fn_stats_gerencia", { p_desde: desde, p_hasta: hasta });

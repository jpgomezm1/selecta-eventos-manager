/**
 * F3.3.4 · estado de resultados de gestión. Cada evento se calcula con `calcularRentabilidad`, la misma
 * función de su panel, para que el margen del evento y el del estado de resultados cuadren.
 */
import { calcularRentabilidad, type EventoCosto } from "./rentabilidadEvento";

export interface EventoResultado {
  id: string;
  nombre: string;
  fecha: string;
  estado: string;
  tipo_evento: string;
  cliente: string;
  comercial: string;
  total_cotizado: number;
  precio_lugar: number;
  platos: { plato_id: string | null; cantidad: number; subtotal: number }[];
  personal_req: number;
  menaje_req: number;
  transporte_req: number;
  consumos: { plato_id: string | null; tipo?: string | null; cantidad: number; subtotal: number }[];
  menaje_no_despachado: number;
  /** Menaje roto o perdido cobrado (neto de exoneraciones). */
  menaje_perdido?: number;
  pagos: (number | null)[];
  costos_manuales: { categoria: string; monto: number }[];
  imprevisto_pct: number;
  compras: { teorico: number; real: number; insumos: number; insumos_con_compra: number } | null;
  transporte: { costo: number; fuente: "rutas" | "estimado" | "sin_datos" } | null;
  /** QA3 · `_fn_cocina_evento`: mermas y mano de obra medida. */
  cocina?: { mermas: number; mano_obra: number } | null;
}

/** Evento cancelado en el periodo con lo que el cliente ya había pagado (no se devuelve: política de JP). */
export interface CancelacionResultado {
  id: string;
  nombre: string;
  /** Fecha en que se canceló. */
  fecha: string;
  cliente: string;
  retenido: number;
}

export interface DatosResultados {
  eventos: EventoResultado[];
  gastos: { categoria: string; centro_costo: string; monto: number }[];
  meta_mensual: number;
  cif_pct?: number;
  cancelaciones?: CancelacionResultado[];
}

export interface FilaGrupo {
  nombre: string;
  eventos: number;
  ventas: number;
  costo: number;
  margen: number;
  pct: number | null;
}

const n = (v: unknown) => Number(v) || 0;

/** Meses (enteros o fraccionados por días) que cubre el periodo, para escalar la meta mensual. */
export function mesesDelPeriodo(desde: string, hasta: string): number {
  const a = new Date(`${desde}T12:00:00Z`);
  const b = new Date(`${hasta}T12:00:00Z`);
  let meses = 0;
  const cursor = new Date(Date.UTC(a.getUTCFullYear(), a.getUTCMonth(), 1, 12));
  while (cursor <= b) {
    const y = cursor.getUTCFullYear();
    const mo = cursor.getUTCMonth();
    const diasMes = new Date(Date.UTC(y, mo + 1, 0)).getUTCDate();
    const ini = Math.max(a.getTime(), cursor.getTime());
    const fin = Math.min(b.getTime(), Date.UTC(y, mo, diasMes, 12));
    meses += (Math.round((fin - ini) / 86_400_000) + 1) / diasMes;
    cursor.setUTCMonth(mo + 1);
  }
  return Math.round(meses * 100) / 100;
}

export function armarEstadoResultados(datos: DatosResultados, costoPorPlato: Map<string, number>, desde: string, hasta: string) {
  const porEvento = datos.eventos.map((e) => {
    const r = calcularRentabilidad({
      platos: e.platos.map((p) => ({ plato_id: p.plato_id, cantidad: n(p.cantidad), subtotal: n(p.subtotal) })),
      personal: [{ subtotal: n(e.personal_req) }],
      menaje: [{ subtotal: n(e.menaje_req) }],
      transporte: [{ subtotal: n(e.transporte_req) }],
      costoPorPlato,
      pagosPersonal: e.pagos.map((p) => ({ pago_calculado: p == null ? null : n(p) })),
      costosManuales: e.costos_manuales.map((c) => ({ categoria: c.categoria, monto: n(c.monto) }) as EventoCosto),
      imprevistoPct: n(e.imprevisto_pct),
      totalCotizado: n(e.total_cotizado),
      precioLugar: n(e.precio_lugar),
      consumosAdicionales: e.consumos.map((c) => ({ plato_id: c.plato_id, tipo: c.tipo ?? null, cantidad: n(c.cantidad), subtotal: n(c.subtotal) })),
      personalSinLiquidar: e.pagos.filter((p) => p == null).length,
      menajeNoDespachado: n(e.menaje_no_despachado),
      menajePerdido: n(e.menaje_perdido),
      costoAlimentosCompras: e.compras
        ? { teorico: n(e.compras.teorico), real: n(e.compras.real), insumos: n(e.compras.insumos), insumosConCompra: n(e.compras.insumos_con_compra) }
        : null,
      costoTransporte: e.transporte ? { costo: n(e.transporte.costo), fuente: e.transporte.fuente } : null,
      cocina: e.cocina ? { mermas: n(e.cocina.mermas), manoObra: n(e.cocina.mano_obra) } : null,
      cifPct: n(datos.cif_pct),
    });
    return { evento: e, r };
  });

  const sum = (f: (x: (typeof porEvento)[number]) => number) => porEvento.reduce((s, x) => s + f(x), 0);
  const ventas = sum((x) => x.r.ingresos.total);
  const costos = {
    alimentos: sum((x) => x.r.costos.alimentos),
    personal: sum((x) => x.r.costos.personal),
    transporte: sum((x) => x.r.costos.transporte),
    otros: sum((x) => x.r.costos.manuales),
    cocina: sum((x) => x.r.costos.manoObraCocina + x.r.costos.cif + x.r.costos.mermas),
    imprevistos: sum((x) => x.r.costos.imprevistos),
  };
  const costoDirecto = costos.alimentos + costos.cocina + costos.personal + costos.transporte + costos.otros + costos.imprevistos;
  const margenBruto = ventas - costoDirecto;

  const gastosMap = new Map<string, number>();
  for (const g of datos.gastos) gastosMap.set(g.categoria, (gastosMap.get(g.categoria) ?? 0) + n(g.monto));
  const gastosPorCategoria = [...gastosMap.entries()].map(([categoria, monto]) => ({ categoria, monto })).sort((a, b) => b.monto - a.monto);
  const gastosGenerales = gastosPorCategoria.reduce((s, g) => s + g.monto, 0);

  const agrupar = (clave: (e: EventoResultado) => string): FilaGrupo[] => {
    const m = new Map<string, FilaGrupo>();
    for (const { evento, r } of porEvento) {
      const k = clave(evento);
      const f = m.get(k) ?? { nombre: k, eventos: 0, ventas: 0, costo: 0, margen: 0, pct: null };
      f.eventos += 1;
      f.ventas += r.ingresos.total;
      f.costo += r.costos.total;
      m.set(k, f);
    }
    return [...m.values()]
      .map((f) => ({ ...f, margen: f.ventas - f.costo, pct: f.ventas > 0 ? ((f.ventas - f.costo) / f.ventas) * 100 : null }))
      .sort((a, b) => b.ventas - a.ventas);
  };

  // Lo retenido de eventos cancelados no es venta de un evento (no entra a la meta ni al margen bruto),
  // pero sí es ingreso del periodo.
  const cancelaciones = (datos.cancelaciones ?? []).map((c) => ({ ...c, retenido: n(c.retenido) })).filter((c) => c.retenido > 0);
  const ingresosCancelacion = cancelaciones.reduce((s, c) => s + c.retenido, 0);

  const meta = n(datos.meta_mensual) * mesesDelPeriodo(desde, hasta);
  return {
    ventas,
    costos,
    costoDirecto,
    margenBruto,
    margenBrutoPct: ventas > 0 ? (margenBruto / ventas) * 100 : null,
    gastosPorCategoria,
    gastosGenerales,
    cancelaciones,
    ingresosCancelacion,
    resultado: margenBruto + ingresosCancelacion - gastosGenerales,
    porTipo: agrupar((e) => e.tipo_evento),
    porCliente: agrupar((e) => e.cliente),
    porComercial: agrupar((e) => e.comercial),
    eventos: porEvento.length,
    /** Eventos con algún costo sin cargar todavía (su margen puede bajar). */
    eventosIncompletos: porEvento.filter((x) => x.r.costosFaltantes.length > 0).map((x) => x.evento.nombre),
    meta: meta > 0 ? { meta, cumplimiento: (ventas / meta) * 100 } : null,
  };
}

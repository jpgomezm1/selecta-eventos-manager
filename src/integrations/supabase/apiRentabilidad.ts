import { supabase } from "@/integrations/supabase/client";
import { rpc } from "@/integrations/supabase/rpc";
import type { EventoCosto, EstadoPagoCosto } from "@/lib/rentabilidadEvento";

/**
 * Datos crudos para calcular la rentabilidad de un evento. El cálculo vive en
 * `@/lib/rentabilidadEvento` — acá solo traemos.
 */
export interface DatosRentabilidad {
  platos: Array<{ plato_id: string; cantidad: number; subtotal: number }>;
  personal: Array<{ subtotal: number }>;
  menaje: Array<{ subtotal: number }>;
  transporte: Array<{ subtotal: number }>;
  pagosPersonal: Array<{ pago_calculado: number | null }>;
  costosManuales: EventoCosto[];
  imprevistoPct: number;
  /** `cotizaciones.total_cotizado`: lo que de verdad se le cobró al cliente. */
  totalCotizado: number;
  /** Precio del lugar, que no se copia a las tablas de requerimiento. */
  precioLugar: number;
  consumosAdicionales: Array<{ plato_id: string | null; tipo: string | null; cantidad: number; subtotal: number }>;
  menajeNoDespachado: number;
  /** Menaje roto o perdido que se cobra, neto de exoneraciones (mismo número del cierre). */
  menajePerdido: number;
  /** F2.2.8 · costo de alimentos con las compras reales del evento. */
  costoAlimentosCompras: { teorico: number; real: number; insumosConCompra: number; insumos: number } | null;
  /** F3.1.6 · costo de transporte (rutas aprobadas repartidas, o estimado de los tramos). */
  costoTransporte: { costo: number; fuente: "rutas" | "estimado" | "sin_datos"; rutas: number } | null;
  /** QA3 · mermas y mano de obra medida en cocina (fn_cocina_evento) + parámetro cif_pct. */
  cocina: { mermas: number; manoObra: number; minutos: number; consumido: number; producciones: number } | null;
  cifPct: number;
}

export async function getDatosRentabilidad(eventoId: string): Promise<DatosRentabilidad> {
  const [platos, personal, menaje, transporte, pagos, costos, evento, cargos, reporte] = await Promise.all([
    supabase
      .from("evento_requerimiento_platos")
      .select("plato_id,cantidad,subtotal")
      .eq("evento_id", eventoId),
    supabase.from("evento_requerimiento_personal").select("subtotal").eq("evento_id", eventoId),
    supabase.from("evento_requerimiento_menaje").select("subtotal").eq("evento_id", eventoId),
    supabase.from("evento_requerimiento_transporte").select("subtotal").eq("evento_id", eventoId),
    supabase.from("evento_personal").select("*").eq("evento_id", eventoId),
    supabase
      .from("evento_costos")
      .select("*")
      .eq("evento_id", eventoId)
      .order("created_at", { ascending: true }),
    // El total cotizado y el lugar viven en la cotización congelada, no en el
    // evento. Mismo join que usa getEventoRequerimiento en apiCotizador.
    supabase
      .from("eventos")
      .select(
        `imprevisto_pct,
         cotizacion_versiones (
           cotizaciones:cotizaciones!cotizacion_versiones_cotizacion_id_fkey (
             total_cotizado,
             lugar_pagado_por_cliente,
             cotizacion_lugares ( precio_referencia, es_seleccionado, orden )
           )
         )`
      )
      .eq("id", eventoId)
      .single(),
    supabase
      .from("evento_cargos_adicionales")
      // `tipo` no está en types.ts (columna posterior); se pide igual y se lee sin tipar abajo.
      .select("plato_id,tipo,cantidad,subtotal" as "plato_id,cantidad,subtotal")
      .eq("evento_id", eventoId),
    // El cierre ya calcula el menaje que no salió: la rentabilidad usa el mismo número.
    supabase.rpc("fn_reporte_facturacion_evento", { p_evento_id: eventoId }),
  ]);

  const primerError =
    platos.error ??
    personal.error ??
    menaje.error ??
    transporte.error ??
    pagos.error ??
    costos.error ??
    evento.error ??
    cargos.error ??
    reporte.error;
  if (primerError) throw primerError;

  type LugarRow = { precio_referencia?: number | null; es_seleccionado?: boolean; orden?: number };
  type EventoRow = {
    imprevisto_pct?: number | null;
    cotizacion_versiones?: {
      cotizaciones?: { total_cotizado?: number | null; lugar_pagado_por_cliente?: boolean | null; cotizacion_lugares?: LugarRow[] };
    };
  };
  const cot = (evento.data as EventoRow | null)?.cotizacion_versiones?.cotizaciones;
  const lugares = cot?.cotizacion_lugares ?? [];
  // Mismo criterio que el cotizador: el marcado, y si ninguno lo está, el primero.
  const lugarSel =
    lugares.find((l) => l.es_seleccionado) ??
    [...lugares].sort((a, b) => (a.orden ?? 0) - (b.orden ?? 0))[0] ??
    null;

  const compras = await rpc<{ costo_teorico: number; costo_real: number; insumos: number; insumos_con_compra: number }[]>(
    "fn_costo_alimentos_evento",
    { p_evento_id: eventoId }
  ).catch(() => null);
  const cc = compras?.[0];
  const transp = await rpc<{ costo: number; fuente: "rutas" | "estimado" | "sin_datos"; rutas: number }>("fn_costo_transporte_evento", {
    p_evento_id: eventoId,
  }).catch(() => null);

  const coc = await rpc<{ mermas: number; mano_obra: number; minutos: number; consumido: number; producciones: number; cif_pct: number }>(
    "fn_cocina_evento",
    { p_evento: eventoId }
  ).catch(() => null);

  return {
    cocina: coc
      ? { mermas: Number(coc.mermas) || 0, manoObra: Number(coc.mano_obra) || 0, minutos: Number(coc.minutos) || 0, consumido: Number(coc.consumido) || 0, producciones: Number(coc.producciones) || 0 }
      : null,
    cifPct: Number(coc?.cif_pct) || 0,
    costoTransporte: transp ? { costo: Number(transp.costo) || 0, fuente: transp.fuente, rutas: Number(transp.rutas) || 0 } : null,
    costoAlimentosCompras: cc
      ? { teorico: Number(cc.costo_teorico), real: Number(cc.costo_real), insumos: Number(cc.insumos), insumosConCompra: Number(cc.insumos_con_compra) }
      : null,
    totalCotizado: Number(cot?.total_cotizado ?? 0),
    // Si el cliente paga el lugar directamente, no es ingreso de Selecta.
    precioLugar: cot?.lugar_pagado_por_cliente ? 0 : Number(lugarSel?.precio_referencia ?? 0),
    platos: (platos.data ?? []).map((p) => ({
      plato_id: p.plato_id,
      cantidad: Number(p.cantidad),
      subtotal: Number(p.subtotal),
    })),
    personal: (personal.data ?? []).map((p) => ({ subtotal: Number(p.subtotal) })),
    menaje: (menaje.data ?? []).map((m) => ({ subtotal: Number(m.subtotal) })),
    transporte: (transporte.data ?? []).map((t) => ({ subtotal: Number(t.subtotal) })),
    // Los ausentes no tienen pago: no cuentan como personal sin liquidar (E7).
    pagosPersonal: (pagos.data ?? []).filter((p) => !(p as { ausente?: boolean }).ausente).map((p) => ({
      pago_calculado: p.pago_calculado === null ? null : Number(p.pago_calculado),
    })),
    costosManuales: (costos.data ?? []).map((c) => ({
      id: c.id,
      evento_id: c.evento_id,
      categoria: c.categoria,
      descripcion: c.descripcion,
      proveedor: c.proveedor,
      monto: Number(c.monto),
      estado_pago: c.estado_pago as EstadoPagoCosto,
    })),
    imprevistoPct: Number(evento.data?.imprevisto_pct ?? 0),
    menajePerdido: Number(((reporte.data ?? {}) as { menaje_perdido?: number }).menaje_perdido ?? 0),
    menajeNoDespachado: Number(
      ((reporte.data ?? {}) as { menaje_no_despachado?: number }).menaje_no_despachado ?? 0
    ),
    consumosAdicionales: (cargos.data ?? []).map((c) => ({
      plato_id: c.plato_id ?? null,
      tipo: (c as { tipo?: string | null }).tipo ?? null,
      cantidad: Number(c.cantidad),
      subtotal: Number(c.subtotal),
    })),
  };
}

export async function createCostoEvento(input: {
  evento_id: string;
  categoria: string;
  descripcion: string | null;
  proveedor: string | null;
  monto: number;
  estado_pago: EstadoPagoCosto;
}): Promise<void> {
  const { error } = await supabase.from("evento_costos").insert(input);
  if (error) throw error;
}

export async function updateCostoEvento(
  id: string,
  updates: Partial<{
    categoria: string;
    descripcion: string | null;
    proveedor: string | null;
    monto: number;
    estado_pago: EstadoPagoCosto;
  }>
): Promise<void> {
  const { error } = await supabase
    .from("evento_costos")
    .update({ ...updates, updated_at: new Date().toISOString() })
    .eq("id", id);
  if (error) throw error;
}

export async function deleteCostoEvento(id: string): Promise<void> {
  const { error } = await supabase.from("evento_costos").delete().eq("id", id);
  if (error) throw error;
}

export async function setImprevistoPct(eventoId: string, pct: number): Promise<void> {
  const { error } = await supabase
    .from("eventos")
    .update({ imprevisto_pct: pct })
    .eq("id", eventoId);
  if (error) throw error;
}

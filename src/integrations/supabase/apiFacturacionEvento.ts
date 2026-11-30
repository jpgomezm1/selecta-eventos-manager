import { supabase } from "@/integrations/supabase/client";

/**
 * Reporte para facturar un evento.
 *
 * Es lo que pidió el cliente: "el reporte que se necesita para emitir la
 * factura del evento". Junta lo cotizado con lo que se rompió o no volvió de
 * bodega, valorizado a costo de reposición.
 *
 * Todo lo arma `fn_reporte_facturacion_evento` en una sola pasada de SQL. No se
 * calcula nada acá a propósito: el total del reporte tiene que ser la suma de
 * sus renglones, y si el front suma por su cuenta terminan divergiendo el día
 * que alguien toque uno de los dos.
 */

export interface RenglonMenajePerdido {
  menaje_id: string;
  nombre: string;
  categoria: string | null;
  unidad: string | null;
  despachado: number;
  devuelto: number;
  /** Se rompió. */
  merma: number;
  /** No volvió y tampoco se reportó como roto. */
  faltante: number;
  costo_reposicion: number;
  valor_perdido: number;
  /** F1.3.10 · no cobro aprobado (unidades) y su valor; pendiente de aprobación. */
  exonerado: number;
  valor_exonerado: number;
  exoneracion_pendiente: number;
  motivo_exoneracion: string | null;
  /** Lo que registraron los conteos en sitio y en bodega. */
  evidencia: EvidenciaConteo[];
  causas: string | null;
  notas: string | null;
}

export interface EvidenciaConteo {
  tipo: "sitio" | "bodega";
  contado_nombre: string;
  contado_at: string;
  buenos: number;
  rotos: number;
  perdidos: number;
  nota: string | null;
  foto_path: string | null;
}

export type MenajeFacturacion = RenglonMenajePerdido;

export interface EstadoReporte {
  hubo_despacho: boolean;
  hubo_devolucion: boolean;
  /** Hay unidades perdidas de artículos sin costo de reposición: el total miente por defecto. */
  sin_costo_reposicion: boolean;
  ya_facturado: boolean;
}

export interface CargoEnReporte {
  id: string;
  concepto: string;
  cantidad: number;
  precio_unitario: number;
  subtotal: number;
  ocurrido_at: string;
  notas: string | null;
}

/** F1.5.1 · prefactura: IVA según el modo de la cotización, anticipos y saldo. */
export interface Prefactura {
  modo_iva: string;
  iva_pct: number;
  subtotal: number;
  iva: number;
  total: number;
  anticipos: number;
  saldo: number;
  lista: boolean;
  estado_evento: string | null;
}

export interface ReporteFacturacion {
  evento: {
    id: string;
    nombre: string;
    fecha: string;
    ubicacion: string;
    estado_liquidacion: string;
  } | null;
  cliente: { nombre: string | null; documento: string | null } | null;
  cotizado: number;
  /** Alquiler del menaje cotizado que no salió de bodega (se resta). Solo tras el despacho. */
  menaje_no_despachado: number;
  menaje_no_despachado_items: { nombre: string; no_despachado: number; valor: number }[];
  menaje_perdido: number;
  prefactura: Prefactura | null;
  /** F1.3.10 · lo que se aprobó no cobrar. */
  menaje_exonerado: number;
  /** Lo que se consumió de más durante el evento. */
  consumos_adicionales: number;
  total_a_facturar: number;
  menaje: RenglonMenajePerdido[];
  cargos: CargoEnReporte[];
  estado: EstadoReporte;
}

function num(v: unknown): number {
  const n = Number(v);
  return Number.isFinite(n) ? n : 0;
}

export async function getReporteFacturacion(eventoId: string): Promise<ReporteFacturacion> {
  const { data, error } = await supabase.rpc("fn_reporte_facturacion_evento", {
    p_evento_id: eventoId,
  });
  if (error) throw error;

  const raw = (data ?? {}) as Record<string, unknown>;
  const est = (raw.estado ?? {}) as Record<string, unknown>;

  return {
    evento: (raw.evento ?? null) as ReporteFacturacion["evento"],
    cliente: (raw.cliente ?? null) as ReporteFacturacion["cliente"],
    cotizado: num(raw.cotizado),
    menaje_no_despachado: num(raw.menaje_no_despachado),
    menaje_no_despachado_items: ((raw.menaje_no_despachado_items ?? []) as Record<string, unknown>[]).map((m) => ({
      nombre: String(m.nombre),
      no_despachado: num(m.no_despachado),
      valor: num(m.valor),
    })),
    menaje_perdido: num(raw.menaje_perdido),
    prefactura: raw.prefactura
      ? (() => {
          const p = raw.prefactura as Record<string, unknown>;
          return {
            modo_iva: String(p.modo_iva ?? "sumado_indicado"),
            iva_pct: num(p.iva_pct),
            subtotal: num(p.subtotal),
            iva: num(p.iva),
            total: num(p.total),
            anticipos: num(p.anticipos),
            saldo: num(p.saldo),
            lista: Boolean(p.lista),
            estado_evento: (p.estado_evento as string) ?? null,
          };
        })()
      : null,
    menaje_exonerado: num(raw.menaje_exonerado),
    consumos_adicionales: num(raw.consumos_adicionales),
    total_a_facturar: num(raw.total_a_facturar),
    menaje: ((raw.menaje ?? []) as Record<string, unknown>[]).map((m) => ({
      menaje_id: String(m.menaje_id),
      nombre: String(m.nombre),
      categoria: (m.categoria as string) ?? null,
      unidad: (m.unidad as string) ?? null,
      despachado: num(m.despachado),
      devuelto: num(m.devuelto),
      merma: num(m.merma),
      faltante: num(m.faltante),
      costo_reposicion: num(m.costo_reposicion),
      valor_perdido: num(m.valor_perdido),
      exonerado: num(m.exonerado),
      valor_exonerado: num(m.valor_exonerado),
      exoneracion_pendiente: num(m.exoneracion_pendiente),
      motivo_exoneracion: (m.motivo_exoneracion as string) ?? null,
      evidencia: ((m.evidencia ?? []) as EvidenciaConteo[]).map((e) => ({
        ...e,
        buenos: num(e.buenos),
        rotos: num(e.rotos),
        perdidos: num(e.perdidos),
      })),
      causas: (m.causas as string) ?? null,
      notas: (m.notas as string) ?? null,
    })),
    cargos: ((raw.cargos ?? []) as Record<string, unknown>[]).map((c) => ({
      id: String(c.id),
      concepto: String(c.concepto),
      cantidad: num(c.cantidad),
      precio_unitario: num(c.precio_unitario),
      subtotal: num(c.subtotal),
      ocurrido_at: String(c.ocurrido_at),
      notas: (c.notas as string) ?? null,
    })),
    estado: {
      hubo_despacho: Boolean(est.hubo_despacho),
      hubo_devolucion: Boolean(est.hubo_devolucion),
      sin_costo_reposicion: Boolean(est.sin_costo_reposicion),
      ya_facturado: Boolean(est.ya_facturado),
    },
  };
}

/** F1.3.10 · pedir no cobrar un faltante (va a aprobación). */
export async function solicitarNoCobrar(eventoId: string, menajeId: string, cantidad: number, motivo: string) {
  const { error } = await supabase.rpc("fn_solicitar_no_cobrar", {
    p_evento_id: eventoId,
    p_menaje_id: menajeId,
    p_cantidad: cantidad,
    p_motivo: motivo,
  });
  if (error) throw error;
}

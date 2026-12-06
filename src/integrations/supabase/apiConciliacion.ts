import { supabase } from "@/integrations/supabase/client";
import { rpc } from "@/integrations/supabase/rpc";
import type { MovimientoExtracto } from "@/lib/extractoBancario";

/**
 * Conciliación bancaria (migración 20261206001000). Tablas nuevas sin tipar (convención de types.ts):
 * se leen con este cliente y se escriben por RPC, salvo las cuentas (RLS admin/finanzas).
 */
const db = supabase as unknown as {
  from: (t: string) => {
    select: (c: string) => {
      eq: (k: string, v: string) => {
        gte: (k: string, v: string) => { lte: (k: string, v: string) => { order: (k: string, o: { ascending: boolean }) => PromiseLike<{ data: unknown[] | null; error: { message: string } | null }> } };
      };
      order: (k: string) => PromiseLike<{ data: unknown[] | null; error: { message: string } | null }>;
    };
    insert: (v: Record<string, unknown>) => { select: (c: string) => { single: () => PromiseLike<{ data: unknown; error: { message: string } | null }> } };
  };
};

export interface CuentaBancaria {
  id: string;
  empresa_emisora_id: string;
  banco: string;
  numero: string;
  nombre: string | null;
  activo: boolean;
}

export type ClaseMovimiento = "cobro" | "pago_proveedor" | "nomina" | "gmf" | "intereses" | "comision" | "traslado" | "otro";

export const CLASE_LABEL: Record<ClaseMovimiento, string> = {
  cobro: "Pago de cliente",
  pago_proveedor: "Pago a proveedor",
  nomina: "Nómina",
  gmf: "4x1000",
  intereses: "Intereses",
  comision: "Comisión del banco",
  traslado: "Traslado entre cuentas",
  otro: "Otro",
};

export interface MovimientoBanco {
  id: string;
  cuenta_id: string;
  fecha: string;
  valor: number;
  codigo: string | null;
  descripcion: string;
  estado: "pendiente" | "conciliado";
  clase: ClaseMovimiento | null;
  abono_ids: string[];
  cxp_ids: string[];
  liquidacion_id: string | null;
  registro_pago_ids: string[];
  recaudo_ids?: string[];
  notas: string | null;
}

export interface Candidato {
  tipo: "pago" | "factura" | "cxp" | "liquidacion" | "registro";
  ids: string[];
  fecha: string;
  valor: number;
  etiqueta: string;
  exacto: boolean;
  puntaje: number;
  /** Pagos de cliente: el grupo del pago (incluye el saldo a favor o recaudo que dejó). */
  pago_grupo?: string | null;
}

export interface SinBanco {
  tipo: "pago" | "liquidacion" | "cxp" | "recaudo";
  ids: string[];
  fecha: string;
  valor: number;
  etiqueta: string;
}

export async function listarCuentas(): Promise<CuentaBancaria[]> {
  const { data, error } = await db.from("cuentas_bancarias").select("*").order("numero");
  if (error) throw error;
  return (data ?? []) as CuentaBancaria[];
}

export async function crearCuenta(c: { empresa_emisora_id: string; numero: string; nombre: string | null; banco: string }): Promise<CuentaBancaria> {
  const { data, error } = await db.from("cuentas_bancarias").insert(c).select("*").single();
  if (error) throw error;
  return data as CuentaBancaria;
}

export async function listarMovimientos(cuentaId: string, desde: string, hasta: string): Promise<MovimientoBanco[]> {
  const { data, error } = await db
    .from("banco_movimientos")
    .select("id, cuenta_id, fecha, valor, codigo, descripcion, estado, clase, abono_ids, cxp_ids, liquidacion_id, registro_pago_ids, notas")
    .eq("cuenta_id", cuentaId)
    .gte("fecha", desde)
    .lte("fecha", hasta)
    .order("fecha", { ascending: false });
  if (error) throw error;
  return ((data ?? []) as MovimientoBanco[]).map((m) => ({ ...m, valor: Number(m.valor) }));
}

export const importarExtracto = (cuentaId: string, filas: MovimientoExtracto[]) =>
  rpc<{ filas: number; nuevos: number; repetidos: number; cargos_banco: number }>("fn_importar_extracto", { p_cuenta: cuentaId, p_filas: filas });

export const sugerencias = (cuentaId: string, desde: string, hasta: string) =>
  rpc<{ movimiento_id: string; candidatos: Candidato[] }[]>("fn_conciliacion_sugerencias", { p_cuenta: cuentaId, p_desde: desde, p_hasta: hasta }).then((d) => {
    const m = new Map<string, Candidato[]>();
    for (const r of d ?? [])
      m.set(r.movimiento_id, (r.candidatos ?? []).map((c) => ({ ...c, valor: Number(c.valor), puntaje: Number(c.puntaje) })));
    return m;
  });

export interface ConciliarInput {
  movimiento_id: string;
  clase?: ClaseMovimiento;
  abono_ids?: string[];
  pago_grupo?: string;
  cxp_ids?: string[];
  /** B2 · pagos a proveedores (filas de cxp_pagos). */
  cxp_pago_ids?: string[];
  liquidacion_id?: string;
  registro_pago_ids?: string[];
  notas?: string;
}

export const conciliar = (p: ConciliarInput) => rpc<void>("fn_conciliar_movimiento", { p });

/** Concilia con el candidato elegido. */
export const conciliarCon = (movimientoId: string, c: Candidato) =>
  conciliar({
    movimiento_id: movimientoId,
    pago_grupo: c.tipo === "pago" && c.pago_grupo ? c.pago_grupo : undefined,
    abono_ids: c.tipo === "pago" && !c.pago_grupo ? c.ids : undefined,
    cxp_pago_ids: c.tipo === "cxp" ? c.ids : undefined,
    liquidacion_id: c.tipo === "liquidacion" ? c.ids[0] : undefined,
    registro_pago_ids: c.tipo === "registro" ? c.ids : undefined,
  });

export const desconciliar = (id: string) => rpc<void>("fn_desconciliar_movimiento", { p_mov: id });

export const conciliarAutomatico = (cuentaId: string, desde: string, hasta: string) =>
  rpc<number>("fn_conciliar_automatico", { p_cuenta: cuentaId, p_desde: desde, p_hasta: hasta });

export const sinBanco = (cuentaId: string, desde: string, hasta: string) =>
  rpc<SinBanco[]>("fn_conciliacion_sin_banco", { p_cuenta: cuentaId, p_desde: desde, p_hasta: hasta }).then((d) =>
    (d ?? []).map((r) => ({ ...r, valor: Number(r.valor) }))
  );

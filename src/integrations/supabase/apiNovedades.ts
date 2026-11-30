import { supabase } from "./client";

/** F1.4.5 · compras de emergencia y F1.4.6 · incidentes del evento. */
export type CausaCompra = "error_despacho" | "calculo_corto" | "pedido_cliente";
export type CausaIncidente = "cliente" | "personal" | "proveedor" | "transporte" | "bodega" | "cocina" | "clima" | "otro";
export type Gravedad = "baja" | "media" | "alta";

export const CAUSA_COMPRA: Record<CausaCompra, string> = {
  error_despacho: "Error de despacho",
  calculo_corto: "Cálculo corto",
  pedido_cliente: "Pedido del cliente (se le cobra)",
};
export const CAUSA_INCIDENTE: Record<CausaIncidente, string> = {
  cliente: "Cliente",
  personal: "Personal",
  proveedor: "Proveedor",
  transporte: "Transporte",
  bodega: "Bodega",
  cocina: "Cocina",
  clima: "Clima",
  otro: "Otro",
};

export interface CompraEmergencia {
  id: string;
  descripcion: string;
  proveedor: string | null;
  monto: number;
  causa: CausaCompra;
  pagado_por: string;
  pago_empresa: boolean;
  reembolso_estado: "pendiente" | "pagado" | "no_aplica";
  foto_path: string | null;
  created_at: string;
}

export interface Incidente {
  id: string;
  descripcion: string;
  causa: CausaIncidente;
  responsable: string | null;
  gravedad: Gravedad;
  foto_path: string | null;
  created_at: string;
}

export async function listComprasEmergencia(eventoId: string): Promise<CompraEmergencia[]> {
  const { data, error } = await supabase
    .from("evento_compras_emergencia")
    .select("id, descripcion, proveedor, monto, causa, pagado_por, pago_empresa, reembolso_estado, foto_path, created_at")
    .eq("evento_id", eventoId)
    .order("created_at", { ascending: false });
  if (error) throw error;
  return ((data ?? []) as CompraEmergencia[]).map((c) => ({ ...c, monto: Number(c.monto) }));
}

export async function listIncidentes(eventoId: string): Promise<Incidente[]> {
  const { data, error } = await supabase
    .from("evento_incidentes")
    .select("id, descripcion, causa, responsable, gravedad, foto_path, created_at")
    .eq("evento_id", eventoId)
    .order("created_at", { ascending: false });
  if (error) throw error;
  return (data ?? []) as Incidente[];
}

/** Sube una foto (ya comprimida a data URL) a eventos/evento/<id>/… */
export async function subirFotoEvento(eventoId: string, dataUrl: string): Promise<string> {
  const ruta = `evento/${eventoId}/${crypto.randomUUID()}.jpg`;
  const blob = await (await fetch(dataUrl)).blob();
  const { error } = await supabase.storage.from("eventos").upload(ruta, blob, { contentType: "image/jpeg" });
  if (error) throw error;
  return ruta;
}

export async function urlFotoEvento(ruta: string): Promise<string | null> {
  const { data, error } = await supabase.storage.from("eventos").createSignedUrl(ruta, 600);
  return error ? null : data.signedUrl;
}

export async function registrarCompraEmergencia(p: {
  eventoId: string;
  descripcion: string;
  monto: number;
  causa: CausaCompra;
  pagadoPor: string;
  pagoEmpresa: boolean;
  proveedor?: string;
  fotoPath?: string | null;
}) {
  const { error } = await supabase.rpc("fn_registrar_compra_emergencia", {
    p_evento_id: p.eventoId,
    p_descripcion: p.descripcion,
    p_monto: p.monto,
    p_causa: p.causa,
    p_pagado_por: p.pagadoPor,
    p_pago_empresa: p.pagoEmpresa,
    p_proveedor: p.proveedor ?? null,
    p_foto_path: p.fotoPath ?? null,
  });
  if (error) throw error;
}

export async function marcarReembolso(id: string) {
  const { error } = await supabase.rpc("fn_marcar_reembolso", { p_id: id });
  if (error) throw error;
}

export async function registrarIncidente(p: {
  eventoId: string;
  descripcion: string;
  causa: CausaIncidente;
  responsable?: string;
  gravedad: Gravedad;
  fotoPath?: string | null;
}) {
  const { error } = await supabase.rpc("fn_registrar_incidente", {
    p_evento_id: p.eventoId,
    p_descripcion: p.descripcion,
    p_causa: p.causa,
    p_responsable: p.responsable ?? null,
    p_gravedad: p.gravedad,
    p_foto_path: p.fotoPath ?? null,
  });
  if (error) throw error;
}

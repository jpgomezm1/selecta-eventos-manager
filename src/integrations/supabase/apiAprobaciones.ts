import { supabase } from "./client";
import type { Json } from "./types";

/* ── Parámetros (F0.4.1) ─────────────────────────────────────────────── */
export type Parametro = {
  id: string;
  clave: string;
  valor: Json;
  valor_por_defecto: Json;
  area: string;
  descripcion: string;
  unidad: string | null;
  alcance: string;
  alcance_id: string | null;
  updated_at: string;
  actualizado_por: string | null;
};

export async function listParametros(): Promise<Parametro[]> {
  const { data, error } = await supabase
    .from("parametros")
    .select("id, clave, valor, valor_por_defecto, area, descripcion, unidad, alcance, alcance_id, updated_at, actualizado_por")
    .order("area")
    .order("clave");
  if (error) throw error;
  return (data ?? []) as Parametro[];
}

export async function actualizarParametro(id: string, valor: Json): Promise<void> {
  const { error } = await supabase.from("parametros").update({ valor }).eq("id", id);
  if (error) throw error;
}

/* ── Aprobaciones (F0.4.3–F0.4.5) ─────────────────────────────────────── */
export type TipoAprobacion =
  | "condiciones_pago"
  | "levantar_bloqueo_despacho"
  | "credito_sobre_cupo"
  | "descuento"
  | "cambio_tardio"
  | "override_total"
  | "no_cobrar_faltante"
  | "pausar_cobranza"
  | "cambio_emisora"
  | "reprogramar"
  | "aprobar_vencida";

export const TIPO_APROBACION_LABEL: Record<TipoAprobacion, string> = {
  condiciones_pago: "Condiciones de pago especiales",
  levantar_bloqueo_despacho: "Despachar sin el pago completo",
  credito_sobre_cupo: "Crédito sobre el cupo",
  descuento: "Descuento o precio bajo lista",
  cambio_tardio: "Cambio después del congelamiento",
  override_total: "Precio especial (total manual)",
  no_cobrar_faltante: "No cobrar un faltante",
  pausar_cobranza: "Pausar la cobranza",
  cambio_emisora: "Cambio de empresa que factura",
  reprogramar: "Cambiar la fecha de un evento congelado",
  aprobar_vencida: "Aprobar una cotización vencida",
};

export type Aprobacion = {
  id: string;
  tipo: TipoAprobacion;
  entidad: string;
  entidad_id: string;
  payload: Record<string, unknown>;
  motivo: string;
  impacto: Record<string, unknown>;
  estado: "pendiente" | "aprobada" | "rechazada" | "vencida";
  solicitado_por: string | null;
  solicitado_at: string;
  resuelto_por: string | null;
  resuelto_at: string | null;
  comentario: string | null;
  /** Recorrido #89 · de qué evento es (cuando la entidad es un evento). */
  evento?: { nombre: string; fecha: string } | null;
};

export async function listAprobaciones(): Promise<Aprobacion[]> {
  const { data, error } = await supabase
    .from("aprobaciones")
    .select("*")
    .order("solicitado_at", { ascending: false })
    .limit(200);
  if (error) throw error;
  const lista = (data ?? []) as unknown as Aprobacion[];
  const ids = [...new Set(lista.filter((a) => a.entidad === "evento").map((a) => a.entidad_id))];
  if (ids.length === 0) return lista;
  const { data: evs } = await supabase.from("eventos").select("id, nombre_evento, fecha_evento").in("id", ids);
  const porId = new Map((evs ?? []).map((e) => [e.id as string, { nombre: e.nombre_evento as string, fecha: e.fecha_evento as string }]));
  return lista.map((a) => ({ ...a, evento: a.entidad === "evento" ? porId.get(a.entidad_id) ?? null : null }));
}

export async function aprobacionesDe(entidad: string, entidadId: string): Promise<Aprobacion[]> {
  const { data, error } = await supabase
    .from("aprobaciones")
    .select("*")
    .eq("entidad", entidad)
    .eq("entidad_id", entidadId)
    .order("solicitado_at", { ascending: false });
  if (error) throw error;
  return (data ?? []) as unknown as Aprobacion[];
}

export async function solicitarAprobacion(input: {
  tipo: TipoAprobacion;
  entidad: string;
  entidadId: string;
  motivo: string;
  payload?: Record<string, unknown>;
  impacto?: Record<string, unknown>;
}): Promise<string> {
  const { data, error } = await supabase.rpc("fn_solicitar_aprobacion", {
    p_tipo: input.tipo,
    p_entidad: input.entidad,
    p_entidad_id: input.entidadId,
    p_motivo: input.motivo,
    p_payload: (input.payload ?? {}) as Json,
    p_impacto: (input.impacto ?? {}) as Json,
  });
  if (error) throw error;
  return data as string;
}

export async function resolverAprobacion(id: string, decision: "aprobada" | "rechazada", comentario?: string) {
  const { error } = await supabase.rpc("fn_resolver_aprobacion", {
    p_id: id,
    p_decision: decision,
    p_comentario: comentario?.trim() || undefined,
  });
  if (error) throw error;
}

export async function soyAprobador(): Promise<boolean> {
  const { data, error } = await supabase.rpc("has_permiso", { _permiso: "aprobador" });
  if (error) throw error;
  return !!data;
}

/* ── Notificaciones (F0.4.6, en la app) ───────────────────────────────── */
export type Notificacion = {
  id: string;
  titulo: string;
  cuerpo: string | null;
  enlace: string | null;
  leida_at: string | null;
  created_at: string;
};

export async function listNotificaciones(): Promise<Notificacion[]> {
  const { data, error } = await supabase
    .from("notificaciones")
    .select("id, titulo, cuerpo, enlace, leida_at, created_at")
    .order("created_at", { ascending: false })
    .limit(30);
  if (error) throw error;
  return data ?? [];
}

export async function marcarNotificacionesLeidas(ids: string[]): Promise<void> {
  if (ids.length === 0) return;
  const { error } = await supabase
    .from("notificaciones")
    .update({ leida_at: new Date().toISOString() })
    .in("id", ids);
  if (error) throw error;
}

export async function contarAprobacionesPendientes(): Promise<number> {
  const { count, error } = await supabase
    .from("aprobaciones")
    .select("id", { count: "exact", head: true })
    .eq("estado", "pendiente");
  if (error) throw error;
  return count ?? 0;
}

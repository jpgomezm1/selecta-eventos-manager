import { rpc } from "./rpc";
import { supabase } from "./client";

/** F1.3.4 · solicitudes a bodega y F1.3.5 · alistamiento. */
export type EstadoSolicitud = "pendiente" | "en_alistamiento" | "lista" | "despachada" | "cancelada";

export interface SolicitudBodega {
  id: string;
  evento_id: string;
  nombre_evento: string;
  fecha_evento: string;
  fecha_salida: string;
  estado: EstadoSolicitud;
  con_faltantes: boolean;
  items: number;
  unidades: number;
  embalajes: number;
  volumen_m3: number;
  peso_kg: number;
}

export interface ItemAlistamiento {
  menaje_id: string;
  nombre: string;
  tipo_bodega: string;
  ubicacion: string | null;
  unidad: string;
  cantidad_pedida: number;
  embalaje: string | null;
  unidades_por_embalaje: number | null;
  embalajes: number;
  cantidad_alistada: number | null;
  nota: string | null;
  stock_total: number;
  /** Unidades que llegan directo de otro evento: no se alistan en bodega (ya descontadas de cantidad_pedida). */
  directo: number;
}

export const ESTADO_SOLICITUD: Record<EstadoSolicitud, string> = {
  pendiente: "Pendiente",
  en_alistamiento: "En alistamiento",
  lista: "Lista",
  despachada: "Despachada",
  cancelada: "Cancelada",
};

export async function bandejaBodega(): Promise<SolicitudBodega[]> {
  const { data, error } = await supabase.rpc("fn_bandeja_bodega");
  if (error) throw error;
  return ((data ?? []) as unknown as SolicitudBodega[]).map((s) => ({
    ...s,
    volumen_m3: Number(s.volumen_m3),
    peso_kg: Number(s.peso_kg),
  }));
}

export async function solicitudBodega(id: string): Promise<SolicitudBodega | null> {
  return (await bandejaBodega()).find((s) => s.id === id) ?? null;
}

export async function alistamientoDetalle(solicitudId: string): Promise<ItemAlistamiento[]> {
  const { data, error } = await supabase.rpc("fn_alistamiento_detalle", { p_solicitud_id: solicitudId });
  if (error) throw error;
  return (data ?? []) as unknown as ItemAlistamiento[];
}

export async function guardarAlistamiento(solicitudId: string, menajeId: string, cantidad: number, nota?: string) {
  const { error } = await supabase.rpc("fn_guardar_alistamiento", {
    p_solicitud_id: solicitudId,
    p_menaje_id: menajeId,
    p_cantidad: cantidad,
    p_nota: nota ?? null,
  });
  if (error) throw error;
}

export async function marcarSolicitudLista(solicitudId: string): Promise<{ faltantes: string | null }> {
  const { data, error } = await supabase.rpc("fn_marcar_solicitud_lista", { p_solicitud_id: solicitudId });
  if (error) throw error;
  return data as unknown as { faltantes: string | null };
}

/** F1.3.6 · remisión de salida. */
export interface Remision {
  id: string;
  numero: string;
  created_at: string;
  entrega_nombre: string;
  recibe_nombre: string;
  recibe_documento: string;
  placa: string | null;
  firma_entrega: string;
  firma_recibe: string;
  foto_path: string | null;
  observaciones: string | null;
  items: Array<{ menaje_id: string; cantidad_pedida: number; cantidad: number; nota: string | null; nombre: string; unidad: string }>;
}

export async function remisionDeSolicitud(solicitudId: string): Promise<Remision | null> {
  const { data, error } = await supabase
    .from("bodega_remisiones")
    .select(
      "id, numero, created_at, entrega_nombre, recibe_nombre, recibe_documento, placa, firma_entrega, firma_recibe, foto_path, observaciones, bodega_remision_items(menaje_id, cantidad_pedida, cantidad, nota, menaje_catalogo(nombre, unidad))"
    )
    .eq("solicitud_id", solicitudId)
    .maybeSingle();
  if (error) throw error;
  if (!data) return null;
  type ItemRaw = { menaje_id: string; cantidad_pedida: number; cantidad: number; nota: string | null; menaje_catalogo: { nombre: string; unidad: string } | null };
  const { bodega_remision_items, ...rest } = data as unknown as Omit<Remision, "items"> & { bodega_remision_items: ItemRaw[] };
  return {
    ...rest,
    items: (bodega_remision_items ?? [])
      .map((i) => ({ ...i, nombre: i.menaje_catalogo?.nombre ?? "", unidad: i.menaje_catalogo?.unidad ?? "unidad" }))
      .sort((a, b) => a.nombre.localeCompare(b.nombre, "es")),
  };
}

export async function subirFotoRemision(solicitudId: string, archivo: File): Promise<string> {
  const ext = (archivo.name.split(".").pop() || "jpg").toLowerCase();
  const ruta = `${solicitudId}/${crypto.randomUUID()}.${ext}`;
  const { error } = await supabase.storage.from("remisiones").upload(ruta, archivo, { contentType: archivo.type });
  if (error) throw error;
  return ruta;
}

export async function urlFotoRemision(ruta: string): Promise<string | null> {
  const { data, error } = await supabase.storage.from("remisiones").createSignedUrl(ruta, 600);
  if (error) return null;
  return data.signedUrl;
}

export async function emitirRemision(p: {
  solicitudId: string;
  items: Array<{ menaje_id: string; cantidad: number; nota?: string | null }>;
  entregaNombre: string;
  recibeNombre: string;
  recibeDocumento: string;
  placa: string;
  firmaEntrega?: string | null;
  firmaRecibe?: string | null;
  fotoPath?: string | null;
  observaciones?: string;
}): Promise<{ id: string; numero: string }> {
  const { data, error } = await supabase.rpc("fn_emitir_remision", {
    p_solicitud_id: p.solicitudId,
    p_items: p.items as unknown as import("./types").Json,
    p_entrega_nombre: p.entregaNombre,
    p_recibe_nombre: p.recibeNombre,
    p_recibe_documento: p.recibeDocumento,
    p_placa: p.placa,
    p_firma_entrega: p.firmaEntrega ?? "",
    p_firma_recibe: p.firmaRecibe ?? "",
    p_foto_path: p.fotoPath ?? null,
    p_observaciones: p.observaciones ?? null,
  });
  if (error) throw error;
  return data as unknown as { id: string; numero: string };
}

/** Solicitud a bodega del evento (si tiene), para llevar el despacho a la remisión. */
export async function solicitudDeEvento(eventoId: string): Promise<{ id: string; estado: EstadoSolicitud } | null> {
  const { data, error } = await supabase
    .from("bodega_solicitudes")
    .select("id, estado")
    .eq("evento_id", eventoId)
    .neq("estado", "cancelada")
    .maybeSingle();
  if (error) throw error;
  return (data as { id: string; estado: EstadoSolicitud } | null) ?? null;
}

/* ---------- Recorrido R8 · bodega de menaje ---------- */

/** #66 · guarda lo alistado y da de baja lo roto o perdido (sale del inventario). */
export const alistarConBajas = (solicitudId: string, menajeId: string, cantidad: number, bajas: number, causa: "roto" | "perdido" | "otro", nota?: string | null) =>
  rpc("fn_alistar_con_bajas", { p_solicitud_id: solicitudId, p_menaje_id: menajeId, p_cantidad: cantidad, p_bajas: bajas, p_causa: causa, p_nota: nota ?? null });

export interface FaltanteReserva {
  menaje_id: string;
  nombre: string;
  faltan: number;
  sustitutos: { menaje_id: string; nombre: string; libre: number; parecido: number }[];
}
/** #65 · lo que no alcanzó al reservar, con sustitutos libres esas fechas. */
export const faltantesSolicitud = (solicitudId: string) =>
  rpc<FaltanteReserva[]>("fn_faltantes_solicitud", { p_solicitud_id: solicitudId }).then((d) => d ?? []);
export const agregarSustituto = (eventoId: string, original: string, sustituto: string, cantidad: number) =>
  rpc("fn_agregar_sustituto_menaje", { p_evento_id: eventoId, p_original: original, p_sustituto: sustituto, p_cantidad: cantidad });

/** Devolución en bloque: un conteo de bodega por remisión, todos en una transacción. */
export const conteoBodegaBloque = (conteos: { remision_id: string; items: { menaje_id: string; buenos: number; rotos: number }[] }[], contadoNombre: string, observaciones?: string) =>
  rpc<{ remision_id: string; faltantes: string | null }[]>("fn_conteo_bodega_bloque", { p_conteos: conteos, p_contado_nombre: contadoNombre, p_observaciones: observaciones ?? null });

export interface RemisionPorDevolver {
  remision_id: string;
  numero: string;
  evento_id: string;
  nombre_evento: string;
  fecha_evento: string;
  unidades: number;
}
export const remisionesPorDevolver = () => rpc<RemisionPorDevolver[]>("fn_remisiones_por_devolver").then((d) => d ?? []);

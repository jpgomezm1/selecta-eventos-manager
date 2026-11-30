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

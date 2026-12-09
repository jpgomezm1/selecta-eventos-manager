import { supabase } from "./client";
import { rpc } from "./rpc";

/** F1.4 · vista del encargado del evento. */
export interface EventoDelDia {
  id: string;
  nombre: string;
  fecha: string;
  estado: string;
  hora_montaje: string | null;
  hora_inicio: string | null;
  hora_fin: string | null;
  invitados: number | null;
  ubicacion: string | null;
  encargado_id: string | null;
  lugar: {
    nombre: string;
    direccion: string | null;
    ciudad: string | null;
    lat: number | null;
    lng: number | null;
    notas_logistica: string | null;
    /** {desde, hasta} en HH:MM (F2.4.3); null = sin restricción. */
    horario_cargue: string | { desde: string; hasta: string } | null;
    acceso_camion: boolean | null;
  } | null;
  cliente: { nombre: string; telefono: string | null } | null;
  contacto: { nombre: string; telefono: string | null; cargo: string | null } | null;
  comercial: { nombre: string | null; telefono: string | null } | null;
  remision: { id: string; numero: string; recibida: boolean; contada: boolean } | null;
}

export async function misEventos(fecha?: string, todos = false): Promise<EventoDelDia[]> {
  const { data, error } = await supabase.rpc("fn_mis_eventos", { p_fecha: fecha ?? null, p_todos: todos });
  if (error) throw error;
  return (data ?? []) as unknown as EventoDelDia[];
}

export async function asignarEncargado(eventoId: string, userId: string | null) {
  const { error } = await supabase.rpc("fn_asignar_encargado", { p_evento_id: eventoId, p_user_id: userId });
  if (error) throw error;
}

/** F1.3.11 · envíos urgentes pendientes (lo que no llegó al evento). */
export interface EnvioUrgente {
  id: string;
  evento_id: string;
  nombre_evento: string;
  fecha_evento: string;
  ubicacion: string | null;
  /** libre: lo que hay en bodega para la fecha del evento (recorrido #94). */
  items: Array<{ menaje_id: string; nombre: string; cantidad: number; no_llego: number; llego_roto: number; libre?: number }>;
  causa: string;
  estado: string;
  created_at: string;
}

export async function enviosUrgentes(): Promise<EnvioUrgente[]> {
  const { data, error } = await supabase.rpc("fn_envios_urgentes");
  if (error) throw error;
  return (data ?? []) as unknown as EnvioUrgente[];
}

export async function marcarEnvioUrgente(id: string, estado: "enviado" | "cancelado") {
  const { error } = await supabase.rpc("fn_marcar_envio_urgente", { p_id: id, p_estado: estado });
  if (error) throw error;
}

/** Enlace al mapa: coordenadas si las hay, si no la dirección. */
export function enlaceMapa(e: EventoDelDia): string | null {
  const l = e.lugar;
  if (l?.lat != null && l?.lng != null) return `https://www.google.com/maps/search/?api=1&query=${l.lat},${l.lng}`;
  const q = [l?.direccion, l?.ciudad].filter(Boolean).join(", ") || e.ubicacion;
  return q ? `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(q)}` : null;
}

/** El encargado pide a bodega lo que falta en el evento (el menaje no se cuenta en el lugar). */
export type CausaEnvio = "error_despacho" | "pedido_cliente" | "otro";

export async function pedirEnvioUrgente(eventoId: string, items: Array<{ menaje_id: string; cantidad: number }>, causa: CausaEnvio) {
  await rpc("fn_pedir_envio_urgente", { p_evento_id: eventoId, p_items: items, p_causa: causa });
}

/** B7 · despacha el envío urgente con remisión complementaria firmada; con cobro crea los cargos al cliente. */
export const despacharEnvioUrgente = (p: {
  id: string;
  items: { menaje_id: string; cantidad: number }[];
  entregaNombre: string;
  recibeNombre: string;
  recibeDocumento: string;
  placa: string;
  firmaEntrega?: string | null;
  firmaRecibe?: string | null;
  observaciones: string;
  cobrar: boolean;
}) =>
  rpc<{ id: string; numero: string; cargos: number; transporte: number | null }>("fn_despachar_envio_urgente", {
    p_id: p.id,
    p_items: p.items,
    p_entrega_nombre: p.entregaNombre,
    p_recibe_nombre: p.recibeNombre,
    p_recibe_documento: p.recibeDocumento,
    p_placa: p.placa,
    p_firma_entrega: p.firmaEntrega ?? "",
    p_firma_recibe: p.firmaRecibe ?? "",
    p_observaciones: p.observaciones,
    p_cobrar: p.cobrar,
  });

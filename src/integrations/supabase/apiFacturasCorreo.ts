import { supabase } from "./client";

/** F1.5.2 · facturas electrónicas recibidas por correo · F1.5.3 · evento sugerido. */
export interface DatosFacturaCorreo {
  tipo?: string;
  numero?: string | null;
  cufe?: string | null;
  fecha?: string | null;
  vencimiento?: string | null;
  emisor_nit?: string | null;
  emisor_nombre?: string | null;
  cliente_nit?: string | null;
  cliente_nombre?: string | null;
  base?: number | null;
  impuestos?: number | null;
  total?: number | null;
}

export interface FacturaCorreo {
  id: string;
  remitente: string | null;
  asunto: string | null;
  recibido_at: string;
  archivo_nombre: string | null;
  datos: DatosFacturaCorreo;
  estado: "creada" | "por_revisar" | "duplicada" | "descartada";
  motivo: string | null;
  factura_id: string | null;
  evento_sugerido_id: string | null;
  evento_confirmado: boolean;
  evento?: { id: string; nombre_evento: string; fecha_evento: string; estado: string } | null;
}

export async function listFacturasCorreo(): Promise<FacturaCorreo[]> {
  const { data, error } = await supabase
    .from("facturas_correo")
    .select("id, remitente, asunto, recibido_at, archivo_nombre, datos, estado, motivo, factura_id, evento_sugerido_id, evento_confirmado")
    .order("recibido_at", { ascending: false })
    .limit(100);
  if (error) throw error;
  const filas = (data ?? []) as unknown as FacturaCorreo[];
  const ids = [...new Set(filas.map((f) => f.evento_sugerido_id).filter(Boolean))] as string[];
  if (ids.length) {
    const { data: evs } = await supabase.from("eventos").select("id, nombre_evento, fecha_evento, estado").in("id", ids);
    const mapa = new Map((evs ?? []).map((e) => [e.id, e]));
    filas.forEach((f) => (f.evento = f.evento_sugerido_id ? (mapa.get(f.evento_sugerido_id) as FacturaCorreo["evento"]) ?? null : null));
  }
  return filas;
}

export async function resolverFacturaCorreo(id: string, emisoraId: string, clienteId: string | null, crearCliente: boolean) {
  const { data, error } = await supabase.rpc("fn_resolver_factura_correo", {
    p_id: id,
    p_emisora: emisoraId,
    p_cliente: clienteId,
    p_crear_cliente: crearCliente,
  });
  if (error) throw error;
  return data as unknown as string;
}

export async function confirmarEventoFactura(id: string, eventoId: string) {
  const { error } = await supabase.rpc("fn_confirmar_evento_factura", { p_id: id, p_evento_id: eventoId });
  if (error) throw error;
}

export async function descartarFacturaCorreo(id: string, motivo: string) {
  const { error } = await supabase.rpc("fn_descartar_factura_correo", { p_id: id, p_motivo: motivo });
  if (error) throw error;
}

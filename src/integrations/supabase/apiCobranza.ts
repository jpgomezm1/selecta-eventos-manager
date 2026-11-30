import { supabase } from "./client";
import { rpc } from "./rpc";

/** F1.6 · cobranza: bandeja de correos, pausas, compromisos y plantillas. */
export type EstadoCorreoCobranza = "borrador" | "sin_correo" | "aprobado" | "enviado" | "descartado" | "error";

export interface CorreoCobranza {
  id: string;
  factura_id: string;
  paso: number;
  para: string | null;
  cc: string[];
  asunto: string;
  cuerpo: string;
  estado: EstadoCorreoCobranza;
  error: string | null;
  thread_id: string | null;
  enviado_at: string | null;
  created_at: string;
  factura?: { numero: string; cliente_id: string; cliente_nombre?: string | null } | null;
  respuestas?: number;
}

export interface PausaCobranza {
  id: string;
  cliente_id: string | null;
  factura_id: string | null;
  hasta: string | null;
  motivo: string;
  origen: "aprobacion" | "compromiso";
  created_at: string;
  clientes?: { nombre: string } | null;
  facturas_venta?: { numero: string } | null;
}

export interface PlantillaCobranza {
  id: string;
  empresa_emisora_id: string | null;
  paso: number;
  asunto: string;
  cuerpo: string;
  copia_aprobadoras: boolean;
  activo: boolean;
}

export const etiquetaPaso = (p: number) => (p < 0 ? `${Math.abs(p)} días antes` : p === 0 ? "el día" : `${p} días después`);

export async function listCorreosCobranza(): Promise<CorreoCobranza[]> {
  const { data, error } = await supabase
    .from("cobranza_correos")
    .select("id, factura_id, paso, para, cc, asunto, cuerpo, estado, error, thread_id, enviado_at, created_at, factura:facturas_venta(numero, cliente_id)")
    .order("created_at", { ascending: false })
    .limit(300);
  if (error) throw error;
  const filas = (data ?? []) as unknown as CorreoCobranza[];
  // Nombre del cliente en consulta aparte (sin anidar facturas → clientes).
  const idsCli = [...new Set(filas.map((f) => f.factura?.cliente_id).filter(Boolean))] as string[];
  if (idsCli.length) {
    const { data: cls } = await supabase.from("clientes").select("id, nombre").in("id", idsCli);
    const nom = new Map((cls ?? []).map((c) => [c.id, c.nombre]));
    filas.forEach((f) => f.factura && (f.factura.cliente_nombre = nom.get(f.factura.cliente_id) ?? null));
  }
  const hilos = filas.map((f) => f.thread_id).filter(Boolean) as string[];
  if (hilos.length) {
    const { data: sop } = await supabase.from("soportes_pago").select("thread_id, message_id").in("thread_id", hilos);
    const cuenta = new Map<string, number>();
    (sop ?? []).forEach((s) => cuenta.set(s.thread_id as string, (cuenta.get(s.thread_id as string) ?? 0) + 1));
    // El primer mensaje del hilo es el nuestro (llega al buzón como copia): las respuestas son los demás.
    filas.forEach((f) => (f.respuestas = f.thread_id ? Math.max(0, (cuenta.get(f.thread_id) ?? 0) - (f.para === "selecta@agentmail.to" ? 1 : 0)) : 0));
  }
  return filas;
}

export async function revisarCorreo(id: string, accion: "aprobar" | "descartar", cambios?: { para?: string; asunto?: string; cuerpo?: string }) {
  await rpc("fn_revisar_cobranza", {
    p_id: id,
    p_accion: accion,
    p_para: cambios?.para ?? null,
    p_asunto: cambios?.asunto ?? null,
    p_cuerpo: cambios?.cuerpo ?? null,
  });
}

export async function generarCobranzaAhora(): Promise<number> {
  return Number((await rpc<number>("fn_generar_cobranza_manual")) ?? 0);
}

export async function registrarCompromiso(facturaId: string, fecha: string, nota: string) {
  await rpc("fn_registrar_compromiso_pago", { p_factura_id: facturaId, p_fecha: fecha, p_nota: nota });
}

export async function solicitarPausa(clienteId: string | null, facturaId: string | null, hasta: string | null, motivo: string) {
  await rpc("fn_solicitar_pausa_cobranza", {
    p_cliente_id: clienteId,
    p_factura_id: facturaId,
    p_hasta: hasta,
    p_motivo: motivo,
  });
}

export async function listPausas(): Promise<PausaCobranza[]> {
  const { data, error } = await supabase
    .from("cobranza_pausas")
    .select("id, cliente_id, factura_id, hasta, motivo, origen, created_at, facturas_venta(numero)")
    .eq("activa", true)
    .order("created_at", { ascending: false });
  if (error) throw error;
  const hoy = new Date().toISOString().slice(0, 10);
  const filas = ((data ?? []) as unknown as PausaCobranza[]).filter((p) => !p.hasta || p.hasta >= hoy);
  const ids = [...new Set(filas.map((p) => p.cliente_id).filter(Boolean))] as string[];
  if (ids.length) {
    const { data: cls } = await supabase.from("clientes").select("id, nombre").in("id", ids);
    const nom = new Map((cls ?? []).map((c) => [c.id, c.nombre]));
    filas.forEach((p) => p.cliente_id && (p.clientes = { nombre: nom.get(p.cliente_id) ?? "Cliente" }));
  }
  return filas;
}

export async function levantarPausa(id: string) {
  await rpc("fn_levantar_pausa_cobranza", { p_id: id });
}

export async function listPlantillas(): Promise<PlantillaCobranza[]> {
  const { data, error } = await supabase.from("cobranza_plantillas").select("*").order("paso");
  if (error) throw error;
  return (data ?? []) as PlantillaCobranza[];
}

export async function guardarPlantilla(id: string, patch: Partial<Pick<PlantillaCobranza, "asunto" | "cuerpo" | "activo" | "copia_aprobadoras">>) {
  const { error } = await supabase.from("cobranza_plantillas").update({ ...patch, updated_at: new Date().toISOString() }).eq("id", id);
  if (error) throw error;
}

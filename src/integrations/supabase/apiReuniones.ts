import { FunctionsHttpError } from "@supabase/supabase-js";
import { supabase } from "./client";

/** Reuniones con el cliente (cliente_reuniones): transcript + resumen de la IA (edge function resumir-reunion). */
export interface ResumenReunion {
  resumen: string;
  pedido?: {
    tipo_evento?: string | null;
    fecha?: string | null;
    invitados?: string | number | null;
    lugar?: string | null;
    presupuesto?: string | null;
    horario?: string | null;
    menu?: string[];
    restricciones?: string[];
    servicios?: string[];
  };
  pendientes?: string[];
  sugerencias?: string[];
}

export interface Reunion {
  id: string;
  cliente_id: string;
  cotizacion_id: string | null;
  fecha: string;
  titulo: string;
  texto: string;
  resumen: ResumenReunion | null;
  resumen_error: string | null;
  created_at: string;
}

// Tabla nueva: sin tipar (convención del repo, no se agrega a types.ts).
type Respuesta<T> = PromiseLike<{ data: T | null; error: { message: string } | null }>;
const db = supabase as unknown as {
  from: (t: string) => {
    select: (c: string) => { eq: (k: string, v: string) => { order: (c: string, o: { ascending: boolean }) => Respuesta<Reunion[]> } };
    insert: (fila: Record<string, unknown>) => { select: (c: string) => { single: () => Respuesta<Reunion> } };
    delete: () => { eq: (k: string, v: string) => Respuesta<null> };
  };
};

export async function reunionesDeCliente(clienteId: string): Promise<Reunion[]> {
  const { data, error } = await db
    .from("cliente_reuniones")
    .select("id, cliente_id, cotizacion_id, fecha, titulo, texto, resumen, resumen_error, created_at")
    .eq("cliente_id", clienteId)
    .order("fecha", { ascending: false });
  if (error) throw error;
  return data ?? [];
}

export async function crearReunion(r: { clienteId: string; cotizacionId?: string | null; fecha: string; titulo: string; texto: string }): Promise<Reunion> {
  const { data, error } = await db
    .from("cliente_reuniones")
    .insert({ cliente_id: r.clienteId, cotizacion_id: r.cotizacionId ?? null, fecha: r.fecha, titulo: r.titulo.trim(), texto: r.texto.trim() })
    .select("id, cliente_id, cotizacion_id, fecha, titulo, texto, resumen, resumen_error, created_at")
    .single();
  if (error) throw error;
  return data!;
}

export async function borrarReunion(id: string): Promise<void> {
  const { error } = await db.from("cliente_reuniones").delete().eq("id", id);
  if (error) throw error;
}

export async function resumirReunion(id: string): Promise<ResumenReunion> {
  const { data, error } = await supabase.functions.invoke("resumir-reunion", { body: { reunion_id: id } });
  if (error) {
    // El servidor manda un mensaje en español en { error }.
    if (error instanceof FunctionsHttpError) {
      const cuerpo = await error.context.json().catch(() => null);
      throw new Error(cuerpo?.error ?? "No se pudo resumir la reunión.");
    }
    throw error;
  }
  return (data as { resumen: ResumenReunion }).resumen;
}

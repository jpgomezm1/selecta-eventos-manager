import { supabase } from "./client";
import { rpc } from "./rpc";

/** F1.4.7 · acta digital de cierre. */
export interface ResumenActa {
  evento: { nombre: string; fecha: string; invitados: number | null; ubicacion: string | null; cliente: string | null };
  consumos: Array<{ concepto: string; cantidad: number; precio: number; subtotal: number }>;
  total_consumos: number;
  faltantes: Array<{ nombre: string; rotos: number; perdidos: number; costo_reposicion: number | null; valor: number }>;
  menaje_contado: boolean;
  incidentes: Array<{ descripcion: string; gravedad: string }>;
}

export type ResultadoEvento = "bien" | "con_novedades" | "con_problemas";

export const RESULTADO_LABEL: Record<ResultadoEvento, string> = {
  bien: "Salió bien",
  con_novedades: "Con novedades",
  con_problemas: "Con problemas",
};

/** Reporte del encargado (antes "acta de cierre"). Las actas viejas traen firma del cliente; las nuevas no. */
export interface Acta {
  id: string;
  resumen: ResumenActa;
  observaciones: string | null;
  resultado: ResultadoEvento | null;
  comentario_cliente: string | null;
  cliente_nombre: string | null;
  cliente_documento: string | null;
  firma_cliente: string | null;
  encargado_nombre: string;
  created_at: string;
}

const n = (v: unknown) => (Number.isFinite(Number(v)) ? Number(v) : 0);

function normalizar(r: ResumenActa): ResumenActa {
  return {
    ...r,
    total_consumos: n(r.total_consumos),
    consumos: (r.consumos ?? []).map((c) => ({ ...c, cantidad: n(c.cantidad), precio: n(c.precio), subtotal: n(c.subtotal) })),
    faltantes: (r.faltantes ?? []).map((f) => ({ ...f, rotos: n(f.rotos), perdidos: n(f.perdidos), valor: n(f.valor) })),
    incidentes: r.incidentes ?? [],
  };
}

export async function resumenActa(eventoId: string): Promise<ResumenActa | null> {
  const { data, error } = await supabase.rpc("fn_resumen_acta", { p_evento_id: eventoId });
  if (error) throw error;
  return data ? normalizar(data as unknown as ResumenActa) : null;
}

export async function actaDeEvento(eventoId: string): Promise<Acta | null> {
  const { data, error } = await supabase
    .from("evento_actas")
    // resultado y comentario_cliente no están en types.ts (columnas posteriores).
    .select("id, resumen, observaciones, resultado, comentario_cliente, cliente_nombre, cliente_documento, firma_cliente, encargado_nombre, created_at" as "id, resumen, observaciones, cliente_nombre, cliente_documento, firma_cliente, encargado_nombre, created_at")
    .eq("evento_id", eventoId)
    .maybeSingle();
  if (error) throw error;
  if (!data) return null;
  const a = data as unknown as Acta;
  return { ...a, resumen: normalizar(a.resumen) };
}

/** Reporte del encargado: cómo salió el evento, novedades y el comentario del cliente, sin firma. */
export async function enviarReporte(p: {
  eventoId: string;
  resultado: ResultadoEvento;
  observaciones: string;
  comentarioCliente: string;
}) {
  await rpc("fn_reporte_encargado", {
    p_evento_id: p.eventoId,
    p_resultado: p.resultado,
    p_observaciones: p.observaciones || null,
    p_comentario_cliente: p.comentarioCliente || null,
  });
}

/** Acta firmada por el cliente (flujo anterior). Se deja por compatibilidad. */
export async function firmarActa(p: {
  eventoId: string;
  clienteNombre: string;
  clienteDocumento: string;
  firma: string;
  encargadoNombre: string;
  observaciones: string;
}) {
  const { error } = await supabase.rpc("fn_firmar_acta", {
    p_evento_id: p.eventoId,
    p_cliente_nombre: p.clienteNombre,
    p_cliente_documento: p.clienteDocumento || null,
    p_firma: p.firma,
    p_encargado_nombre: p.encargadoNombre,
    p_observaciones: p.observaciones || null,
  });
  if (error) throw error;
}

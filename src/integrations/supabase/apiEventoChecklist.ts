import { rpc } from "@/integrations/supabase/rpc";
import type { ChecklistData } from "@/lib/eventoChecklist";

/**
 * QA2 #33 · el avance sale de fn_checklist_eventos (permisos de dueña): antes se leía
 * cada tabla con los permisos del rol y Personal/Finanzas veían otro avance que Logística.
 */
type FilaChecklist = {
  evento_id: string;
  personal_asignado: number;
  personal_requerido: number;
  menaje_reserva: { estado: string; faltantes: unknown[] | null } | null;
  transporte_orden: { estado: string } | null;
  fecha_evento: string | null;
  estado_liquidacion: string | null;
  estado: string | null;
  facturacion_definida: boolean;
  menaje_despachado: boolean;
  tramos_total: number;
  tramos_programados: number;
};

const aChecklist = (f: FilaChecklist, compras: { estado: string } | null): ChecklistData => ({
  personalAsignadoCount: Number(f.personal_asignado) || 0,
  personalRequeridoCount: Number(f.personal_requerido) || 0,
  ordenCompra: compras,
  menajeReserva: f.menaje_reserva ? { estado: f.menaje_reserva.estado, faltantes: f.menaje_reserva.faltantes ?? null } : null,
  transporteOrden: f.transporte_orden,
  fechaEvento: f.fecha_evento ?? "",
  estadoLiquidacion: f.estado_liquidacion ?? "pendiente",
  estadoEvento: f.estado ?? "",
  tramos: { total: Number(f.tramos_total) || 0, programados: Number(f.tramos_programados) || 0 },
  menajeDespachado: !!f.menaje_despachado,
  facturacionDefinida: !!f.facturacion_definida,
});

/** Batch fetch checklist data for multiple events (for list view) */
export async function fetchChecklistDataBatch(eventoIds: string[]): Promise<Record<string, ChecklistData>> {
  if (eventoIds.length === 0) return {};
  const [filas, compras] = await Promise.all([
    rpc<FilaChecklist[]>("fn_checklist_eventos", { p_eventos: eventoIds }),
    rpc<{ evento_id: string; estado: string }[]>("fn_estado_compras_eventos", { p_eventos: eventoIds }),
  ]);
  const result: Record<string, ChecklistData> = {};
  for (const f of filas ?? []) {
    const c = (compras ?? []).find((r) => r.evento_id === f.evento_id);
    result[f.evento_id] = aChecklist(f, c ? { estado: c.estado } : null);
  }
  return result;
}

export async function fetchChecklistData(eventoId: string): Promise<ChecklistData> {
  const r = await fetchChecklistDataBatch([eventoId]);
  const d = r[eventoId];
  if (!d) throw new Error("El evento no existe");
  return d;
}

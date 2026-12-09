import { supabase } from "@/integrations/supabase/client";
import { rpc } from "@/integrations/supabase/rpc";
import type { ChecklistData } from "@/lib/eventoChecklist";

type FilaTramo = { evento_id: string; estado: string };
// evento_tramos no está en types.ts (convención: tablas nuevas sin tipar).
const sinTipar = supabase as unknown as {
  from: (t: string) => { select: (c: string) => { in: (k: string, v: string[]) => PromiseLike<{ data: FilaTramo[] | null }> } };
};
const tramosDe = (ids: string[]) => sinTipar.from("evento_tramos").select("evento_id, estado").in("evento_id", ids);
const resumenTramos = (filas: FilaTramo[] | null, eid: string) => {
  const t = (filas ?? []).filter((f) => f.evento_id === eid && f.estado !== "cancelado");
  return { total: t.length, programados: t.filter((f) => f.estado === "programado" || f.estado === "realizado").length };
};

export async function fetchChecklistData(eventoId: string): Promise<ChecklistData> {
  const [
    { count: personalAsignadoCount },
    { data: reqPersonal },
    { data: ordenCompra },
    { data: menajeReserva },
    { data: transporteOrden },
    { data: evento },
    { data: movSalida },
    { data: tramos },
  ] = await Promise.all([
    supabase
      .from("evento_personal")
      .select("*", { count: "exact", head: true })
      .eq("evento_id", eventoId),
    supabase
      .from("evento_requerimiento_personal")
      .select("cantidad")
      .eq("evento_id", eventoId),
    rpc<{ evento_id: string; estado: string }[]>("fn_estado_compras_eventos", { p_eventos: [eventoId] }).then((d) => ({ data: d?.[0] ?? null })),
    supabase
      .from("menaje_reservas")
      .select("estado, faltantes" as "estado")
      .eq("evento_id", eventoId)
      .order("created_at", { ascending: false })
      .limit(1)
      .maybeSingle(),
    supabase
      .from("transporte_ordenes")
      .select("estado")
      .eq("evento_id", eventoId)
      .order("created_at", { ascending: false })
      .limit(1)
      .maybeSingle(),
    supabase
      .from("eventos")
      // facturacion_definida_en no está en types.ts: columna nueva sin tipar.
      .select("fecha_evento, estado_liquidacion, estado, facturacion_definida_en" as "fecha_evento, estado_liquidacion, estado")
      .eq("id", eventoId)
      .single(),
    supabase
      .from("menaje_movimientos")
      .select("id")
      .eq("evento_id", eventoId)
      .eq("tipo", "salida")
      .limit(1)
      .maybeSingle(),
    tramosDe([eventoId]),
  ]);

  const personalRequeridoCount = (reqPersonal ?? []).reduce(
    (acc: number, r) => acc + (r.cantidad ?? 0),
    0
  );

  return {
    personalAsignadoCount: personalAsignadoCount ?? 0,
    personalRequeridoCount,
    ordenCompra: ordenCompra as { estado: string } | null,
    menajeReserva: menajeReserva as { estado: string; faltantes?: unknown[] | null } | null,
    transporteOrden: transporteOrden as { estado: string } | null,
    fechaEvento: (evento as { fecha_evento?: string } | null)?.fecha_evento ?? "",
    estadoLiquidacion: (evento as { estado_liquidacion?: string } | null)?.estado_liquidacion ?? "pendiente",
    estadoEvento: (evento as { estado?: string } | null)?.estado ?? "",
    tramos: resumenTramos(tramos, eventoId),
    menajeDespachado: !!movSalida,
    facturacionDefinida: !!(evento as { facturacion_definida_en?: string | null } | null)?.facturacion_definida_en,
  };
}

/** Batch fetch checklist data for multiple events (for list view) */
export async function fetchChecklistDataBatch(
  eventoIds: string[]
): Promise<Record<string, ChecklistData>> {
  if (eventoIds.length === 0) return {};

  const [
    { data: personalCounts },
    { data: reqPersonal },
    { data: ordenes },
    { data: reservas },
    { data: transportes },
    { data: eventos },
    { data: movsSalida },
    { data: tramos },
  ] = await Promise.all([
    supabase
      .from("evento_personal")
      .select("evento_id")
      .in("evento_id", eventoIds),
    supabase
      .from("evento_requerimiento_personal")
      .select("evento_id, cantidad")
      .in("evento_id", eventoIds),
    rpc<{ evento_id: string; estado: string }[]>("fn_estado_compras_eventos", { p_eventos: eventoIds }).then((d) => ({ data: d ?? [] })),
    supabase
      .from("menaje_reservas")
      .select("evento_id, estado, faltantes" as "evento_id, estado")
      .in("evento_id", eventoIds),
    supabase
      .from("transporte_ordenes")
      .select("evento_id, estado")
      .in("evento_id", eventoIds),
    supabase
      .from("eventos")
      .select("id, fecha_evento, estado_liquidacion, estado, facturacion_definida_en" as "id, fecha_evento, estado_liquidacion, estado")
      .in("id", eventoIds),
    supabase
      .from("menaje_movimientos")
      .select("evento_id")
      .in("evento_id", eventoIds)
      .eq("tipo", "salida"),
    tramosDe(eventoIds),
  ]);

  const result: Record<string, ChecklistData> = {};

  for (const eid of eventoIds) {
    const pCount = (personalCounts ?? []).filter((r) => r.evento_id === eid).length;
    const reqP = (reqPersonal ?? [])
      .filter((r) => r.evento_id === eid)
      .reduce((acc: number, r) => acc + (r.cantidad ?? 0), 0);
    const orden = (ordenes ?? []).find((r) => r.evento_id === eid) ?? null;
    const reserva = (reservas ?? []).find((r) => r.evento_id === eid) ?? null;
    const transporte = (transportes ?? []).find((r) => r.evento_id === eid) ?? null;
    const ev = (eventos ?? []).find((r) => r.id === eid);

    result[eid] = {
      personalAsignadoCount: pCount,
      personalRequeridoCount: reqP,
      ordenCompra: orden ? { estado: orden.estado } : null,
      menajeReserva: reserva ? { estado: reserva.estado, faltantes: (reserva as { faltantes?: unknown[] | null }).faltantes ?? null } : null,
      transporteOrden: transporte ? { estado: transporte.estado } : null,
      fechaEvento: ev?.fecha_evento ?? "",
      estadoLiquidacion: ev?.estado_liquidacion ?? "pendiente",
      estadoEvento: ev?.estado ?? "",
      tramos: resumenTramos(tramos, eid),
      menajeDespachado: (movsSalida ?? []).some((m) => m.evento_id === eid),
      facturacionDefinida: !!(ev as { facturacion_definida_en?: string | null } | undefined)?.facturacion_definida_en,
    };
  }

  return result;
}

export interface ChecklistItem {
  key: string;
  label: string;
  completed: boolean;
  tab?: string; // tab to navigate to when clicked
}

export interface ChecklistResult {
  items: ChecklistItem[];
  completedCount: number;
  totalCount: number;
  percent: number;
}

import type { FaltantePorRol } from "./cargosPersonal";

export interface ChecklistData {
  personalAsignadoCount: number;
  personalRequeridoCount: number;
  /** Roles con menos personas asignadas que las cotizadas (F0.2.19). */
  personalFaltante?: FaltantePorRol[];
  ordenCompra: { estado: string } | null;
  /** faltantes: lo que no alcanzó a reservarse (recorrido #23). */
  menajeReserva: { estado: string; faltantes?: unknown[] | null } | null;
  transporteOrden: { estado: string } | null;
  fechaEvento: string;
  estadoLiquidacion: string;
  /** Estado del evento (tentativo, confirmado, congelado, en_ejecucion, cerrado, facturado, pagado…). */
  estadoEvento?: string;
  /** Tramos de transporte del sistema nuevo (evento_tramos), sin los cancelados. */
  tramos?: { total: number; programados: number };
  menajeDespachado: boolean;
  /** Finanzas ya definió con qué empresa se factura (2026-12-03). Sin dato = no se muestra la tarea. */
  facturacionDefinida?: boolean;
}

const EJECUTADO = ["cerrado", "cerrado_operativo", "facturado", "pagado"];

export function computeChecklist(data: ChecklistData): ChecklistResult {
  const items: ChecklistItem[] = [
    ...(data.facturacionDefinida === undefined
      ? []
      : [
          {
            key: "facturacion_definida",
            label: "Facturación definida (Finanzas)",
            completed: data.facturacionDefinida,
            tab: "financiero",
          },
        ]),
    {
      key: "personal_asignado",
      label:
        data.personalFaltante && data.personalFaltante.length > 0
          ? `Personal asignado · falta ${data.personalFaltante
              .map((f) => `${f.requerido - f.asignado} ${f.rol}`)
              .join(", ")}`
          : "Personal asignado",
      completed:
        data.personalRequeridoCount > 0
          ? data.personalAsignadoCount >= data.personalRequeridoCount &&
            (data.personalFaltante ?? []).length === 0
          : data.personalAsignadoCount > 0,
      tab: "personal",
    },
    {
      key: "orden_compra_generada",
      label: "Solicitud de compra generada",
      completed: !!data.ordenCompra && data.ordenCompra.estado !== "cancelada",
      tab: "compras",
    },
    {
      key: "orden_compra_completada",
      label:
        data.ordenCompra?.estado === "pendiente" || data.ordenCompra?.estado === "en_compra"
          ? "Compras realizadas · hay solicitudes por comprar"
          : "Compras realizadas",
      completed: data.ordenCompra?.estado === "atendida" || data.ordenCompra?.estado === "comprada",
      tab: "compras",
    },
    {
      key: "menaje_confirmado",
      label:
        (data.menajeReserva?.faltantes?.length ?? 0) > 0
          ? `Menaje confirmado · faltan ${data.menajeReserva!.faltantes!.length} artículos`
          : "Menaje confirmado",
      completed:
        (data.menajeReserva?.estado === "confirmado" && !(data.menajeReserva.faltantes?.length ?? 0)) ||
        data.menajeReserva?.estado === "devuelto",
      tab: "menaje",
    },
    {
      key: "transporte_programado",
      label: "Transporte programado",
      // El plan de camiones (tramos programados en Logística) manda; la orden vieja queda de respaldo.
      completed:
        (data.tramos?.total ?? 0) > 0
          ? data.tramos!.programados === data.tramos!.total
          : data.transporteOrden?.estado === "programado" || data.transporteOrden?.estado === "finalizado",
      tab: "transporte",
    },
    {
      key: "menaje_despachado",
      label: "Menaje despachado",
      completed: data.menajeDespachado,
      tab: "menaje",
    },
    {
      key: "evento_ejecutado",
      label: "Evento ejecutado",
      completed: EJECUTADO.includes(data.estadoEvento ?? "") || (!!data.fechaEvento && new Date(data.fechaEvento + "T23:59:59") < new Date()),
      tab: "requerimientos",
    },
    {
      key: "menaje_devuelto",
      label: "Menaje devuelto",
      completed: data.menajeReserva?.estado === "devuelto",
      tab: "menaje",
    },
    {
      key: "personal_liquidado",
      label: "Personal liquidado",
      completed: data.estadoLiquidacion === "liquidado",
      tab: "financiero",
    },
  ];

  const completedCount = items.filter((i) => i.completed).length;
  return {
    items,
    completedCount,
    totalCount: items.length,
    percent: Math.round((completedCount / items.length) * 100),
  };
}

/** Tareas que deberían estar hechas antes de cada etapa (QA2 #15). */
const PREVIAS: Record<"en_ejecucion" | "cerrado_operativo", string[]> = {
  en_ejecucion: ["facturacion_definida", "personal_asignado", "orden_compra_completada", "menaje_confirmado", "transporte_programado", "menaje_despachado"],
  cerrado_operativo: ["menaje_devuelto"],
};

/**
 * Confirmación al iniciar o cerrar el evento: dice qué falta y si todavía no es el día (QA2 #15).
 * `fechaEvento` e `hoy` en yyyy-MM-dd.
 */
export function avisoCambioEtapa(
  nuevo: "en_ejecucion" | "cerrado_operativo",
  items: ChecklistItem[] | null,
  fechaEvento: string | undefined,
  hoy: string,
): { title: string; description: string; confirmText: string } {
  const faltan = (items ?? []).filter((i) => PREVIAS[nuevo].includes(i.key) && !i.completed).map((i) => i.label);
  const partes: string[] = [];
  if (fechaEvento && fechaEvento > hoy) partes.push(nuevo === "en_ejecucion" ? "El evento todavía no es hoy." : "El evento todavía no ha pasado.");
  partes.push(faltan.length > 0 ? `Falta: ${faltan.join(" · ")}.` : nuevo === "en_ejecucion" ? "Lo previo está listo." : "El menaje ya volvió.");
  if (nuevo === "cerrado_operativo") partes.push("Después se factura; se puede volver atrás desde el menú ⋯.");
  return nuevo === "en_ejecucion"
    ? { title: "¿Iniciar la ejecución del evento?", description: partes.join(" "), confirmText: "Iniciar ejecución" }
    : { title: "¿Cerrar la operación del evento?", description: partes.join(" "), confirmText: "Cerrar operación" };
}

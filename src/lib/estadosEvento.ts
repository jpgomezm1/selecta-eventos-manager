/**
 * Estados del evento (F0.5.2). Refleja la máquina de estados de la base
 * (fn_cambiar_estado_evento): la pantalla solo ofrece los pasos que la base
 * va a aceptar; la regla manda en la base.
 */
import type { UserRole } from "@/types/roles";

export type EstadoEvento =
  | "tentativo"
  | "confirmado"
  | "congelado"
  | "en_ejecucion"
  | "cerrado_operativo"
  | "facturado"
  | "pagado"
  | "cancelado";

export const ESTADO_EVENTO_LABEL: Record<EstadoEvento, string> = {
  tentativo: "Tentativo",
  confirmado: "Confirmado",
  congelado: "Congelado",
  en_ejecucion: "En ejecución",
  cerrado_operativo: "Cerrado",
  facturado: "Facturado",
  pagado: "Pagado",
  cancelado: "Cancelado",
};

/** Clases del sistema de diseño por estado. */
export const ESTADO_EVENTO_TONO: Record<EstadoEvento, string> = {
  tentativo: "border-warning/40 text-warning",
  confirmado: "border-primary/40 text-primary",
  congelado: "border-primary/40 text-primary",
  en_ejecucion: "border-primary bg-primary/10 text-primary",
  cerrado_operativo: "text-muted-foreground",
  facturado: "text-muted-foreground",
  pagado: "border-primary/40 text-primary",
  cancelado: "border-destructive/40 text-destructive",
};

export const TRANSICIONES: Record<EstadoEvento, EstadoEvento[]> = {
  tentativo: ["confirmado", "cancelado"],
  confirmado: ["congelado", "tentativo", "cancelado"],
  congelado: ["en_ejecucion", "confirmado", "cancelado"],
  en_ejecucion: ["cerrado_operativo"],
  cerrado_operativo: ["facturado", "en_ejecucion"],
  facturado: ["pagado", "cerrado_operativo"],
  pagado: [],
  cancelado: [],
};

export const ROLES_PARA: Record<EstadoEvento, UserRole[]> = {
  confirmado: ["admin", "comercial", "finanzas"],
  tentativo: ["admin", "comercial", "finanzas"],
  // Recorrido #58 · congelar (y descongelar) solo admin; el comercial pide los cambios tardíos con aprobación.
  congelado: ["admin"],
  en_ejecucion: ["admin", "comercial", "bodega", "logistica", "personal", "produccion"],
  cerrado_operativo: ["admin", "comercial", "bodega", "logistica", "personal"],
  facturado: ["admin", "finanzas"],
  pagado: ["admin", "finanzas"],
  cancelado: ["admin", "comercial"],
};

/** Texto del botón para pasar a cada estado (los retrocesos dicen "Volver a…"). */
export function accionHacia(desde: EstadoEvento, hacia: EstadoEvento): string {
  const orden: EstadoEvento[] = ["tentativo", "confirmado", "congelado", "en_ejecucion", "cerrado_operativo", "facturado", "pagado"];
  if (hacia === "cancelado") return "Cancelar evento";
  if (orden.indexOf(hacia) < orden.indexOf(desde)) return `Volver a ${ESTADO_EVENTO_LABEL[hacia].toLowerCase()}`;
  const verbo: Partial<Record<EstadoEvento, string>> = {
    confirmado: "Confirmar",
    congelado: "Congelar",
    en_ejecucion: "Iniciar ejecución",
    cerrado_operativo: "Cerrar operación",
    facturado: "Marcar facturado",
    pagado: "Marcar pagado",
  };
  return verbo[hacia] ?? ESTADO_EVENTO_LABEL[hacia];
}

/** Roles que pueden hacer este paso concreto: devolver un congelado a confirmado es solo de admin (recorrido #58). */
export function rolesParaPaso(desde: EstadoEvento, hacia: EstadoEvento): UserRole[] {
  if (desde === "congelado" && hacia === "confirmado") return ["admin"];
  return ROLES_PARA[hacia];
}

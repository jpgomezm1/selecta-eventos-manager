import type { TipoAprobacion } from "@/integrations/supabase/apiAprobaciones";

/** Lo que la base bloquea hasta que haya una aprobación vigente (A5): se abre cuando la acción falla por eso. */
export type PedidoAprobacion = {
  tipo: TipoAprobacion;
  entidad: "evento" | "cotizacion";
  entidadId: string;
  /** Por qué se bloqueó, en palabras del error. */
  bloqueo: string;
};

/** Reconoce en un error de la base los bloqueos que se levantan con una aprobación. */
export function bloqueoQueSePide(
  mensaje: string,
  entidadId: string,
): Omit<PedidoAprobacion, "bloqueo"> | null {
  if (/falta el anticipo/i.test(mensaje)) return { tipo: "condiciones_pago", entidad: "evento", entidadId };
  if (/despacho bloqueado/i.test(mensaje)) return { tipo: "levantar_bloqueo_despacho", entidad: "evento", entidadId };
  if (/cotización venció/i.test(mensaje)) return { tipo: "aprobar_vencida", entidad: "cotizacion", entidadId };
  return null;
}

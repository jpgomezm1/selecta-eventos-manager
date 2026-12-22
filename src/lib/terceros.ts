import type { CotizacionItemsState, CotizacionTerceroLocal } from "@/types/cotizador";

/** Lo que se le cobra al cliente por los servicios de terceros de una opción. */
export function totalTerceros(items: Pick<CotizacionItemsState, "terceros">): number {
  return (items.terceros ?? []).reduce((a, t) => a + (Number(t.precio_unitario) || 0) * (Number(t.cantidad) || 0), 0);
}

/** Lo que cuestan (lo que cobra el proveedor). */
export function costoTerceros(items: Pick<CotizacionItemsState, "terceros">): number {
  return (items.terceros ?? []).reduce((a, t) => a + (Number(t.costo_unitario) || 0) * (Number(t.cantidad) || 0), 0);
}

/** Margen sobre el precio, en %. null si no hay precio. */
export function margenTercero(t: Pick<CotizacionTerceroLocal, "costo_unitario" | "precio_unitario">): number | null {
  const precio = Number(t.precio_unitario) || 0;
  if (precio <= 0) return null;
  return ((precio - (Number(t.costo_unitario) || 0)) / precio) * 100;
}

/** Una línea está lista para guardar si tiene descripción, cantidad y precio. */
export function terceroValido(t: CotizacionTerceroLocal): boolean {
  return t.descripcion.trim() !== "" && Number(t.cantidad) > 0 && Number(t.precio_unitario) >= 0;
}

/** Lo que viaja a la base (solo las líneas válidas). */
export function tercerosParaGuardar(items: Pick<CotizacionItemsState, "terceros">) {
  return (items.terceros ?? []).filter(terceroValido).map((t) => ({
    descripcion: t.descripcion.trim(),
    proveedor_id: t.proveedor_id || null,
    cantidad: Number(t.cantidad),
    costo_unitario: Number(t.costo_unitario) || 0,
    precio_unitario: Number(t.precio_unitario) || 0,
  }));
}

/** Cómo va la cuenta por pagar del servicio, en palabras. */
export function estadoCuentaTercero(t: {
  proveedor_id: string | null;
  costo_unitario: number;
  cuentas_por_pagar: { estado: string; origen: string; numero_factura: string | null } | null;
}): string {
  const c = t.cuentas_por_pagar;
  if (!t.proveedor_id) return "Falta el proveedor";
  if (!(t.costo_unitario > 0)) return "Sin costo";
  if (!c) return "Se crea al confirmar el evento";
  if (c.estado === "anulada") return "Anulada";
  if (c.estado === "pagada") return "Pagada";
  return c.origen === "tercero" ? "Por pagar · falta la factura" : `Por pagar · factura ${c.numero_factura ?? "sin número"}`;
}

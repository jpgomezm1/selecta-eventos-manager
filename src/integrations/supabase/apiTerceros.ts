import { supabase } from "./client";
import { rpc } from "./rpc";

/** Servicio de un tercero heredado por el evento, con su costo y su cuenta por pagar. */
export interface TerceroEvento {
  id: string;
  descripcion: string;
  proveedor_id: string | null;
  cantidad: number;
  costo_unitario: number;
  precio_unitario: number;
  subtotal: number;
  evento_costo_id: string | null;
  cuenta_por_pagar_id: string | null;
  proveedores: { nombre: string } | null;
  cuentas_por_pagar: { estado: string; origen: string; numero_factura: string | null; monto: number; vencimiento: string } | null;
}

// Tabla nueva fuera de types.ts.
const db = supabase as unknown as {
  from: (t: "evento_requerimiento_terceros") => {
    select: (c: string) => {
      eq: (c: string, v: string) => { order: (c: string) => Promise<{ data: unknown[] | null; error: unknown }> };
    };
  };
};

export async function listTercerosEvento(eventoId: string): Promise<TerceroEvento[]> {
  const { data, error } = await db
    .from("evento_requerimiento_terceros")
    .select(
      "id, descripcion, proveedor_id, cantidad, costo_unitario, precio_unitario, subtotal, evento_costo_id, cuenta_por_pagar_id, proveedores(nombre), cuentas_por_pagar(estado, origen, numero_factura, monto, vencimiento)"
    )
    .eq("evento_id", eventoId)
    .order("orden");
  if (error) throw error;
  return ((data ?? []) as TerceroEvento[]).map((t) => ({
    ...t,
    cantidad: Number(t.cantidad),
    costo_unitario: Number(t.costo_unitario),
    precio_unitario: Number(t.precio_unitario),
    subtotal: Number(t.subtotal),
  }));
}

export const asignarProveedorTercero = (terceroId: string, proveedorId: string) =>
  rpc<void>("fn_tercero_asignar_proveedor", { p_tercero_id: terceroId, p_proveedor_id: proveedorId });

export { estadoCuentaTercero } from "@/lib/terceros";

import { supabase } from "./client";
import { rpc } from "./rpc";

/** F2.2.7 · cuentas por pagar a proveedores. */
export interface CuentaPorPagar {
  id: string;
  proveedor_id: string;
  proveedor: string;
  nit: string | null;
  origen: "recepcion" | "vehiculo_apoyo" | "gasto";
  numero_factura: string | null;
  fecha_factura: string;
  monto: number;
  vencimiento: string;
  dias_para_vencer: number;
  estado: "pendiente" | "pagada" | "anulada";
  pagado_at: string | null;
  metodo_pago: string | null;
  soporte_path: string | null;
  notas: string | null;
  pedido: string | null;
  factura_path: string | null;
  evento: string | null;
}

export const ORIGEN_CXP: Record<CuentaPorPagar["origen"], string> = {
  recepcion: "Compra de insumos",
  vehiculo_apoyo: "Vehículo de apoyo",
  gasto: "Gasto",
};

export const listarCxp = (incluirCerradas: boolean) =>
  rpc<CuentaPorPagar[]>("fn_listar_cxp", { p_incluir_cerradas: incluirCerradas }).then((d) =>
    (d ?? []).map((c) => ({ ...c, monto: Number(c.monto), dias_para_vencer: Number(c.dias_para_vencer) }))
  );

export async function subirSoportePago(file: File): Promise<string> {
  const limpio = file.name.normalize("NFD").replace(/[^\w.-]+/g, "_");
  const path = `cxp/${Date.now()}-${limpio}`;
  const { error } = await supabase.storage.from("facturas-compra").upload(path, file, { contentType: file.type || undefined });
  if (error) throw error;
  return path;
}

export const pagarCxp = (id: string, fecha: string, metodo: string, soportePath: string | null) =>
  rpc("fn_pagar_cxp", { p_id: id, p_fecha: fecha, p_metodo: metodo, p_soporte_path: soportePath });

export const anularCxp = (id: string, motivo: string) => rpc("fn_anular_cxp", { p_id: id, p_motivo: motivo });

export const crearCxp = (a: { proveedorId: string; origen: "vehiculo_apoyo" | "gasto"; factura: string; fecha: string; monto: number; vencimiento: string | null; notas: string }) =>
  rpc<string>("fn_crear_cxp", {
    p_proveedor_id: a.proveedorId,
    p_origen: a.origen,
    p_numero_factura: a.factura,
    p_fecha: a.fecha,
    p_monto: a.monto,
    p_vencimiento: a.vencimiento,
    p_evento_id: null,
    p_notas: a.notas,
  });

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
  /** F3.3.1 · gastos generales. */
  categoria: string | null;
  centro_costo: string | null;
  /** F3.3.2 · empresa que paga y fecha programada (por defecto, el vencimiento). */
  empresa_emisora_id: string | null;
  empresa: string | null;
  fecha_programada: string;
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

/** F3.3.1 · gasto general (no es de un evento) → cuenta por pagar. */
export const registrarGasto = (g: {
  proveedorId: string; categoria: string; centroCosto: string; empresaId: string | null; factura: string;
  fecha: string; monto: number; vencimiento: string | null; facturaPath: string | null; notas: string;
}) =>
  rpc<string>("fn_registrar_gasto", {
    p_proveedor_id: g.proveedorId,
    p_categoria: g.categoria,
    p_centro_costo: g.centroCosto || null,
    p_empresa_id: g.empresaId,
    p_numero_factura: g.factura,
    p_fecha: g.fecha,
    p_monto: g.monto,
    p_vencimiento: g.vencimiento,
    p_factura_path: g.facturaPath,
    p_notas: g.notas,
  });

/** Factura del gasto: foto, PDF o XML de la DIAN. */
export async function subirFacturaGasto(file: File): Promise<string> {
  const limpio = file.name.normalize("NFD").replace(/[^\w.-]+/g, "_");
  const path = `gastos/${Date.now()}-${limpio}`;
  const tipo = file.type || (limpio.toLowerCase().endsWith(".xml") ? "text/xml" : undefined);
  const { error } = await supabase.storage.from("facturas-compra").upload(path, file, { contentType: tipo });
  if (error) throw error;
  return path;
}

/** Sugerencias de categoría y centro de costo (las que ya se usaron + las de siempre). */
export const CATEGORIAS_BASE = ["Servicios públicos", "Internet y telefonía", "Arriendo", "Oficina"];
export const CENTROS_BASE = ["Administración", "Cocina", "Bodega", "Logística", "Comercial"];
export const sugerenciasGasto = () =>
  rpc<{ categorias: string[]; centros: string[] }>("fn_sugerencias_gasto").then((d) => ({
    categorias: [...new Set([...CATEGORIAS_BASE, ...(d?.categorias ?? [])])].sort((a, b) => a.localeCompare(b, "es")),
    centros: [...new Set([...CENTROS_BASE, ...(d?.centros ?? [])])].sort((a, b) => a.localeCompare(b, "es")),
  }));

/** F3.3.2 · programa el pago (fecha y empresa que paga). */
export const programarPago = (id: string, fecha: string, empresaId: string | null) =>
  rpc("fn_programar_pago", { p_id: id, p_fecha: fecha, p_empresa_id: empresaId });

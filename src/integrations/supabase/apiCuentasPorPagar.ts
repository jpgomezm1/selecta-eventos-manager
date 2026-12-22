import { supabase } from "./client";
import { rpc } from "./rpc";

/** F2.2.7 · cuentas por pagar a proveedores. */
export interface CuentaPorPagar {
  id: string;
  proveedor_id: string;
  proveedor: string;
  nit: string | null;
  origen: "recepcion" | "vehiculo_apoyo" | "gasto" | "factura_compra" | "tercero";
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
  /** B2 · lo que falta (monto − pagos − retenciones − notas crédito) y lo ya abonado. */
  saldo: number;
  pagado: number;
  retenido: number;
  nota_credito: number;
}

export const ORIGEN_CXP: Record<CuentaPorPagar["origen"], string> = {
  recepcion: "Compra de insumos",
  vehiculo_apoyo: "Vehículo de apoyo",
  tercero: "Servicio de tercero",
  factura_compra: "Factura del correo",
  gasto: "Gasto",
};

export const listarCxp = (incluirCerradas: boolean) =>
  rpc<CuentaPorPagar[]>("fn_listar_cxp", { p_incluir_cerradas: incluirCerradas }).then((d) =>
    (d ?? []).map((c) => ({
      ...c,
      monto: Number(c.monto),
      dias_para_vencer: Number(c.dias_para_vencer),
      saldo: Number(c.saldo),
      pagado: Number(c.pagado),
      retenido: Number(c.retenido),
      nota_credito: Number(c.nota_credito),
    }))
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

/** B2 · lo que el diálogo de pago necesita de un proveedor. */
export interface DatosPagoProveedor {
  cuentas: {
    id: string;
    numero_factura: string | null;
    fecha_factura: string;
    vencimiento: string;
    monto: number;
    saldo: number;
    pagado: number;
    subtotal: number | null;
    iva: number | null;
  }[];
  /** Última tarifa (%) que se le retuvo a este proveedor por tipo. */
  tarifas: Partial<Record<"retefuente" | "reteica" | "reteiva", number>>;
  notas_credito: { id: string; numero: string; fecha: string; total: number; disponible: number }[];
}

const n = (v: unknown) => (v == null ? null : Number(v));

export const datosPagoProveedor = (proveedorId: string) =>
  rpc<DatosPagoProveedor>("fn_pago_proveedor_datos", { p_proveedor: proveedorId }).then((d) => ({
    cuentas: (d?.cuentas ?? []).map((c) => ({
      ...c,
      monto: Number(c.monto),
      saldo: Number(c.saldo),
      pagado: Number(c.pagado),
      subtotal: n(c.subtotal),
      iva: n(c.iva),
    })),
    tarifas: Object.fromEntries(Object.entries(d?.tarifas ?? {}).map(([k, v]) => [k, Number(v)])) as DatosPagoProveedor["tarifas"],
    notas_credito: (d?.notas_credito ?? []).map((x) => ({ ...x, total: Number(x.total), disponible: Number(x.disponible) })),
  }));

export interface LineaPagoCxp {
  cxp_id: string;
  pago: number;
  retefuente?: { valor: number; base: number | null };
  reteica?: { valor: number; base: number | null };
  reteiva?: { valor: number; base: number | null };
  notas_credito?: { id: string; monto: number }[];
}

/** Una transferencia a un proveedor por una o varias cuentas (completas o por partes). Devuelve el pago_grupo. */
export const pagarCxpVarias = (p: {
  fecha: string;
  metodo: string;
  referencia: string | null;
  soporte_path: string | null;
  lineas: LineaPagoCxp[];
}) => rpc<string>("fn_pagar_cxp_varias", { p });

export interface MovimientoCxp {
  id: string;
  tipo: "pago" | "retefuente" | "reteica" | "reteiva" | "nota_credito";
  monto: number;
  fecha: string;
  metodo: string | null;
  referencia: string | null;
  soporte_path: string | null;
  pago_grupo: string;
  base: number | null;
  tarifa: number | null;
  nota_credito: string | null;
  notas: string | null;
  conciliado: boolean;
}

export const movimientosCxp = (cxpId: string) =>
  rpc<MovimientoCxp[]>("fn_cxp_movimientos", { p_cxp: cxpId }).then((d) =>
    (d ?? []).map((m) => ({ ...m, monto: Number(m.monto), base: n(m.base), tarifa: n(m.tarifa) }))
  );

export const deshacerPagoCxp = (grupo: string) => rpc("fn_deshacer_pago_cxp", { p_grupo: grupo });

export interface RetencionPracticada {
  id: string;
  fecha: string;
  tipo: "retefuente" | "reteica" | "reteiva";
  proveedor: string;
  nit: string | null;
  numero_factura: string | null;
  base: number | null;
  tarifa: number | null;
  valor: number;
  empresa: string | null;
}

export const retencionesPracticadas = (desde: string, hasta: string) =>
  rpc<RetencionPracticada[]>("fn_retenciones_practicadas", { p_desde: desde, p_hasta: hasta }).then((d) =>
    (d ?? []).map((r) => ({ ...r, valor: Number(r.valor), base: n(r.base), tarifa: n(r.tarifa) }))
  );

/* ---------- B2 · Caja menor (tablas nuevas: se leen sin tipar, se escriben por RPC) ---------- */

export interface CajaMenor {
  id: string;
  nombre: string;
  empresa_emisora_id: string | null;
  empresa: string | null;
  responsable: string | null;
  fondo: number;
  activo: boolean;
  saldo: number;
  ultimo_arqueo: string | null;
}

export interface MovimientoCaja {
  id: string;
  caja_id: string;
  fecha: string;
  tipo: "recarga" | "gasto" | "ajuste";
  monto: number;
  descripcion: string | null;
  categoria: string | null;
  evento_id: string | null;
  numero_factura: string | null;
  soporte_path: string | null;
  anulado: boolean;
  anulado_motivo: string | null;
}

type Resp = PromiseLike<{ data: unknown[] | null; error: { message: string } | null }>;
const sinTipar = supabase as unknown as {
  from: (t: string) => {
    select: (c: string) => {
      order: (k: string, o?: { ascending: boolean }) => Resp;
      eq: (k: string, v: string) => { order: (k: string, o?: { ascending: boolean }) => { order: (k: string, o?: { ascending: boolean }) => { limit: (n: number) => Resp } } };
      gte: (k: string, v: string) => { neq: (k: string, v: string) => { order: (k: string, o?: { ascending: boolean }) => { limit: (n: number) => Resp } } };
    };
  };
};

export async function listarCajas(): Promise<CajaMenor[]> {
  const { data, error } = await sinTipar.from("v_cajas_menores").select("*").order("nombre");
  if (error) throw error;
  return ((data ?? []) as CajaMenor[]).map((k) => ({ ...k, fondo: Number(k.fondo), saldo: Number(k.saldo) }));
}

export async function movimientosCaja(cajaId: string): Promise<MovimientoCaja[]> {
  const { data, error } = await sinTipar
    .from("caja_movimientos")
    .select("id, caja_id, fecha, tipo, monto, descripcion, categoria, evento_id, numero_factura, soporte_path, anulado, anulado_motivo")
    .eq("caja_id", cajaId)
    .order("fecha", { ascending: false })
    .order("created_at", { ascending: false })
    .limit(300);
  if (error) throw error;
  return ((data ?? []) as MovimientoCaja[]).map((m) => ({ ...m, monto: Number(m.monto) }));
}

/** Eventos para asociar un gasto de caja (los de los últimos 60 días en adelante). */
export async function eventosParaGasto(): Promise<{ id: string; nombre_evento: string; fecha_evento: string }[]> {
  const desde = new Date(Date.now() - 60 * 864e5);
  const iso = `${desde.getFullYear()}-${String(desde.getMonth() + 1).padStart(2, "0")}-${String(desde.getDate()).padStart(2, "0")}`;
  const { data, error } = await sinTipar
    .from("eventos")
    .select("id, nombre_evento, fecha_evento")
    .gte("fecha_evento", iso)
    .neq("estado", "cancelado")
    .order("fecha_evento")
    .limit(200);
  if (error) throw error;
  return (data ?? []) as { id: string; nombre_evento: string; fecha_evento: string }[];
}

export const crearCaja = (nombre: string, empresaId: string | null, responsable: string, fondo: number) =>
  rpc<string>("fn_crear_caja_menor", { p_nombre: nombre, p_empresa: empresaId, p_responsable: responsable, p_fondo: fondo });

export const recargarCaja = (cajaId: string, fecha: string, monto: number, descripcion: string) =>
  rpc<string>("fn_recargar_caja", { p_caja: cajaId, p_fecha: fecha, p_monto: monto, p_descripcion: descripcion });

export const gastoCaja = (p: {
  caja_id: string;
  fecha: string;
  monto: number;
  descripcion: string;
  categoria: string;
  proveedor_id: string | null;
  evento_id: string | null;
  numero_factura: string | null;
  soporte_path: string | null;
}) => rpc<string>("fn_gasto_caja", { p });

/** Devuelve la diferencia (contado − lo que debería haber): negativo = faltante. */
export const arqueoCaja = (cajaId: string, fecha: string, contado: number, notas: string) =>
  rpc<number>("fn_arqueo_caja", { p_caja: cajaId, p_fecha: fecha, p_contado: contado, p_notas: notas }).then(Number);

export const anularMovimientoCaja = (id: string, motivo: string) => rpc("fn_anular_movimiento_caja", { p_mov: id, p_motivo: motivo });

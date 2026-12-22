import { supabase } from "./client";
import { rpc } from "./rpc";

/**
 * Facturas de compra que llegan al Gmail de compras (migración 20261205000400).
 * La edge function sincronizar-gmail-compras las trae cada 10 min; aquí se ven y se
 * asocia cada producto a su insumo (una sola vez por producto y proveedor).
 */
export interface EstadoGmail {
  conectado: boolean;
  correo: string | null;
  conectado_at: string | null;
  ultimo_sync_at: string | null;
  ultimo_ok_at: string | null;
  ultimo_error: string | null;
  historial_completo: boolean;
  facturas: number;
  por_asociar: number;
  pagadas_hasta: string | null;
}

export interface FacturaCompra {
  id: string;
  fecha: string | null;
  numero: string | null;
  tipo: "factura" | "nota_credito";
  proveedor_id: string | null;
  proveedor: string | null;
  nit: string | null;
  subtotal: number | null;
  impuestos: number | null;
  total: number | null;
  vencimiento: string | null;
  forma_pago: "contado" | "credito" | null;
  items: number;
  por_asociar: number;
  cxp_estado: "pendiente" | "pagada" | "anulada" | null;
  xml_path: string | null;
  pdf_path: string | null;
  evento_id: string | null;
  /** Categoría de la cuenta por pagar (la que más pesa en la factura). */
  categoria: string | null;
  /** Qué vende normalmente el proveedor; null = insumos de cocina. */
  categoria_proveedor: string | null;
}

export interface SugerenciaInsumo {
  id: string;
  nombre: string;
  unidad: string;
  /** Unidades del insumo por unidad facturada, si se deduce del código de unidad. */
  factor: number | null;
}

export interface ItemFacturaCompra {
  id: string;
  linea: number;
  codigo: string | null;
  descripcion: string | null;
  cantidad: number | null;
  unidad: string | null;
  precio_unitario: number | null;
  subtotal: number | null;
  iva_pct: number | null;
  ingrediente_id: string | null;
  ingrediente: string | null;
  ingrediente_unidad: string | null;
  factor: number | null;
  costo_unitario_base: number | null;
  costo_anterior: number | null;
  asociado: "aprendido" | "manual" | "ignorado" | null;
  categoria: string | null;
  sugerencias: SugerenciaInsumo[] | null;
}

const n = (v: unknown) => (v == null ? null : Number(v));

export const estadoGmail = () => rpc<EstadoGmail[]>("fn_gmail_estado").then((d) => d?.[0] ?? null);

export const facturasCompra = (soloPendientes = false) =>
  rpc<FacturaCompra[]>("fn_facturas_compra", { p_solo_pendientes: soloPendientes }).then((d) =>
    (d ?? []).map((f) => ({ ...f, subtotal: n(f.subtotal), impuestos: n(f.impuestos), total: n(f.total) }))
  );

export const itemsFacturaCompra = (facturaId: string) =>
  rpc<ItemFacturaCompra[]>("fn_factura_compra_items", { p_factura: facturaId }).then((d) =>
    (d ?? []).map((i) => ({
      ...i,
      cantidad: n(i.cantidad),
      precio_unitario: n(i.precio_unitario),
      subtotal: n(i.subtotal),
      iva_pct: n(i.iva_pct),
      factor: n(i.factor),
      costo_unitario_base: n(i.costo_unitario_base),
      costo_anterior: n(i.costo_anterior),
    }))
  );

/** Liga el producto (y los iguales del mismo proveedor) al insumo; devuelve cuántos quedaron. */
export const asociarItemCompra = (itemId: string, ingredienteId: string | null, factor: number | null, ignorar = false) =>
  rpc<number>("fn_asociar_item_compra", { p_item: itemId, p_ingrediente: ingredienteId, p_factor: factor, p_ignorar: ignorar });

/**
 * Categorías de compra: las del margen por evento (CATEGORIAS_COSTO) más las de gastos generales.
 * Una línea es un insumo (Materias primas / Bebidas, con su receta y costo) o un gasto de otra categoría.
 */
export const CATEGORIAS_COMPRA = [
  "Materias primas / Alimentos",
  "Bebidas",
  "Catering externo",
  "Decoración y flores",
  "Alquiler de menaje",
  "Menaje y equipos",
  "Desechables y empaques",
  "Transporte y fletes",
  "Audiovisuales e iluminación",
  "Personal externo",
  "Servicios de terceros",
  "Aseo y dotación",
  "Arriendo",
  "Servicios públicos",
  "Internet y telefonía",
  "Oficina",
  "Gastos administrativos",
  "Otros",
] as const;

/** Marca el producto como gasto (no insumo) en esa categoría y lo aprende para el proveedor. */
export const clasificarItemCompra = (itemId: string, categoria: string) =>
  rpc<number>("fn_clasificar_item_compra", { p_item: itemId, p_categoria: categoria });

/** Qué vende normalmente el proveedor: lo que no se asocie a un insumo cae en esa categoría (null = insumos de cocina). */
export const categoriaProveedorCompra = (proveedorId: string, categoria: string | null) =>
  rpc<number>("fn_categoria_proveedor_compra", { p_proveedor: proveedorId, p_categoria: categoria });

/** Insumo que subió frente a la mediana de sus últimas 3 compras del mismo producto y proveedor. */
export interface SubidaPrecio {
  ingrediente_id: string;
  insumo: string;
  unidad: string | null;
  descripcion: string | null;
  proveedor: string | null;
  fecha: string;
  factura_id: string;
  costo_actual: number;
  costo_referencia: number;
  compras_referencia: number;
  cambio: number;
  /** Más del doble: casi siempre es la unidad (caja facturada como unidad), no una subida. */
  revisar: boolean;
}

export const subidasPrecio = (dias = 7) =>
  rpc<SubidaPrecio[]>("fn_subidas_precio", { p_dias: dias, p_umbral: 0.1 }).then((d) =>
    (d ?? []).map((x) => ({ ...x, costo_actual: Number(x.costo_actual), costo_referencia: Number(x.costo_referencia), cambio: Number(x.cambio) }))
  );

export const sincronizarGmailAhora = () => rpc<void>("fn_disparar_sync_gmail");

/** URL de Google para autorizar la lectura del Gmail de compras. */
export async function urlConectarGmail(): Promise<string> {
  const { data, error } = await supabase.functions.invoke<{ url?: string; error?: string }>("gmail-oauth", { body: {} });
  if (error) throw error;
  if (!data?.url) throw new Error(data?.error ?? "No se pudo iniciar la conexión con Google");
  return data.url;
}

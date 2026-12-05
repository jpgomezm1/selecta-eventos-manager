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

export const sincronizarGmailAhora = () => rpc<void>("fn_disparar_sync_gmail");

/** URL de Google para autorizar la lectura del Gmail de compras. */
export async function urlConectarGmail(): Promise<string> {
  const { data, error } = await supabase.functions.invoke<{ url?: string; error?: string }>("gmail-oauth", { body: {} });
  if (error) throw error;
  if (!data?.url) throw new Error(data?.error ?? "No se pudo iniciar la conexión con Google");
  return data.url;
}

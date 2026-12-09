import { supabase } from "./client";
import { rpc } from "./rpc";
import type { LineaSeguimiento } from "@/lib/seguimientoCompras";
import type { LineaCorreo } from "@/lib/recepcionFactura";

/** F2.2.4–F2.2.5 · bandeja de compras y pedidos por proveedor. */
export interface LineaBandeja {
  proveedor_id: string | null;
  proveedor: string | null;
  canal_pedido: string | null;
  dias_entrega: number | null;
  ingrediente_id: string;
  insumo: string;
  unidad: string | null;
  necesidad: number;
  merma_pct: number;
  cantidad: number;
  presentacion_cantidad: number | null;
  presentacion_unidad: string | null;
  factor: number;
  paquetes: number | null;
  cantidad_pedida: number;
  precio_presentacion: number | null;
  costo_estimado: number;
  fecha_requerida: string;
  eventos: { evento_id: string | null; evento: string; fecha: string }[];
  /** Recorrido #28 · 'ahora' entra al pedido; 'despues' se necesita más adelante. */
  ventana: "ahora" | "despues";
  /** Recorrido #32 · de dónde sale la merma: tenor inicial, medida en cocina o puesta a mano. */
  merma_origen: "tenor" | "medida" | "manual";
  /** Recorrido #31 · proveedores que venden el insumo. */
  alternos: { proveedor_id: string; proveedor: string; precio_presentacion: number | null; presentacion_cantidad: number | null; presentacion_unidad: string | null; es_principal: boolean }[];
}

export interface ItemPedido {
  id: string;
  ingrediente_id: string;
  insumo: string;
  unidad: string | null;
  cantidad_necesaria: number;
  presentacion_cantidad: number | null;
  presentacion_unidad: string | null;
  paquetes: number | null;
  cantidad_pedida: number;
  precio_presentacion: number | null;
  costo_estimado: number;
  cantidad_recibida: number | null;
  precio_real: number | null;
}

export interface PedidoCompra {
  id: string;
  numero: string;
  estado: "borrador" | "enviado" | "recibido_parcial" | "recibido" | "cancelado";
  fecha_requerida: string | null;
  enviado_at: string | null;
  created_at: string;
  notas: string | null;
  proveedor_id: string;
  proveedor: string;
  contacto: string | null;
  telefono: string | null;
  correo: string | null;
  canal_pedido: string | null;
  dias_entrega: number | null;
  nit: string | null;
  items: ItemPedido[];
  total: number;
  recibido: number;
}

export interface RecepcionPedido {
  id: string;
  fecha: string;
  numero_factura: string | null;
  total_factura: number | null;
  factura_path: string | null;
  notas: string | null;
  created_at: string;
  items: { insumo: string; unidad: string | null; cantidad: number; costo_total: number; costo_unitario: number }[];
  total: number;
}

const n = (v: unknown) => (v == null ? null : Number(v));

export const bandejaCompras = () =>
  rpc<LineaBandeja[]>("fn_bandeja_compras").then((d) =>
    (d ?? []).map((l) => ({
      ...l,
      necesidad: Number(l.necesidad),
      merma_pct: Number(l.merma_pct),
      cantidad: Number(l.cantidad),
      presentacion_cantidad: n(l.presentacion_cantidad),
      factor: Number(l.factor),
      paquetes: n(l.paquetes),
      cantidad_pedida: Number(l.cantidad_pedida),
      precio_presentacion: n(l.precio_presentacion),
      costo_estimado: Number(l.costo_estimado),
      eventos: l.eventos ?? [],
      alternos: l.alternos ?? [],
    }))
  );

export const pedidosCompra = (incluirCerrados: boolean) =>
  rpc<PedidoCompra[]>("fn_listar_pedidos_compra", { p_incluir_cerrados: incluirCerrados }).then((d) =>
    (d ?? []).map((p) => ({
      ...p,
      total: Number(p.total),
      recibido: Number(p.recibido ?? 0),
      items: (p.items ?? []).map((i) => ({
        ...i,
        cantidad_necesaria: Number(i.cantidad_necesaria),
        presentacion_cantidad: n(i.presentacion_cantidad),
        paquetes: n(i.paquetes),
        cantidad_pedida: Number(i.cantidad_pedida),
        precio_presentacion: n(i.precio_presentacion),
        costo_estimado: Number(i.costo_estimado),
        cantidad_recibida: n(i.cantidad_recibida),
        precio_real: n(i.precio_real),
      })),
    }))
  );

export const asignarProveedorBandeja = (ingredienteId: string, proveedorId: string, principal: boolean) =>
  rpc<number>("fn_asignar_proveedor_bandeja", { p_ingrediente_id: ingredienteId, p_proveedor_id: proveedorId, p_principal: principal });
export const setMermaInsumo = (ingredienteId: string, merma: number) => rpc("fn_set_merma_insumo", { p_ingrediente_id: ingredienteId, p_merma: merma });
export const generarPedidos = (proveedores: string[] | null, incluirDespues = false) =>
  rpc<number>("fn_generar_pedidos_compra", { p_proveedores: proveedores, p_incluir_despues: incluirDespues });
/** Recorrido #31 · pasa los renglones pendientes de un insumo de un proveedor a otro que también lo vende. */
export const cambiarProveedorLinea = (ingredienteId: string, de: string | null, a: string) =>
  rpc<number>("fn_cambiar_proveedor_linea", { p_ingrediente_id: ingredienteId, p_de: de, p_a: a });

/** Recorrido #33 · para qué evento(s) y qué receta(s) se pide un insumo. */
export interface OrigenInsumo {
  solicitud_id: string;
  tipo: "evento" | "complemento" | "prueba_menu" | "general";
  evento_id: string | null;
  evento: string;
  fecha: string | null;
  invitados: number | null;
  notas: string | null;
  cantidad: number;
  unidad: string | null;
  recetas: { plato: string; porciones: number; cantidad: number }[];
}
export const origenInsumoCompra = (ingredienteId: string, proveedorId: string | null, pedidoId: string | null) =>
  rpc<OrigenInsumo[]>("fn_origen_insumo_compra", { p_ingrediente_id: ingredienteId, p_proveedor_id: proveedorId, p_pedido_id: pedidoId }).then((d) => d ?? []);

/** Recorrido #43 · compra por fuera de los eventos (reposición, insumos generales). */
export const crearCompraGeneral = (items: { ingrediente_id: string; cantidad: number }[], fecha: string, notas: string) =>
  rpc<string>("fn_crear_compra_general", { p_items: items, p_fecha: fecha, p_notas: notas });

/** Recorrido #30 · insumos sin ningún proveedor (Insumos → Sin proveedor). */
export interface InsumoSinProveedor {
  ingrediente_id: string;
  insumo: string;
  unidad: string | null;
  pedido_en_eventos: number;
  eventos: { evento: string; fecha: string }[];
}
export const insumosSinProveedor = () =>
  rpc<InsumoSinProveedor[]>("fn_insumos_sin_proveedor").then((d) => (d ?? []).map((x) => ({ ...x, pedido_en_eventos: Number(x.pedido_en_eventos), eventos: x.eventos ?? [] })));
export const agregarProveedorInsumo = (a: { ingredienteId: string; proveedorId: string; cantidad: number; unidad: string; precio: number }) =>
  rpc<number>("fn_agregar_proveedor_insumo", {
    p_ingrediente_id: a.ingredienteId, p_proveedor_id: a.proveedorId, p_presentacion_cantidad: a.cantidad, p_presentacion_unidad: a.unidad, p_precio: a.precio,
  });
export const ajustarItemPedido = (itemId: string, paquetes: number | null, cantidad: number | null) =>
  rpc("fn_ajustar_item_pedido", { p_item_id: itemId, p_paquetes: paquetes, p_cantidad: cantidad });
export const quitarItemPedido = (itemId: string) => rpc("fn_quitar_item_pedido", { p_item_id: itemId });
export const estadoPedido = (id: string, estado: PedidoCompra["estado"]) => rpc("fn_estado_pedido_compra", { p_id: id, p_estado: estado });

/** F2.2.6 · recepción contra el pedido. */
export async function subirFacturaCompra(pedidoId: string, file: File): Promise<string> {
  const limpio = file.name.normalize("NFD").replace(/[^\w.-]+/g, "_");
  const path = `${pedidoId}/${Date.now()}-${limpio}`;
  const { error } = await supabase.storage.from("facturas-compra").upload(path, file, { contentType: file.type || undefined });
  if (error) throw error;
  return path;
}

export async function urlFacturaCompra(path: string): Promise<string> {
  const { data, error } = await supabase.storage.from("facturas-compra").createSignedUrl(path, 600);
  if (error) throw error;
  return data.signedUrl;
}

export const registrarRecepcion = (a: {
  pedidoId: string;
  fecha: string;
  numeroFactura: string;
  totalFactura: number | null;
  facturaPath: string | null;
  /** ingrediente_id solo si llegó otro insumo en lugar del pedido (sustituto). */
  items: { pedido_item_id: string; cantidad: number; costo_total: number; ingrediente_id?: string }[];
  actualizarCostos: boolean;
  notas: string;
}) =>
  rpc<string>("fn_registrar_recepcion", {
    p_pedido_id: a.pedidoId,
    p_fecha: a.fecha,
    p_numero_factura: a.numeroFactura,
    p_total_factura: a.totalFactura,
    p_factura_path: a.facturaPath,
    p_items: a.items,
    p_actualizar_costos: a.actualizarCostos,
    p_notas: a.notas,
  });

/** Factura del proveedor que ya llegó al Gmail de compras y todavía no tiene recepción. */
export interface FacturaCorreo {
  id: string;
  numero: string | null;
  fecha: string | null;
  subtotal: number | null;
  total: number | null;
  archivo: string | null;
  /** Cuántos insumos del pedido trae. */
  coinciden: number;
  lineas: LineaCorreo[];
}

export const facturasCorreoPedido = (pedidoId: string) =>
  rpc<FacturaCorreo[]>("fn_facturas_correo_pedido", { p_pedido: pedidoId }).then((d) =>
    (d ?? []).map((f) => ({ ...f, subtotal: n(f.subtotal), total: n(f.total), lineas: f.lineas ?? [] }))
  );

/** Cierra un pedido recibido en parte; con `repedir`, lo que faltó vuelve a la bandeja. Devuelve cuántos renglones volvieron. */
export const cerrarPedidoParcial = (id: string, repedir = false) =>
  rpc<number>("fn_cerrar_pedido_parcial", { p_id: id, p_repedir: repedir }).then(Number);

export const recepcionesPedido = (pedidoId: string) =>
  rpc<RecepcionPedido[]>("fn_recepciones_pedido", { p_pedido_id: pedidoId }).then((d) =>
    (d ?? []).map((r) => ({ ...r, total: Number(r.total), total_factura: n(r.total_factura), items: (r.items ?? []).map((i) => ({ ...i, cantidad: Number(i.cantidad), costo_total: Number(i.costo_total), costo_unitario: Number(i.costo_unitario) })) }))
  );

/** Seguimiento: cada insumo pedido con lo que llegó y lo que falta (fn_seguimiento_compras). */
export const seguimientoCompras = (dias = 30) =>
  rpc<LineaSeguimiento[]>("fn_seguimiento_compras", { p_dias: dias }).then((d) =>
    (d ?? []).map((l) => ({
      ...l,
      cantidad_pedida: Number(l.cantidad_pedida),
      cantidad_recibida: Number(l.cantidad_recibida),
      pendiente: Number(l.pendiente),
      costo_estimado: Number(l.costo_estimado),
      costo_real: n(l.costo_real),
      destinos: l.destinos ?? [],
    }))
  );

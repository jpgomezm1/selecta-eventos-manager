import { rpc } from "./rpc";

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
  eventos: { evento_id: string; evento: string; fecha: string }[];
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
  items: ItemPedido[];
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
    }))
  );

export const pedidosCompra = (incluirCerrados: boolean) =>
  rpc<PedidoCompra[]>("fn_listar_pedidos_compra", { p_incluir_cerrados: incluirCerrados }).then((d) =>
    (d ?? []).map((p) => ({
      ...p,
      total: Number(p.total),
      items: (p.items ?? []).map((i) => ({
        ...i,
        cantidad_necesaria: Number(i.cantidad_necesaria),
        presentacion_cantidad: n(i.presentacion_cantidad),
        paquetes: n(i.paquetes),
        cantidad_pedida: Number(i.cantidad_pedida),
        precio_presentacion: n(i.precio_presentacion),
        costo_estimado: Number(i.costo_estimado),
      })),
    }))
  );

export const asignarProveedorBandeja = (ingredienteId: string, proveedorId: string, principal: boolean) =>
  rpc<number>("fn_asignar_proveedor_bandeja", { p_ingrediente_id: ingredienteId, p_proveedor_id: proveedorId, p_principal: principal });
export const setMermaInsumo = (ingredienteId: string, merma: number) => rpc("fn_set_merma_insumo", { p_ingrediente_id: ingredienteId, p_merma: merma });
export const generarPedidos = (proveedores: string[] | null) => rpc<number>("fn_generar_pedidos_compra", { p_proveedores: proveedores });
export const ajustarItemPedido = (itemId: string, paquetes: number | null, cantidad: number | null) =>
  rpc("fn_ajustar_item_pedido", { p_item_id: itemId, p_paquetes: paquetes, p_cantidad: cantidad });
export const quitarItemPedido = (itemId: string) => rpc("fn_quitar_item_pedido", { p_item_id: itemId });
export const estadoPedido = (id: string, estado: PedidoCompra["estado"]) => rpc("fn_estado_pedido_compra", { p_id: id, p_estado: estado });

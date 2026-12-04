/**
 * Pedidos de cambio que el cliente manda desde la propuesta pública.
 * Textos y reglas compartidos entre la propuesta y la vista interna.
 */
export type TipoPedido = "cambiar" | "quitar" | "agregar" | "cantidad";
export type EstadoPedido = "pendiente" | "aplicado" | "descartado";
export type ItemTipoPedido = "plato" | "personal" | "transporte" | "menaje" | "lugar" | "general";

export interface PedidoCliente {
  id: string;
  version_id: string | null;
  item_tipo: ItemTipoPedido;
  item_ref: string | null;
  item_nombre: string | null;
  tipo: TipoPedido;
  cantidad: number | null;
  nota: string | null;
  estado: EstadoPedido;
  created_at: string;
  resuelto_at?: string | null;
}

export const TIPO_PEDIDO_LABEL: Record<TipoPedido, string> = {
  cambiar: "Cambiarlo por otra cosa",
  quitar: "Quitarlo",
  cantidad: "Cambiar la cantidad",
  agregar: "Agregar algo",
};

/** Verbo corto para listas: "Cambiar · Lomo al vino". */
export const TIPO_PEDIDO_CORTO: Record<TipoPedido, string> = {
  cambiar: "Cambiar",
  quitar: "Quitar",
  cantidad: "Cantidad",
  agregar: "Agregar",
};

export const ESTADO_PEDIDO_LABEL: Record<EstadoPedido, string> = {
  pendiente: "En revisión",
  aplicado: "Aplicado",
  descartado: "Descartado",
};

/**
 * Sobre qué ítems puede pedir cambios el cliente desde la propuesta. El servicio
 * (personal) y la logística (transporte) los define Selecta: no se piden cambios.
 * La base aplica la misma regla en fn_pedido_cliente_crear.
 */
export const ITEMS_SIN_PEDIDOS: ItemTipoPedido[] = ["personal", "transporte"];

export function admitePedidos(itemTipo: ItemTipoPedido): boolean {
  return !ITEMS_SIN_PEDIDOS.includes(itemTipo);
}

/** Qué puede pedir el cliente: sobre un ítem, cambiar/quitar/cantidad; en general, agregar. */
export function tiposPedidoPara(itemTipo: ItemTipoPedido): TipoPedido[] {
  if (itemTipo === "general") return ["agregar"];
  if (itemTipo === "lugar") return ["cambiar", "quitar"];
  return ["cambiar", "quitar", "cantidad"];
}

/** La nota es obligatoria para cambiar y agregar (hay que decir qué). */
export function notaObligatoria(tipo: TipoPedido): boolean {
  return tipo === "cambiar" || tipo === "agregar";
}

/** Si el formulario está listo para enviar (mismas reglas que la base). */
export function pedidoValido(tipo: TipoPedido, nota: string, cantidad: number | null): boolean {
  const n = nota.trim();
  if (n.length > 1000) return false;
  if (notaObligatoria(tipo)) return n.length >= 3;
  if (tipo === "cantidad") return (cantidad != null && cantidad > 0 && cantidad <= 100000) || n.length > 0;
  return true;
}

/** Clave para cruzar un pedido con el ítem que lo originó dentro de una opción. */
export function clavePedido(versionId: string | null, itemTipo: string, ref: string | null, nombre: string | null): string {
  return `${versionId ?? "-"}|${itemTipo}|${ref ?? `n:${(nombre ?? "").trim().toLowerCase()}`}`;
}

/** Pedidos agrupados por ítem (clave de `clavePedido`). */
export function pedidosPorItem(pedidos: PedidoCliente[]): Map<string, PedidoCliente[]> {
  const m = new Map<string, PedidoCliente[]>();
  for (const p of pedidos) {
    if (p.item_tipo === "general") continue;
    const k = clavePedido(p.version_id, p.item_tipo, p.item_ref, p.item_nombre);
    const lista = m.get(k) ?? [];
    lista.push(p);
    m.set(k, lista);
  }
  return m;
}

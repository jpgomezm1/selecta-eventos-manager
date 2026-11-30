/**
 * Precio de un ítem según la lista del cliente (F1.1.5). Misma regla que
 * fn_precio_para_cliente en la base: precio especial de la lista; si no, el
 * precio base menos el % de la lista; sin lista vigente, el precio base.
 */
export type ItemTipo = "plato" | "personal" | "menaje" | "transporte";

export interface ListaPrecio {
  id: string;
  nombre: string;
  pct_descuento: number;
  vigente_desde: string;
  vigente_hasta: string | null;
  activa: boolean;
}

export interface ListaConItems {
  lista: ListaPrecio;
  especiales: Array<{ item_tipo: ItemTipo; item_id: string; precio: number }>;
}

export function listaVigente(l: ListaPrecio | null | undefined, hoy = new Date().toISOString().slice(0, 10)): boolean {
  return !!l && l.activa && l.vigente_desde <= hoy && (!l.vigente_hasta || l.vigente_hasta >= hoy);
}

export function precioConLista(
  lc: ListaConItems | null | undefined,
  tipo: ItemTipo,
  itemId: string,
  precioBase: number,
  hoy?: string
): number {
  if (!lc || !listaVigente(lc.lista, hoy)) return precioBase;
  const especial = lc.especiales.find((e) => e.item_tipo === tipo && e.item_id === itemId);
  if (especial) return Number(especial.precio);
  return Math.round(precioBase * (1 - Number(lc.lista.pct_descuento) / 100));
}

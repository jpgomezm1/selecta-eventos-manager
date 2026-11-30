import { supabase } from "./client";
import type { ItemTipo, ListaConItems, ListaPrecio } from "@/lib/listasPrecio";

export async function listListasPrecio(): Promise<ListaPrecio[]> {
  const { data, error } = await supabase
    .from("listas_precio")
    .select("id, nombre, pct_descuento, vigente_desde, vigente_hasta, activa")
    .order("nombre");
  if (error) throw error;
  return (data ?? []).map((l) => ({ ...l, pct_descuento: Number(l.pct_descuento) }));
}

export async function guardarListaPrecio(l: Omit<ListaPrecio, "id"> & { id?: string }): Promise<void> {
  const { error } = await supabase.from("listas_precio").upsert({
    ...l,
    nombre: l.nombre.trim(),
    vigente_hasta: l.vigente_hasta || null,
  });
  if (error) {
    if (error.code === "23505") throw new Error(`Ya existe una lista llamada "${l.nombre.trim()}".`);
    throw error;
  }
}

/** Lista vigente del cliente con sus precios especiales (o null). */
export async function getListaDeCliente(clienteId: string): Promise<ListaConItems | null> {
  const { data: cli, error } = await supabase.from("clientes").select("lista_precio_id").eq("id", clienteId).maybeSingle();
  if (error) throw error;
  if (!cli?.lista_precio_id) return null;
  const [{ data: lista, error: e1 }, { data: items, error: e2 }] = await Promise.all([
    supabase
      .from("listas_precio")
      .select("id, nombre, pct_descuento, vigente_desde, vigente_hasta, activa")
      .eq("id", cli.lista_precio_id)
      .maybeSingle(),
    supabase.from("lista_precio_items").select("item_tipo, item_id, precio").eq("lista_id", cli.lista_precio_id),
  ]);
  if (e1 || e2) throw e1 ?? e2;
  if (!lista) return null;
  return {
    lista: { ...lista, pct_descuento: Number(lista.pct_descuento) },
    especiales: (items ?? []).map((i) => ({ item_tipo: i.item_tipo as ItemTipo, item_id: i.item_id, precio: Number(i.precio) })),
  };
}

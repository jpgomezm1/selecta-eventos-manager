import { supabase } from "@/integrations/supabase/client";

/**
 * Consumos adicionales de un evento.
 *
 * Lo que se le COBRA de más al cliente durante el evento. No confundir con
 * `evento_costos` (apiRentabilidad), que es lo que Selecta le PAGA a
 * proveedores: mezclarlos rompe el margen en las dos direcciones.
 */

export interface CargoAdicional {
  id: string;
  evento_id: string;
  plato_id: string | null;
  concepto: string;
  cantidad: number;
  precio_unitario: number;
  subtotal: number;
  /** Cuándo se consumió — editable, porque casi nunca se registra en el momento. */
  ocurrido_at: string;
  registrado_at: string;
  notas: string | null;
}

export interface CargoInput {
  evento_id: string;
  plato_id?: string | null;
  concepto: string;
  cantidad: number;
  precio_unitario: number;
  ocurrido_at?: string;
  notas?: string | null;
}

function num(v: unknown): number {
  const n = Number(v);
  return Number.isFinite(n) ? n : 0;
}

export async function listCargosAdicionales(eventoId: string): Promise<CargoAdicional[]> {
  const { data, error } = await supabase
    .from("evento_cargos_adicionales")
    .select("*")
    .eq("evento_id", eventoId)
    .order("ocurrido_at", { ascending: false });
  if (error) throw error;
  return ((data ?? []) as Record<string, unknown>[]).map((c) => ({
    ...(c as unknown as CargoAdicional),
    cantidad: num(c.cantidad),
    precio_unitario: num(c.precio_unitario),
    subtotal: num(c.subtotal),
  }));
}

export async function crearCargoAdicional(input: CargoInput): Promise<void> {
  // `subtotal` es columna generada en la base: no se manda desde acá para que
  // no pueda desviarse de cantidad × precio.
  const { error } = await supabase.from("evento_cargos_adicionales").insert(input);
  if (error) throw error;
}

export async function borrarCargoAdicional(id: string): Promise<void> {
  const { error } = await supabase.from("evento_cargos_adicionales").delete().eq("id", id);
  if (error) throw error;
}

/** F1.4.3 · catálogo de consumos con el precio de la lista del cliente del evento. */
export type TipoConsumo = "plato" | "menaje" | "hora_extra" | "libre";

export interface ItemCatalogoConsumo {
  tipo: Exclude<TipoConsumo, "libre">;
  item_id: string;
  nombre: string;
  detalle: string | null;
  /** null: hora extra de un cargo que se cobra por evento (se escribe a mano). */
  precio: number | null;
}

export async function catalogoConsumos(eventoId: string): Promise<ItemCatalogoConsumo[]> {
  const { data, error } = await supabase.rpc("fn_catalogo_consumos", { p_evento_id: eventoId });
  if (error) throw error;
  return ((data ?? []) as unknown as ItemCatalogoConsumo[]).map((i) => ({
    ...i,
    precio: i.precio == null ? null : num(i.precio),
  }));
}

export async function agregarConsumo(p: {
  eventoId: string;
  tipo: TipoConsumo;
  itemId?: string | null;
  cantidad: number;
  concepto?: string;
  precio?: number | null;
  motivo?: string;
  ocurridoAt?: string;
  notas?: string;
}): Promise<void> {
  const { error } = await supabase.rpc("fn_agregar_consumo", {
    p_evento_id: p.eventoId,
    p_tipo: p.tipo,
    p_item_id: p.itemId ?? null,
    p_cantidad: p.cantidad,
    p_concepto: p.concepto ?? null,
    p_precio: p.precio ?? null,
    p_motivo: p.motivo ?? null,
    p_ocurrido_at: p.ocurridoAt ?? null,
    p_notas: p.notas ?? null,
  });
  if (error) throw error;
}

/** F1.4.4 · invitados adicionales: previa y registro. */
export interface LineaInvitados {
  plato_id: string;
  nombre: string;
  por_persona: number;
  cantidad: number;
  precio: number;
  subtotal: number;
}

export async function previaInvitados(eventoId: string, invitados: number): Promise<LineaInvitados[]> {
  const { data, error } = await supabase.rpc("fn_previa_invitados", { p_evento_id: eventoId, p_invitados: invitados });
  if (error) throw error;
  return ((data ?? []) as unknown as LineaInvitados[]).map((l) => ({
    ...l,
    por_persona: num(l.por_persona),
    cantidad: num(l.cantidad),
    precio: num(l.precio),
    subtotal: num(l.subtotal),
  }));
}

export async function agregarInvitados(eventoId: string, invitados: number, notas?: string): Promise<{ lineas: number; total: number }> {
  const { data, error } = await supabase.rpc("fn_agregar_invitados", { p_evento_id: eventoId, p_invitados: invitados, p_notas: notas ?? null });
  if (error) throw error;
  return data as unknown as { lineas: number; total: number };
}

export interface CambioConsumo {
  accion: "creado" | "editado" | "borrado";
  at: string;
  usuario: string | null;
  concepto: string;
}

/** Bitácora: quién creó, editó o borró consumos del evento. */
export async function historialConsumos(eventoId: string): Promise<CambioConsumo[]> {
  const { data, error } = await supabase
    .from("evento_cargos_log")
    .select("accion, at, usuario, antes, despues")
    .eq("evento_id", eventoId)
    .order("at", { ascending: false })
    .limit(50);
  if (error) throw error;
  return ((data ?? []) as Array<{ accion: CambioConsumo["accion"]; at: string; usuario: string | null; antes: { concepto?: string } | null; despues: { concepto?: string } | null }>).map((r) => ({
    accion: r.accion,
    at: r.at,
    usuario: r.usuario,
    concepto: r.despues?.concepto ?? r.antes?.concepto ?? "",
  }));
}

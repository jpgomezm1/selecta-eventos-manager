import { supabase } from "./client";
import { rpc } from "./rpc";

/** F2.2.1 · maestro de proveedores. */
export type CanalPedido = "web" | "en_persona" | "telefono" | "whatsapp" | "correo" | "entrega";

export interface Proveedor {
  id: string;
  nombre: string;
  nit: string | null;
  canal_pedido: CanalPedido | null;
  contacto: string | null;
  telefono: string | null;
  correo: string | null;
  condicion_pago: "contado" | "credito";
  dias_credito: number;
  dias_entrega: number;
  activo: boolean;
  notas: string | null;
  insumos: number;
  principal_de: number;
  movimientos: number;
}

export type ProveedorInput = Omit<Proveedor, "id" | "insumos" | "principal_de" | "movimientos">;

export const CANALES: { value: CanalPedido; label: string }[] = [
  { value: "whatsapp", label: "WhatsApp" },
  { value: "telefono", label: "Teléfono" },
  { value: "correo", label: "Correo" },
  { value: "web", label: "Página web" },
  { value: "en_persona", label: "En persona (se va a comprar)" },
  { value: "entrega", label: "Pasa a entregar" },
];

// Tabla nueva fuera de types.ts (límite de inferencia, ver rpc.ts).
const tabla = () =>
  (supabase as unknown as {
    from: (t: string) => {
      insert: (v: Record<string, unknown>) => Promise<{ error: { message: string; code?: string } | null }>;
      update: (v: Record<string, unknown>) => { eq: (c: string, v: string) => Promise<{ error: { message: string; code?: string } | null }> };
    };
  }).from("proveedores");

const limpiar = (p: ProveedorInput) => ({
  ...p,
  nombre: p.nombre.trim(),
  nit: p.nit?.trim() || null,
  contacto: p.contacto?.trim() || null,
  telefono: p.telefono?.trim() || null,
  correo: p.correo?.trim() || null,
  notas: p.notas?.trim() || null,
  dias_credito: p.condicion_pago === "credito" ? p.dias_credito : 0,
});

function errorProveedor(error: { message: string; code?: string }): Error {
  if (error.code === "23505") return new Error("Ya existe un proveedor con ese nombre (sin contar mayúsculas, tildes ni puntos).");
  return new Error(error.message);
}

export const listProveedores = () =>
  rpc<Proveedor[]>("fn_listar_proveedores").then((d) =>
    (d ?? []).map((p) => ({ ...p, insumos: Number(p.insumos), principal_de: Number(p.principal_de), movimientos: Number(p.movimientos) }))
  );

export async function crearProveedor(p: ProveedorInput) {
  const { error } = await tabla().insert(limpiar(p));
  if (error) throw errorProveedor(error);
}

export async function actualizarProveedor(id: string, p: ProveedorInput) {
  const { error } = await tabla().update({ ...limpiar(p), updated_at: new Date().toISOString() }).eq("id", id);
  if (error) throw errorProveedor(error);
}

export const fusionarProveedores = (origen: string, destino: string) => rpc("fn_fusionar_proveedores", { p_origen: origen, p_destino: destino });

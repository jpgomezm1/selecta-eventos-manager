import { supabase } from "./client";
import { rpc } from "./rpc";

/** F2.4.1 · flota (camiones propios y de apoyo). */
export interface Vehiculo {
  id: string;
  nombre: string;
  placa: string | null;
  tipo: "propio" | "apoyo";
  capacidad_m3: number;
  capacidad_kg: number;
  factor_llenado: number;
  costo_km: number;
  costo_hora_conductor: number;
  costo_hora_desgaste: number;
  conductor_id: string | null;
  conductor: string | null;
  deposito_base_id: string | null;
  deposito_base: string | null;
  /** 1 = lunes … 5 = viernes. */
  dia_pico_placa: number | null;
  apto_alimentos: boolean;
  activo: boolean;
  notas: string | null;
  /** F2.4.5 · categoría con la que paga peajes (3 = camión pequeño de dos ejes). */
  categoria_peaje: number;
}

export type VehiculoInput = Omit<Vehiculo, "id" | "conductor" | "deposito_base">;

export const DIAS_PICO_PLACA = ["", "Lunes", "Martes", "Miércoles", "Jueves", "Viernes"];

const NUMERICOS = ["capacidad_m3", "capacidad_kg", "factor_llenado", "costo_km", "costo_hora_conductor", "costo_hora_desgaste"] as const;

export async function listarVehiculos(): Promise<Vehiculo[]> {
  const filas = (await rpc<Vehiculo[]>("fn_listar_vehiculos")) ?? [];
  return filas.map((v) => {
    const r = { ...v };
    for (const k of NUMERICOS) r[k] = Number(v[k]);
    return r;
  });
}

// Tabla nueva fuera de types.ts (límite de inferencia, ver rpc.ts).
const tabla = () =>
  (supabase as unknown as {
    from: (t: string) => {
      insert: (v: Record<string, unknown>) => Promise<{ error: { message: string; code?: string } | null }>;
      update: (v: Record<string, unknown>) => { eq: (c: string, v: string) => Promise<{ error: { message: string; code?: string } | null }> };
    };
  }).from("vehiculos");

function errorVehiculo(error: { message: string; code?: string }): Error {
  if (error.code === "23505") return new Error("Ya hay un vehículo con esa placa.");
  if (error.code === "42501") return new Error("Solo administración y logística pueden editar la flota.");
  return new Error(error.message);
}

const limpiar = (v: VehiculoInput) => ({
  ...v,
  nombre: v.nombre.trim(),
  placa: v.placa?.trim().toUpperCase() || null,
  notas: v.notas?.trim() || null,
});

export async function guardarVehiculo(id: string | null, v: VehiculoInput): Promise<void> {
  const { error } = id ? await tabla().update(limpiar(v)).eq("id", id) : await tabla().insert(limpiar(v));
  if (error) throw errorVehiculo(error);
}

export { capacidadUtil } from "@/lib/vehiculos";

export async function listarDepositos(): Promise<Array<{ id: string; nombre: string }>> {
  const { data, error } = await supabase.from("depositos").select("id, nombre").order("nombre");
  if (error) throw error;
  return data ?? [];
}

/** F2.4.2 · volumen y peso de lo que viaja a un evento (bodega + cavas de comida). */
export interface VolumenEvento {
  origen: "reserva" | "cotizado";
  bodega: {
    m3: number;
    kg: number;
    embalajes: number;
    items: number;
    por_categoria: Record<string, number>;
    sin_datos: Array<{ nombre: string; cantidad: number }>;
  };
  alimentos: { porciones: number; cavas: number; m3: number; kg: number };
  total_m3: number;
  total_kg: number;
  embalajes: number;
}

export async function getVolumenEvento(eventoId: string): Promise<VolumenEvento> {
  return rpc<VolumenEvento>("fn_volumen_evento", { p_evento_id: eventoId });
}

/** F2.4.5 · actualiza las tarifas de un peaje (por categoría). */
export async function guardarTarifaPeaje(id: string, tarifas: Record<string, number>): Promise<void> {
  const { error } = await (supabase as unknown as {
    from: (t: string) => { update: (v: Record<string, unknown>) => { eq: (c: string, v: string) => Promise<{ error: { message: string; code?: string } | null }> } };
  })
    .from("peajes")
    .update({ tarifas, fuente: "Editado en la app" })
    .eq("id", id);
  if (error) throw errorVehiculo(error);
}

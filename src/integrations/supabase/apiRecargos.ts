import { supabase } from "./client";

/** F2.1.8 · reglas de recargo por modalidad y festivos de Colombia. */
export type TipoRecargo = "nocturno" | "dominical" | "festivo";

export interface ReglaRecargo {
  modalidad_cobro: string;
  tipo: TipoRecargo;
  pct: number;
  activo: boolean;
}

export interface Festivo {
  fecha: string;
  nombre: string;
  manual: boolean;
}

// Tablas nuevas fuera de types.ts (límite de inferencia, ver rpc.ts): cliente sin tipos.
const db = supabase as unknown as {
  from: (t: string) => {
    select: (c: string) => {
      order: (c: string) => Promise<{ data: unknown[] | null; error: Error | null }>;
      gte: (c: string, v: string) => { lte: (c: string, v: string) => { order: (c: string) => Promise<{ data: unknown[] | null; error: Error | null }> } };
    };
    update: (v: Record<string, unknown>) => { eq: (c: string, v: string) => { eq: (c: string, v: string) => Promise<{ error: Error | null }> } };
    insert: (v: Record<string, unknown>) => Promise<{ error: Error | null }>;
    delete: () => { eq: (c: string, v: string) => Promise<{ error: Error | null }> };
  };
};

export async function listReglasRecargo(): Promise<ReglaRecargo[]> {
  const { data, error } = await db.from("recargos_reglas").select("modalidad_cobro, tipo, pct, activo").order("modalidad_cobro");
  if (error) throw error;
  return ((data ?? []) as ReglaRecargo[]).map((r) => ({ ...r, pct: Number(r.pct) }));
}

export async function guardarRegla(modalidad: string, tipo: TipoRecargo, patch: { pct?: number; activo?: boolean }) {
  const { error } = await db
    .from("recargos_reglas")
    .update({ ...patch, updated_at: new Date().toISOString() })
    .eq("modalidad_cobro", modalidad)
    .eq("tipo", tipo);
  if (error) throw error;
}

export async function listFestivos(anio: number): Promise<Festivo[]> {
  const { data, error } = await db.from("festivos").select("fecha, nombre, manual").gte("fecha", `${anio}-01-01`).lte("fecha", `${anio}-12-31`).order("fecha");
  if (error) throw error;
  return (data ?? []) as Festivo[];
}

export async function agregarFestivo(fecha: string, nombre: string) {
  const { error } = await db.from("festivos").insert({ fecha, nombre, manual: true });
  if (error) throw error;
}

export async function quitarFestivo(fecha: string) {
  const { error } = await db.from("festivos").delete().eq("fecha", fecha);
  if (error) throw error;
}

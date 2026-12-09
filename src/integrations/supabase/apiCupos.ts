import { supabase } from "./client";
import { rpc } from "./rpc";

/** F2.1.1–F2.1.2 · cupos de personal por cargo y su asignación. */
export interface AsignadoCupo {
  evento_personal_id: string;
  personal_id: string;
  nombre: string;
  rol: string | null;
  estado_pago: string | null;
  confirmado?: boolean;
  visto?: boolean;
}

export interface CupoBandeja {
  cupo_id: string;
  evento_id: string;
  evento_nombre: string;
  fecha_evento: string;
  ubicacion: string | null;
  estado_evento: string | null;
  cargo: string;
  personal_costo_id: string | null;
  cantidad: number;
  hora_inicio: string | null;
  hora_fin: string | null;
  asignados: AsignadoCupo[];
}

export interface TurnoDelDia {
  personal_id: string;
  evento_id: string;
  evento_nombre: string;
  hora_inicio: string | null;
  hora_fin: string | null;
}

export const listBandejaCupos = (desde: string, hasta: string) =>
  rpc<CupoBandeja[]>("fn_bandeja_cupos", { p_desde: desde, p_hasta: hasta }).then((d) => d ?? []);

/** Recorrido #61 · turnos y horas de cada persona en la quincena de esa fecha. */
export const horasQuincena = (fecha: string) =>
  rpc<{ personal_id: string; turnos: number; horas: number }[]>("fn_horas_quincena", { p_fecha: fecha }).then(
    (d) => new Map((d ?? []).map((x) => [x.personal_id, { turnos: Number(x.turnos), horas: Number(x.horas) }]))
  );

export const turnosDelDia = (fecha: string) => rpc<TurnoDelDia[]>("fn_turnos_del_dia", { p_fecha: fecha }).then((d) => d ?? []);

export const asignarCupo = (cupoId: string, personalIds: string[]) =>
  rpc<number>("fn_asignar_cupo", { p_cupo_id: cupoId, p_personal_ids: personalIds });

export const quitarAsignacion = (eventoPersonalId: string) => rpc("fn_quitar_asignacion", { p_evento_personal_id: eventoPersonalId });

export const crearCupo = (eventoId: string, cargo: string, cantidad: number, horaInicio: string | null, horaFin: string | null) =>
  rpc<string>("fn_crear_cupo", { p_evento_id: eventoId, p_cargo: cargo, p_cantidad: cantidad, p_hora_inicio: horaInicio, p_hora_fin: horaFin });

/** cargo cotizado (personal_costo_id) → roles de empleado sugeridos */
export async function listEquivalencias(): Promise<Map<string, string[]>> {
  const { data, error } = await (supabase as unknown as {
    from: (t: string) => { select: (c: string) => Promise<{ data: { personal_costo_id: string; rol: string }[] | null; error: Error | null }> };
  })
    .from("cargo_rol_equivalencias")
    .select("personal_costo_id, rol");
  if (error) throw error;
  const m = new Map<string, string[]>();
  (data ?? []).forEach((r) => m.set(r.personal_costo_id, [...(m.get(r.personal_costo_id) ?? []), r.rol]));
  return m;
}

export { hhmm, seCruzan } from "@/lib/cupos";

/** F2.3.7 · personal de cocina sugerido por platos que se terminan en el lugar. */
export const sugerenciasCocinaSitio = (desde: string, hasta: string) =>
  rpc<Array<{ evento_id: string; porciones: number; sugeridos: number; cupos_cocina: number }>>("fn_sugerencias_cocina_sitio", { p_desde: desde, p_hasta: hasta }).then(
    (d) => new Map((d ?? []).map((x) => [x.evento_id, { porciones: Number(x.porciones), sugeridos: Number(x.sugeridos), cupos: Number(x.cupos_cocina) }]))
  );

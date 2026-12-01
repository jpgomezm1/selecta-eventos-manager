import { rpc } from "./rpc";

/** F2.1.6 · registro del personal por el capitán (encargado del evento). */
export interface PersonaEvento {
  evento_personal_id: string;
  nombre: string;
  telefono: string | null;
  cargo: string;
  hora_inicio: string | null;
  hora_fin: string | null;
  ausente: boolean;
  link_entrada: string | null;
  link_entrada_validacion: string | null;
  link_entrada_distancia: number | null;
  link_salida: string | null;
  link_salida_validacion: string | null;
  link_salida_distancia: number | null;
  capitan_entrada: string | null;
  capitan_salida: string | null;
  entrada: string | null;
  salida: string | null;
  horas_reales: number | null;
}

export const personalDelEvento = (eventoId: string) =>
  rpc<PersonaEvento[]>("fn_personal_del_evento", { p_evento_id: eventoId }).then((d) =>
    (d ?? []).map((p) => ({
      ...p,
      horas_reales: p.horas_reales == null ? null : Number(p.horas_reales),
      link_entrada_distancia: p.link_entrada_distancia == null ? null : Number(p.link_entrada_distancia),
      link_salida_distancia: p.link_salida_distancia == null ? null : Number(p.link_salida_distancia),
    }))
  );

/** hora null = ahora */
export const marcarCapitan = (eventoPersonalId: string, tipo: "entrada" | "salida", hora: string | null) =>
  rpc<string>("fn_marcar_capitan", { p_evento_personal_id: eventoPersonalId, p_tipo: tipo, p_hora: hora });

export const marcarAusente = (eventoPersonalId: string, ausente: boolean) =>
  rpc("fn_marcar_ausente", { p_evento_personal_id: eventoPersonalId, p_ausente: ausente });

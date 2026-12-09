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
  /** Recorrido #98 · quién lo cubrió (si no vino) y a quién reemplaza (si es reemplazo). */
  cubierto_por: string | null;
  reemplaza_a: string | null;
}

/** Recorrido #97 · qué evento es, cuándo y los cupos que siguen sin persona. */
export interface ResumenPersonalEvento {
  nombre: string;
  fecha: string;
  sin_cubrir: { cargo: string; faltan: number }[];
}
export const resumenPersonalEvento = (eventoId: string) =>
  rpc<ResumenPersonalEvento>("fn_resumen_personal_evento", { p_evento_id: eventoId });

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

/** F2.1.7 · horas extra con la salida real. */
export interface HoraExtraPersona {
  evento_personal_id: string;
  nombre: string;
  cargo: string;
  cupo_id: string | null;
  personal_costo_id: string | null;
  fin_cotizado: string | null;
  salida: string | null;
  minutos_extra: number;
  horas_extra: number;
  precio_hora_cliente: number | null;
  pago_hora: number | null;
  pago_extra: number;
}

export interface ResultadoHorasExtra {
  /** Lo decide Finanzas (2026-12-03): null mientras no decide (se carga al cliente). */
  asume?: "cliente" | "selecta" | null;
  cargos: number;
  cobro_cliente: number;
  horas: number;
  pago_personal: number;
  sin_precio: string[];
  sin_cargo_cotizado: number;
}

const n = (v: unknown) => (v == null ? null : Number(v));

export const previaHorasExtra = (eventoId: string) =>
  rpc<HoraExtraPersona[]>("fn_previa_horas_extra", { p_evento_id: eventoId }).then((d) =>
    (d ?? []).map((p) => ({
      ...p,
      horas_extra: Number(p.horas_extra),
      pago_extra: Number(p.pago_extra),
      precio_hora_cliente: n(p.precio_hora_cliente),
      pago_hora: n(p.pago_hora),
    }))
  );

export const aplicarHorasExtra = (eventoId: string) =>
  rpc<ResultadoHorasExtra>("fn_aplicar_horas_extra", { p_evento_id: eventoId }).then((r) => ({
    ...r,
    cobro_cliente: Number(r.cobro_cliente),
    pago_personal: Number(r.pago_personal),
    horas: Number(r.horas),
  }));

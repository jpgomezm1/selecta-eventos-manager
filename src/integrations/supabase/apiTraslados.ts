import { rpc } from "./rpc";

/**
 * Traslado directo: piezas que pasan de un evento al siguiente sin volver a bodega
 * (se lavan en el sitio). Ver migración 20261205000300.
 */
export interface TrasladoEvento {
  id: string;
  /** "entra": llegan a este evento desde otro; "sale": siguen de este evento a otro. */
  direccion: "entra" | "sale";
  otro_evento_id: string;
  otro_evento: string;
  otro_fecha: string;
  otro_lugar: string | null;
  menaje_id: string;
  nombre: string;
  unidad: string;
  cantidad: number;
  notas: string | null;
}

export interface CandidatoTraslado {
  desde_evento_id: string;
  desde_evento: string;
  desde_fecha: string;
  desde_lugar: string | null;
  menaje_id: string;
  nombre: string;
  unidad: string;
  /** Lo que este evento necesita de la pieza. */
  necesita: number;
  /** Lo que el evento de origen tiene reservado. */
  en_origen: number;
  /** Lo que ya está registrado como traslado desde ese evento hacia este. */
  ya_viene: number;
  /** Lo que el origen puede mandar (sin lo que ya va a otros eventos). */
  libre_en_origen: number;
}

export interface TrasladoRango {
  desde_evento_id: string;
  desde_evento: string;
  desde_fecha: string;
  desde_lugar: string | null;
  hacia_evento_id: string;
  hacia_evento: string;
  hacia_fecha: string;
  hacia_lugar: string | null;
  piezas: number;
  detalle: string;
}

const num = <T extends object>(r: T, campos: (keyof T)[]): T => {
  const c = { ...r };
  for (const k of campos) (c as Record<keyof T, unknown>)[k] = Number(r[k]);
  return c;
};

export const trasladosEvento = (eventoId: string) =>
  rpc<TrasladoEvento[]>("fn_traslados_evento", { p_evento_id: eventoId }).then((d) =>
    (d ?? []).map((t) => num(t, ["cantidad"]))
  );

export const trasladoCandidatos = (eventoId: string) =>
  rpc<CandidatoTraslado[]>("fn_traslado_candidatos", { p_evento_id: eventoId }).then((d) =>
    (d ?? []).map((c) => num(c, ["necesita", "en_origen", "ya_viene", "libre_en_origen"]))
  );

export const trasladosRango = (desde: string, hasta: string) =>
  rpc<TrasladoRango[]>("fn_traslados_rango", { p_desde: desde, p_hasta: hasta }).then((d) =>
    (d ?? []).map((t) => num(t, ["piezas"]))
  );

/** Guarda la cantidad que pasa directo; 0 quita el traslado. */
export const guardarTraslado = (desde: string, hacia: string, menajeId: string, cantidad: number, notas?: string | null) =>
  rpc<void>("fn_guardar_traslado", {
    p_desde: desde,
    p_hacia: hacia,
    p_menaje: menajeId,
    p_cantidad: cantidad,
    p_notas: notas ?? null,
  });

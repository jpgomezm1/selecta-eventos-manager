import { rpc } from "./rpc";

/** F2.1.3 · link personal de turno (página pública /turno/:token). */
export interface LinkTurno {
  evento_personal_id: string;
  personal_id: string;
  nombre: string;
  telefono: string | null;
  cargo: string;
  hora_inicio: string | null;
  hora_fin: string | null;
  token: string;
  visto_at: string | null;
  confirmado_at: string | null;
  entrada_at: string | null;
  entrada_validacion: ValidacionMarca | null;
  entrada_distancia_m: number | null;
  salida_at: string | null;
  salida_validacion: ValidacionMarca | null;
  salida_distancia_m: number | null;
}

export type ValidacionMarca = "en_sitio" | "fuera" | "sin_ubicacion" | "sin_pin" | "capitan";

export interface ResultadoMarca {
  marcado_at: string;
  validacion: ValidacionMarca;
  distancia_m: number | null;
  radio_m?: number;
  ya_estaba: boolean;
}

export interface TurnoPublico {
  error?: "no_existe";
  nombre: string;
  cargo: string;
  evento: string;
  fecha: string;
  estado_evento: string | null;
  hora_inicio: string | null;
  hora_fin: string | null;
  ubicacion: string | null;
  lugar: { nombre: string | null; direccion: string | null; ciudad: string | null; lat: number | null; lng: number | null; notas_logistica: string | null } | null;
  encargado: { nombre: string | null; telefono: string | null } | null;
  /** Recorrido #62 · a quién llamar: encargado, capitán/coordinador del evento o el teléfono de Parámetros. */
  contacto?: { nombre: string | null; telefono: string | null; rol: string | null } | null;
  /** Qué ponerse y qué llevar según el cargo (Parámetros). */
  indicaciones?: string | null;
  confirmado_at: string | null;
  vencido: boolean;
  puede_marcar: boolean;
  entrada_at: string | null;
  salida_at: string | null;
}

export const linksEvento = (eventoId: string) => rpc<LinkTurno[]>("fn_links_evento", { p_evento_id: eventoId }).then((d) => d ?? []);
export const turnoPublico = (token: string) => rpc<TurnoPublico>("fn_turno_publico", { p_token: token });
export const confirmarTurno = (token: string) => rpc<string>("fn_confirmar_turno", { p_token: token });
export const marcarTurno = (token: string, tipo: "entrada" | "salida", pos: { lat: number; lng: number; precision: number } | null) =>
  rpc<ResultadoMarca>("fn_marcar_turno", { p_token: token, p_tipo: tipo, p_lat: pos?.lat ?? null, p_lng: pos?.lng ?? null, p_precision: pos?.precision ?? null });
export const urlTurno = (token: string) => `${window.location.origin}/turno/${token}`;

/** QA2 #35 · el capitán registra a su equipo desde su propio link de turno (no es usuario de la app). */
export interface EquipoTurno {
  puede_marcar: boolean;
  equipo: Array<{
    id: string;
    nombre: string;
    cargo: string | null;
    hora_inicio: string | null;
    hora_fin: string | null;
    ausente: boolean;
    entrada_at: string | null;
    salida_at: string | null;
  }>;
}
export const equipoTurno = (token: string) => rpc<EquipoTurno | null>("fn_turno_equipo", { p_token: token });
export const marcarEquipoTurno = (token: string, eventoPersonalId: string, tipo: "entrada" | "salida") =>
  rpc<string>("fn_turno_marcar_equipo", { p_token: token, p_evento_personal_id: eventoPersonalId, p_tipo: tipo, p_hora: null });

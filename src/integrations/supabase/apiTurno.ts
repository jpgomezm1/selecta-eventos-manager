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
  confirmado_at: string | null;
  vencido: boolean;
}

export const linksEvento = (eventoId: string) => rpc<LinkTurno[]>("fn_links_evento", { p_evento_id: eventoId }).then((d) => d ?? []);
export const turnoPublico = (token: string) => rpc<TurnoPublico>("fn_turno_publico", { p_token: token });
export const confirmarTurno = (token: string) => rpc<string>("fn_confirmar_turno", { p_token: token });
export const urlTurno = (token: string) => `${window.location.origin}/turno/${token}`;

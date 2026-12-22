/** Fechas de la semana de logística (lunes a domingo) y horas en Colombia (UTC−5, sin horario de verano). */
const HORA = 3_600_000;

/** Lunes (YYYY-MM-DD) de la semana de una fecha YYYY-MM-DD. */
export function lunesDe(fecha: string): string {
  const d = new Date(`${fecha}T12:00:00Z`);
  const dow = d.getUTCDay() || 7;
  d.setUTCDate(d.getUTCDate() - dow + 1);
  return d.toISOString().slice(0, 10);
}

export function sumarDias(fecha: string, n: number): string {
  const d = new Date(`${fecha}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

/** Hoy en Colombia (YYYY-MM-DD). */
export const hoyColombia = (ahora = Date.now()) => new Date(ahora - 5 * HORA).toISOString().slice(0, 10);

/** "HH:MM" en Colombia de un instante. */
export const horaColombia = (ms: number) => new Date(ms - 5 * HORA).toISOString().slice(11, 16);

const DIA_CORTO = ["dom", "lun", "mar", "mié", "jue", "vie", "sáb"];
/** QA 21-dic (hallazgo 24): la hora con el día si cae en otra fecha que la jornada ("00:21 (mar 22)"). */
export const horaEnJornada = (ms: number, fechaJornada: string) => {
  const d = new Date(ms - 5 * HORA);
  const fecha = d.toISOString().slice(0, 10);
  return fecha === fechaJornada ? horaColombia(ms) : `${horaColombia(ms)} (${DIA_CORTO[d.getUTCDay()]} ${d.getUTCDate()})`;
};

/** Instante del inicio de la jornada (hora de Colombia) de una fecha. */
export const inicioJornadaMs = (fecha: string, hora: number) => Date.parse(`${fecha}T00:00:00Z`) + 5 * HORA + hora * HORA;

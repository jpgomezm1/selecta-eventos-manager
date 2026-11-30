/**
 * Horas entre dos horas del día ("HH:mm" o "HH:mm:ss").
 *
 * Un turno de eventos cruza la medianoche con frecuencia (17:00 → 02:00), así
 * que si `fin` es menor que `inicio` se asume que termina al día siguiente.
 * Devuelve null si falta alguna de las dos, si no se pueden leer o si son
 * iguales (un turno de 0 h o de 24 h exactas es casi siempre un error de
 * digitación y no conviene adivinarlo).
 *
 * Resultado redondeado a centésimas de hora.
 */
export function horasEntre(
  inicio: string | null | undefined,
  fin: string | null | undefined
): number | null {
  const a = aMinutos(inicio);
  const b = aMinutos(fin);
  if (a == null || b == null) return null;
  let mins = b - a;
  if (mins === 0) return null;
  if (mins < 0) mins += 24 * 60;
  return Math.round((mins / 60) * 100) / 100;
}

function aMinutos(hora: string | null | undefined): number | null {
  if (!hora) return null;
  const partes = hora.split(":");
  if (partes.length < 2) return null;
  const h = Number(partes[0]);
  const m = Number(partes[1]);
  if (!Number.isInteger(h) || !Number.isInteger(m)) return null;
  if (h < 0 || h > 23 || m < 0 || m > 59) return null;
  return h * 60 + m;
}

/**
 * Horas que se le cobran al cliente por un cargo de personal en un evento:
 * desde el inicio del montaje (o del evento si no hay montaje) hasta el fin
 * del evento. Es la jornada completa de quien trabaja el evento.
 */
export function horasJornadaEvento(params: {
  horaMontajeInicio?: string | null;
  horaInicio?: string | null;
  horaFin?: string | null;
}): number | null {
  const desde = params.horaMontajeInicio || params.horaInicio;
  return horasEntre(desde, params.horaFin);
}

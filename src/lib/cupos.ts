/** Horarios de turnos (F2.1.2): formato y cruces del mismo día. */

/** "18:00:00" → "18:00" */
export const hhmm = (t: string | null) => (t ? t.slice(0, 5) : "—");

/** ¿Se cruzan dos franjas del mismo día? (fin menor que inicio = pasa la medianoche) */
export function seCruzan(a1: string | null, a2: string | null, b1: string | null, b2: string | null): boolean {
  if (!a1 || !b1) return true; // sin horario no se puede descartar el cruce
  const min = (t: string) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3, 5));
  const tramo = (i: string, f: string | null): [number, number] => {
    const s = min(i);
    let e = f ? min(f) : s + 60;
    if (e <= s) e += 24 * 60;
    return [s, e];
  };
  const [s1, e1] = tramo(a1, a2);
  const [s2, e2] = tramo(b1, b2);
  return s1 < e2 && s2 < e1;
}

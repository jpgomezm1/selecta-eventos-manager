/**
 * F2.4.3 · horas de los tramos siempre en hora de Colombia (UTC−5 todo el año, sin horario de
 * verano), sin depender de la zona del navegador.
 */
const OFFSET_MS = -5 * 60 * 60 * 1000;
const DIAS = ["dom", "lun", "mar", "mié", "jue", "vie", "sáb"];
const MESES = ["ene", "feb", "mar", "abr", "may", "jun", "jul", "ago", "sep", "oct", "nov", "dic"];

/** Partes de la fecha en hora de Colombia. */
function partes(iso: string) {
  const d = new Date(new Date(iso).getTime() + OFFSET_MS);
  return {
    y: d.getUTCFullYear(),
    m: d.getUTCMonth(),
    d: d.getUTCDate(),
    dia: DIAS[d.getUTCDay()],
    hh: String(d.getUTCHours()).padStart(2, "0"),
    mm: String(d.getUTCMinutes()).padStart(2, "0"),
  };
}

const hora = (p: ReturnType<typeof partes>) => `${p.hh}:${p.mm}`;
const fecha = (p: ReturnType<typeof partes>) => `${p.dia} ${p.d} ${MESES[p.m]}`;

/** "sáb 19 dic · 12:00–15:00", o con las dos fechas si cruza la medianoche. */
export function formatVentana(ini: string | null, fin: string | null): string {
  if (!ini || !fin) return "Sin ventana";
  const a = partes(ini);
  const b = partes(fin);
  if (a.y === b.y && a.m === b.m && a.d === b.d) return `${fecha(a)} · ${hora(a)}–${hora(b)}`;
  return `${fecha(a)} ${hora(a)} – ${fecha(b)} ${hora(b)}`;
}

/** ISO → valor de <input type="datetime-local"> en hora de Colombia. */
export function aInputLocal(iso: string | null): string {
  if (!iso) return "";
  const p = partes(iso);
  return `${p.y}-${String(p.m + 1).padStart(2, "0")}-${String(p.d).padStart(2, "0")}T${p.hh}:${p.mm}`;
}

/** Valor de <input type="datetime-local"> (hora de Colombia) → ISO con zona. */
export function deInputLocal(valor: string): string {
  return `${valor.length === 16 ? `${valor}:00` : valor}-05:00`;
}

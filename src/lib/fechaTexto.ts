/**
 * Fecha escrita a mano en formato colombiano (dd/mm/aaaa) ↔ ISO (aaaa-mm-dd).
 * El campo nativo de fecha sigue el idioma del navegador (en uno en inglés pide mm/dd/aaaa),
 * así que los campos de fecha de la app escriben y muestran siempre dd/mm/aaaa.
 */

/** "2026-12-08" → "08/12/2026"; vacío o inválido → "". */
export function isoATexto(iso: string | null | undefined): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso ?? "");
  return m ? `${m[3]}/${m[2]}/${m[1]}` : "";
}

/** Pone las barras mientras se escribe: "0812" → "08/12", "08122026" → "08/12/2026". */
export function enmascararFecha(texto: string): string {
  const d = texto.replace(/\D/g, "").slice(0, 8);
  if (d.length <= 2) return d;
  if (d.length <= 4) return `${d.slice(0, 2)}/${d.slice(2)}`;
  return `${d.slice(0, 2)}/${d.slice(2, 4)}/${d.slice(4)}`;
}

/** "8/12/2026", "08-12-26", "08122026" → "2026-12-08". Año de dos dígitos = 20xx. Fecha imposible → null. */
export function textoAIso(texto: string): string | null {
  const t = texto.trim();
  if (!t) return null;
  let dd: number, mm: number, aa: number;
  const sep = /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{2}|\d{4})$/.exec(t);
  const pegado = /^(\d{2})(\d{2})(\d{4})$/.exec(t);
  if (sep) [dd, mm, aa] = [Number(sep[1]), Number(sep[2]), Number(sep[3])];
  else if (pegado) [dd, mm, aa] = [Number(pegado[1]), Number(pegado[2]), Number(pegado[3])];
  else return null;
  if (aa < 100) aa += 2000;
  const f = new Date(Date.UTC(aa, mm - 1, dd));
  if (f.getUTCFullYear() !== aa || f.getUTCMonth() !== mm - 1 || f.getUTCDate() !== dd) return null;
  return `${aa}-${String(mm).padStart(2, "0")}-${String(dd).padStart(2, "0")}`;
}

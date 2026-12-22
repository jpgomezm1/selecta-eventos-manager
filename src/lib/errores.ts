/**
 * Traduce errores de Supabase/Postgres/red a mensajes de negocio (F0.7.9).
 * Los mensajes que ya escribimos en español desde la base (RAISE EXCEPTION
 * con errcode 22023) se muestran tal cual.
 */
type ErrorLike = { code?: string; message?: string; details?: string } | null | undefined;

const POR_CODIGO: Record<string, string> = {
  "42501": "No tienes permiso para hacer esto. Si lo necesitas, pídeselo a un administrador.",
  "23505": "Ese registro ya existe.",
  "23503": "No se puede borrar: otros datos dependen de este registro.",
  "23502": "Falta un dato obligatorio.",
  "PGRST116": "No se encontró el registro. Puede que alguien lo haya borrado.",
  "PGRST301": "Tu sesión venció. Vuelve a iniciar sesión.",
};

/** Códigos con los que la base lanza mensajes escritos por nosotros (RAISE EXCEPTION). */
const PROPIOS = new Set(["22023", "P0001", "P0002", "P0099", "23P01"]);
const INTERNO = "Algo falló en el servidor. Intenta de nuevo y, si sigue pasando, avísale a un administrador.";

export function mensajeError(e: unknown): string {
  const err = e as ErrorLike;
  const msg = err?.message ?? (typeof e === "string" ? e : "");
  if (/Failed to fetch|NetworkError|Load failed|fetch failed/i.test(msg)) {
    return "No hay conexión con el servidor. Revisa el internet e intenta de nuevo.";
  }
  if (err?.code && PROPIOS.has(err.code) && msg) return msg; // reglas de negocio, ya en español
  if (err?.code && POR_CODIGO[err.code]) return POR_CODIGO[err.code];
  if (/JWT expired|invalid JWT/i.test(msg)) return POR_CODIGO.PGRST301;
  // QA2 #1 · cualquier otro código de Postgres o PostgREST es un error interno, en inglés: no se muestra.
  if (err?.code && /^([0-9A-Z]{5}|PGRST\d+)$/.test(err.code)) return INTERNO;
  return msg || "Algo salió mal. Intenta de nuevo.";
}

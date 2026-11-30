/**
 * Borrador local del cotizador (F0.7.11). Vive en el navegador de quien
 * cotiza: si sale de la página sin guardar (un clic en el menú, recargar),
 * al volver se le ofrece recuperarlo. Dura 7 días.
 */
const CLAVE = "cotizador-borrador-v1";
const VIGENCIA_MS = 7 * 24 * 3600 * 1000;

export type BorradorCotizador = {
  ts: number;
  valores: Record<string, unknown> & { nombre_cotizacion?: string };
  opciones: unknown[];
  activeKey: string;
  selectedCliente: unknown;
  selectedContacto: unknown;
  lugares: unknown[];
  currentStep: number;
};

export function leerBorrador(): BorradorCotizador | null {
  try {
    const raw = localStorage.getItem(CLAVE);
    if (!raw) return null;
    const b = JSON.parse(raw) as BorradorCotizador;
    if (!b?.ts || Date.now() - b.ts > VIGENCIA_MS) {
      localStorage.removeItem(CLAVE);
      return null;
    }
    return b;
  } catch {
    return null;
  }
}

export function guardarBorrador(b: BorradorCotizador): void {
  try {
    localStorage.setItem(CLAVE, JSON.stringify(b));
  } catch {
    /* sin almacenamiento disponible: no hay borrador, la app sigue igual */
  }
}

export function borrarBorrador(): void {
  try {
    localStorage.removeItem(CLAVE);
  } catch {
    /* nada que hacer */
  }
}

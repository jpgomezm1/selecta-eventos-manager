/**
 * Borrador local del cotizador (F0.7.11). Vive en el navegador de quien
 * cotiza: si sale de la página sin guardar (un clic en el menú, recargar),
 * al volver se le ofrece recuperarlo. Dura 7 días. Es de cada usuario: en un
 * computador compartido nadie ve el borrador de otro.
 */
const CLAVE_VIEJA = "cotizador-borrador-v1";
const clave = (usuario: string | null | undefined) => `cotizador-borrador-v2:${usuario ?? "sin-sesion"}`;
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
  /** Cómo va el IVA en la propuesta ("" = el del cliente). */
  modoIva?: string;
};

export function leerBorrador(usuario: string | null | undefined): BorradorCotizador | null {
  try {
    localStorage.removeItem(CLAVE_VIEJA); // el de antes no sabía de quién era
    const raw = localStorage.getItem(clave(usuario));
    if (!raw) return null;
    const b = JSON.parse(raw) as BorradorCotizador;
    if (!b?.ts || Date.now() - b.ts > VIGENCIA_MS) {
      localStorage.removeItem(clave(usuario));
      return null;
    }
    return b;
  } catch {
    return null;
  }
}

export function guardarBorrador(usuario: string | null | undefined, b: BorradorCotizador): void {
  try {
    localStorage.setItem(clave(usuario), JSON.stringify(b));
  } catch {
    /* sin almacenamiento disponible: no hay borrador, la app sigue igual */
  }
}

export function borrarBorrador(usuario: string | null | undefined): void {
  try {
    localStorage.removeItem(clave(usuario));
  } catch {
    /* nada que hacer */
  }
}

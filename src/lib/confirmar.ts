import type { ReactNode } from "react";

/**
 * Confirmación del sistema de diseño en reemplazo de `window.confirm` (F0.7.6/F0.7.7).
 *
 *   if (!(await confirmar({ title: `¿Eliminar "${nombre}"?`, destructive: true }))) return;
 *
 * Regla de la app: toda acción irreversible (borrar, cancelar, pagar) pasa por
 * aquí y nombra el objeto afectado. La muestra <ConfirmHost/>, montado en App.
 */
export interface ConfirmOptions {
  title: string;
  description?: ReactNode;
  confirmText?: string;
  cancelText?: string;
  destructive?: boolean;
}

type Oyente = (opts: ConfirmOptions, resolver: (v: boolean) => void) => void;
let oyente: Oyente | null = null;

export function _suscribirConfirmacion(fn: Oyente) {
  oyente = fn;
  return () => {
    if (oyente === fn) oyente = null;
  };
}

export function confirmar(opts: ConfirmOptions): Promise<boolean> {
  return new Promise((resolve) => {
    // Sin host montado (pruebas, páginas sueltas) se cae al confirm nativo.
    if (!oyente) return resolve(window.confirm(opts.title));
    oyente(opts, resolve);
  });
}

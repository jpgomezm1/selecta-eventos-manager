import { confirmar } from "@/lib/confirmar";

/**
 * Compatibilidad: la confirmación vive en `confirmar()` + <ConfirmHost/> (App).
 * `dialog` ya no hace falta renderizarlo; se deja en null para no romper usos.
 */
export function useConfirm() {
  return { confirm: confirmar, dialog: null };
}

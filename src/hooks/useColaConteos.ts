import { useEffect, useSyncExternalStore } from "react";
import { colaConteos, enviarConteosPendientes } from "@/integrations/supabase/apiConteos";
import { useAuth } from "@/hooks/useAuth";

/** Lo que hay en la cola local, reactivo. */
export function useConteosEnCola() {
  return useSyncExternalStore(
    (f) => colaConteos.suscribir(f),
    () => JSON.stringify(colaConteos.listar().map((c) => [c.client_id, c.intentos, c.rechazo ?? ""])),
    () => "[]"
  );
}

/**
 * Reintento de los conteos guardados en el teléfono (F1.3.7): al abrir la app,
 * al volver la señal y cada 30 s mientras haya algo pendiente. Va montado una
 * sola vez en el layout autenticado.
 */
export function useReintentoConteos() {
  const { user } = useAuth();
  useEffect(() => {
    if (!user) return;
    const intentar = () => {
      if (colaConteos.listar().some((c) => !c.rechazo)) enviarConteosPendientes().catch(() => {});
    };
    intentar();
    window.addEventListener("online", intentar);
    const t = window.setInterval(intentar, 30_000);
    return () => {
      window.removeEventListener("online", intentar);
      window.clearInterval(t);
    };
  }, [user]);
}

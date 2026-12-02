/**
 * T.2.1 · errores del navegador a la tabla `errores_cliente` (con usuario y ruta), sin servicios externos.
 * Se descartan los repetidos (mismo mensaje en el último minuto) y el ruido conocido del navegador.
 */

const RUIDO = [/ResizeObserver loop/i, /Script error\.?$/i, /Loading chunk \d+ failed/i, /Failed to fetch dynamically imported module/i];
const VENTANA_MS = 60_000;

export function debeRegistrar(mensaje: string, vistos: Map<string, number>, ahora = Date.now()): boolean {
  const m = mensaje.trim();
  if (!m || RUIDO.some((r) => r.test(m))) return false;
  const antes = vistos.get(m);
  if (antes != null && ahora - antes < VENTANA_MS) return false;
  vistos.set(m, ahora);
  if (vistos.size > 200) vistos.delete(vistos.keys().next().value as string);
  return true;
}

export function textoError(e: unknown): { mensaje: string; pila: string | null } {
  if (e instanceof Error) return { mensaje: `${e.name}: ${e.message}`, pila: e.stack ?? null };
  if (typeof e === "string") return { mensaje: e, pila: null };
  try {
    return { mensaje: JSON.stringify(e), pila: null };
  } catch {
    return { mensaje: String(e), pila: null };
  }
}

/** Instala los escuchas globales. `enviar` recibe el error ya filtrado (ruta incluida). */
export function instalarRegistroErrores(enviar: (e: { ruta: string; mensaje: string; pila: string | null; navegador: string }) => Promise<unknown>) {
  if (typeof window === "undefined") return;
  const vistos = new Map<string, number>();
  const registrar = (e: unknown) => {
    const { mensaje, pila } = textoError(e);
    if (!debeRegistrar(mensaje, vistos)) return;
    enviar({ ruta: window.location.pathname, mensaje, pila, navegador: navigator.userAgent }).catch(() => {});
  };
  window.addEventListener("error", (ev) => registrar(ev.error ?? ev.message));
  window.addEventListener("unhandledrejection", (ev) => registrar(ev.reason));
}

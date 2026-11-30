/**
 * Cola local de conteos (F1.3.7): el conteo en sitio se hace muchas veces sin
 * señal. Se guarda en el teléfono (localStorage) y se envía cuando hay red.
 * Cada conteo lleva un client_id generado aquí: reintentar nunca duplica,
 * porque fn_registrar_conteo es idempotente por ese id.
 */

export interface ItemConteo {
  menaje_id: string;
  nombre: string;
  despachado: number;
  buenos: number;
  rotos: number;
  nota?: string;
  /** Foto comprimida (data URL JPEG) mientras no se haya subido. */
  foto?: string;
}

export interface ConteoPendiente {
  client_id: string;
  /** "sitio" (al recoger) o "recepcion" (al llegar al evento, F1.4.2). Por defecto sitio. */
  tipo?: "sitio" | "recepcion";
  remision_id: string;
  numero: string;
  nombre_evento: string;
  contado_nombre: string;
  cliente_nombre: string;
  firma_cliente: string | null;
  cliente_acepta: boolean;
  observaciones: string;
  contado_at: string;
  items: ItemConteo[];
  intentos: number;
  /** Rechazado por la base (no se reintenta solo). */
  rechazo?: string;
  ultimo_error?: string;
}

export interface Almacen {
  getItem(k: string): string | null;
  setItem(k: string, v: string): void;
  removeItem(k: string): void;
}

export interface Enviador {
  subirFoto(ruta: string, dataUrl: string): Promise<void>;
  registrar(c: ConteoPendiente, fotos: Record<string, string>): Promise<void>;
}

const CLAVE = "selecta.conteos.cola";

export function perdidos(i: Pick<ItemConteo, "despachado" | "buenos" | "rotos">): number {
  return Math.max(0, i.despachado - i.buenos - i.rotos);
}

export function rutaFoto(c: Pick<ConteoPendiente, "remision_id" | "client_id">, menajeId: string): string {
  return `conteos/${c.remision_id}/${c.client_id}/${menajeId}.jpg`;
}

/** Un error "de la base" (permiso o validación) no se arregla reintentando. */
export function esRechazo(e: unknown): boolean {
  const code = (e as { code?: string } | null)?.code ?? "";
  return ["22023", "42501", "P0001", "23514", "23505"].includes(code);
}

function mensaje(e: unknown): string {
  if (e && typeof e === "object" && "message" in e) return String((e as { message: unknown }).message);
  return String(e);
}

export function crearCola(almacen: Almacen) {
  const oyentes = new Set<() => void>();
  const leer = (): ConteoPendiente[] => {
    try {
      return JSON.parse(almacen.getItem(CLAVE) ?? "[]") as ConteoPendiente[];
    } catch {
      return [];
    }
  };
  const escribir = (lista: ConteoPendiente[]) => {
    if (lista.length) almacen.setItem(CLAVE, JSON.stringify(lista));
    else almacen.removeItem(CLAVE);
    oyentes.forEach((f) => f());
  };
  let enviando: Promise<{ enviados: number; pendientes: number }> | null = null;

  return {
    listar: leer,
    suscribir(f: () => void) {
      oyentes.add(f);
      return () => oyentes.delete(f);
    },
    encolar(c: ConteoPendiente) {
      escribir([...leer().filter((x) => x.client_id !== c.client_id), c]);
    },
    quitar(clientId: string) {
      escribir(leer().filter((x) => x.client_id !== clientId));
    },
    /** Reintentar un rechazado después de corregir algo afuera (p. ej. permisos). */
    reactivar(clientId: string) {
      escribir(leer().map((x) => (x.client_id === clientId ? { ...x, rechazo: undefined } : x)));
    },
    enviarPendientes(enviador: Enviador): Promise<{ enviados: number; pendientes: number }> {
      if (enviando) return enviando;
      enviando = (async () => {
        let enviados = 0;
        for (const c of leer()) {
          if (c.rechazo) continue;
          try {
            const fotos: Record<string, string> = {};
            for (const it of c.items) {
              if (!it.foto) continue;
              const ruta = rutaFoto(c, it.menaje_id);
              try {
                await enviador.subirFoto(ruta, it.foto);
              } catch (e) {
                // Subida de un intento anterior que sí llegó: sirve igual.
                if (!/exist|duplicate/i.test(mensaje(e))) throw e;
              }
              fotos[it.menaje_id] = ruta;
            }
            await enviador.registrar(c, fotos);
            this.quitar(c.client_id);
            enviados++;
          } catch (e) {
            const lista = leer().map((x) =>
              x.client_id === c.client_id
                ? { ...x, intentos: x.intentos + 1, ultimo_error: mensaje(e), rechazo: esRechazo(e) ? mensaje(e) : undefined }
                : x
            );
            escribir(lista);
          }
        }
        return { enviados, pendientes: leer().filter((x) => !x.rechazo).length };
      })().finally(() => {
        enviando = null;
      });
      return enviando;
    },
  };
}

export type ColaConteos = ReturnType<typeof crearCola>;

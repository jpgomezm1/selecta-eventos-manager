/**
 * Borradores en el celular (IndexedDB): lo que el conductor lleva de una parada (foto, firma, quién recibe,
 * lo que ya revisó de la carga) sobrevive a que se caiga la señal o se recargue la página.
 * Si IndexedDB no está disponible (modo privado), funciona en memoria.
 */

const BD = "selecta-movil";
const ALMACEN = "borradores";
const memoria = new Map<string, unknown>();

function abrir(): Promise<IDBDatabase | null> {
  if (typeof indexedDB === "undefined") return Promise.resolve(null);
  return new Promise((resolve) => {
    try {
      const r = indexedDB.open(BD, 1);
      r.onupgradeneeded = () => r.result.createObjectStore(ALMACEN);
      r.onsuccess = () => resolve(r.result);
      r.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

async function operar<T>(modo: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest): Promise<T | null> {
  const bd = await abrir();
  if (!bd) return null;
  return new Promise((resolve) => {
    try {
      const req = fn(bd.transaction(ALMACEN, modo).objectStore(ALMACEN));
      req.onsuccess = () => resolve((req.result as T) ?? null);
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

export async function leerBorrador<T>(clave: string): Promise<T | null> {
  const v = await operar<T>("readonly", (s) => s.get(clave));
  return v ?? ((memoria.get(clave) as T) ?? null);
}

export async function guardarBorrador<T>(clave: string, valor: T): Promise<void> {
  memoria.set(clave, valor);
  await operar("readwrite", (s) => s.put(valor, clave));
}

export async function borrarBorrador(clave: string): Promise<void> {
  memoria.delete(clave);
  await operar("readwrite", (s) => s.delete(clave));
}

/** Lo que se guarda de cada parada mientras el conductor la cierra. */
export interface BorradorParada {
  foto?: Blob | null;
  firma?: string | null;
  recibe?: string;
  nota?: string;
  revisados?: string[];
}

export const claveParada = (paradaId: string) => `parada:${paradaId}`;

/**
 * Qué falta para poder cerrar una entrega o recogida: foto o firma (F3.2.2). Quién recibe es opcional.
 * Recorrido #82: si hay lista de lo que se lleva, hay que revisarla toda o escribir la novedad (qué faltó).
 */
export function faltaParaCerrar(b: BorradorParada, totalItems = 0): string[] {
  const falta: string[] = [];
  if (!b.foto && !b.firma) falta.push("foto o firma");
  const revisados = b.revisados?.length ?? 0;
  if (totalItems > 0 && revisados < totalItems && !b.nota?.trim()) falta.push(`revisar lo que llevas (${revisados} de ${totalItems}) o escribir qué faltó`);
  return falta;
}

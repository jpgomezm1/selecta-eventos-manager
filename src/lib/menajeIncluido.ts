import type { CotizacionItemsState } from "@/types/cotizador";

/**
 * Menaje incluido o cobrado aparte, por opción (A9). Incluido: las líneas de menaje quedan en $0 y no
 * suman al total; la base hace lo mismo con un trigger. Al volver a "cobrado aparte" cada línea toma
 * otra vez su precio (el de la lista del cliente o el del catálogo, según quien llame).
 */
export function aplicarMenajeIncluido(
  items: CotizacionItemsState,
  incluido: boolean,
  precioDe: (menajeId: string) => number
): CotizacionItemsState {
  return {
    ...items,
    menaje_incluido: incluido,
    menaje: (items.menaje ?? []).map((m) => ({
      ...m,
      precio_alquiler: incluido ? 0 : precioDe(m.menaje_id),
    })),
  };
}

/**
 * Recorrido #14 · cantidad con la que entra un artículo de menaje al cotizar.
 * Lo que se pone en la mesa por cada invitado (platos, copas, vasos, cubiertos, servilletas, platos base,
 * tazas) entra con los invitados; el resto (mobiliario, decoración, bandejas) entra con 1.
 */
const POR_INVITADO = /^(platos|base|copas|copita|vasos|cubiertos|tazas|servilletas|bowls)/i;

export function esPorInvitado(categoria: string | null | undefined): boolean {
  return POR_INVITADO.test((categoria ?? "").trim());
}

export function cantidadInicialMenaje(categoria: string | null | undefined, invitados: number | null | undefined): number {
  const n = Math.floor(Number(invitados) || 0);
  return esPorInvitado(categoria) && n > 0 ? n : 1;
}

/**
 * Recorrido #14 · cantidad con la que entra un artículo de menaje al cotizar.
 * Lo que se pone en la mesa por cada invitado (platos, copas, vasos, cubiertos, servilletas, tazas) entra con
 * los invitados; el resto (mobiliario, decoración, bases, bowls, bandejas) entra con 1.
 * Misma regla que la base al cambiar invitados: _fn_menaje_es_por_invitado.
 */
const POR_INVITADO = /^(platos|copas|copita|vasos|cubiertos|tazas|servilletas|vajilla|cristaler|cuberter|sillas)/i;

export function esPorInvitado(categoria: string | null | undefined): boolean {
  return POR_INVITADO.test((categoria ?? "").trim());
}

export function cantidadInicialMenaje(categoria: string | null | undefined, invitados: number | null | undefined): number {
  const n = Math.floor(Number(invitados) || 0);
  return esPorInvitado(categoria) && n > 0 ? n : 1;
}

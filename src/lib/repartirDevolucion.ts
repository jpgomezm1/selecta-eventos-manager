/**
 * Recorrido #71 · devolución en bloque. Bodega cuenta de una vez todo lo que llegó en los camiones
 * (varios eventos) y la app lo reparte entre las remisiones: cada pieza se reparte en proporción a lo
 * que cada evento debía devolver (resto mayor, nunca más de lo esperado). Primero los buenos, luego
 * los rotos; lo que no alcanza queda como perdido del evento. Si la pieza solo estaba en un evento,
 * el reparto es exacto.
 */
export interface RemisionEsperada {
  remision_id: string;
  esperado: Record<string, number>; // menaje_id → unidades que debían volver
}
export interface Contado {
  buenos: number;
  rotos: number;
}
export interface RepartoRemision {
  remision_id: string;
  items: { menaje_id: string; buenos: number; rotos: number; perdidos: number }[];
}

/** Reparte `total` en proporción a `pesos` (enteros, resto mayor) sin pasar de cada tope. */
export function repartirProporcional(total: number, topes: number[]): number[] {
  const suma = topes.reduce((a, b) => a + b, 0);
  const t = Math.max(0, Math.min(Math.floor(total), suma));
  if (suma === 0) return topes.map(() => 0);
  const exactos = topes.map((p) => (t * p) / suma);
  const base = exactos.map((x, i) => Math.min(Math.floor(x), topes[i]));
  let resto = t - base.reduce((a, b) => a + b, 0);
  const orden = exactos.map((x, i) => [x - Math.floor(x), i] as const).sort((a, b) => b[0] - a[0] || a[1] - b[1]);
  while (resto > 0) {
    let avanzo = false;
    for (const [, i] of orden) {
      if (resto === 0) break;
      if (base[i] < topes[i]) { base[i]++; resto--; avanzo = true; }
    }
    if (!avanzo) break;
  }
  return base;
}

export function repartirDevolucion(remisiones: RemisionEsperada[], contado: Record<string, Contado>): RepartoRemision[] {
  const salida = remisiones.map((r) => ({ remision_id: r.remision_id, items: [] as RepartoRemision["items"] }));
  const piezas = new Set(remisiones.flatMap((r) => Object.keys(r.esperado)));
  for (const m of piezas) {
    const esperado = remisiones.map((r) => r.esperado[m] ?? 0);
    const c = contado[m] ?? { buenos: 0, rotos: 0 };
    const buenos = repartirProporcional(c.buenos, esperado);
    const rotos = repartirProporcional(c.rotos, esperado.map((e, i) => e - buenos[i]));
    esperado.forEach((e, i) => {
      if (e > 0) salida[i].items.push({ menaje_id: m, buenos: buenos[i], rotos: rotos[i], perdidos: e - buenos[i] - rotos[i] });
    });
  }
  return salida;
}

/** Lo contado que excede lo esperado (llegó algo que no salió en estas remisiones). */
export function sobrantes(remisiones: RemisionEsperada[], contado: Record<string, Contado>): Record<string, number> {
  const out: Record<string, number> = {};
  for (const [m, c] of Object.entries(contado)) {
    const esp = remisiones.reduce((a, r) => a + (r.esperado[m] ?? 0), 0);
    const extra = c.buenos + c.rotos - esp;
    if (extra > 0) out[m] = extra;
  }
  return out;
}

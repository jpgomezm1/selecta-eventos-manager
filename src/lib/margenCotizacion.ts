/**
 * Margen estimado de alimentos en la cotización (F1.1.7): costo de las recetas
 * contra el precio cotizado de los platos. Solo alimentos, porque es la línea
 * con costo real en la app (personal, transporte y menaje se costean al
 * ejecutar el evento).
 */
export interface MargenAlimentos {
  ventas: number;
  costo: number;
  /** null si no hay ventas de platos */
  margenPct: number | null;
  /** platos cotizados cuyo costo de receta es 0 (dato incompleto) */
  platosSinCosto: number;
  bajoMeta: boolean;
}

export function margenAlimentos(
  platos: Array<{ plato_id: string; precio_unitario: number; cantidad: number }>,
  costoPorPlato: Map<string, number>,
  metaPct: number
): MargenAlimentos {
  let ventas = 0;
  let costo = 0;
  let platosSinCosto = 0;
  for (const p of platos) {
    const cant = Number(p.cantidad) || 0;
    ventas += (Number(p.precio_unitario) || 0) * cant;
    const unit = costoPorPlato.get(p.plato_id) ?? 0;
    if (unit <= 0) platosSinCosto++;
    costo += unit * cant;
  }
  const margenPct = ventas > 0 ? ((ventas - costo) / ventas) * 100 : null;
  return {
    ventas,
    costo,
    margenPct,
    platosSinCosto,
    bajoMeta: margenPct !== null && platosSinCosto === 0 && margenPct < metaPct,
  };
}

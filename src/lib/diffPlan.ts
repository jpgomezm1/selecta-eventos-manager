/**
 * F3.1.5 · qué cambió entre el plan aprobado de un día y el plan recalculado. Se comparan las entregas y
 * recogidas por tramo (las cargas y el regreso a la base se derivan de ellas).
 */
export interface ParadaComparable {
  tipo: string;
  tramo: string | null;
  evento: string | null;
  lugar: string;
  llegada: number;
}

export interface RutaComparable {
  vehiculo: string;
  paradas: ParadaComparable[];
}

export type TipoCambio = "nuevo" | "quitado" | "sin_camion" | "camion" | "hora";

export interface Cambio {
  tipo: TipoCambio;
  tramo: string;
  evento: string;
  lugar: string;
  detalle: string;
}

const TOLERANCIA_MIN = 15;
const horaColombia = (ms: number) => new Date(ms - 5 * 3_600_000).toISOString().slice(11, 16);

function indice(rutas: RutaComparable[]) {
  const m = new Map<string, ParadaComparable & { vehiculo: string }>();
  for (const r of rutas)
    for (const p of r.paradas) {
      if (!p.tramo || p.tipo === "cargue" || p.tipo === "regreso") continue;
      const k = `${p.tramo}|${p.tipo}`;
      if (!m.has(k)) m.set(k, { ...p, vehiculo: r.vehiculo }); // con varios viajes, cuenta el primero
    }
  return m;
}

export function diffPlan(aprobado: RutaComparable[], actual: RutaComparable[], sinCamion: Array<{ tramo: string; evento: string; lugar: string }> = []): Cambio[] {
  const antes = indice(aprobado);
  const ahora = indice(actual);
  const sinCamionSet = new Set(sinCamion.map((s) => s.tramo));
  const cambios: Cambio[] = [];

  for (const [k, p] of ahora) {
    const a = antes.get(k);
    if (!a) {
      cambios.push({ tipo: "nuevo", tramo: p.tramo!, evento: p.evento ?? "", lugar: p.lugar, detalle: `Nuevo en ${p.vehiculo} a las ${horaColombia(p.llegada)}` });
      continue;
    }
    if (a.vehiculo !== p.vehiculo) {
      cambios.push({ tipo: "camion", tramo: p.tramo!, evento: p.evento ?? "", lugar: p.lugar, detalle: `${a.vehiculo} → ${p.vehiculo}` });
    }
    if (Math.abs(a.llegada - p.llegada) >= TOLERANCIA_MIN * 60_000) {
      cambios.push({ tipo: "hora", tramo: p.tramo!, evento: p.evento ?? "", lugar: p.lugar, detalle: `${horaColombia(a.llegada)} → ${horaColombia(p.llegada)}` });
    }
  }
  for (const [k, a] of antes) {
    if (ahora.has(k)) continue;
    if (sinCamionSet.has(a.tramo!)) {
      cambios.push({ tipo: "sin_camion", tramo: a.tramo!, evento: a.evento ?? "", lugar: a.lugar, detalle: `Iba en ${a.vehiculo}; ahora no cabe en ningún camión` });
    } else {
      cambios.push({ tipo: "quitado", tramo: a.tramo!, evento: a.evento ?? "", lugar: a.lugar, detalle: `Ya no va (iba en ${a.vehiculo} a las ${horaColombia(a.llegada)})` });
    }
  }
  const orden: Record<TipoCambio, number> = { sin_camion: 0, nuevo: 1, quitado: 2, camion: 3, hora: 4 };
  return cambios.sort((x, y) => orden[x.tipo] - orden[y.tipo] || x.evento.localeCompare(y.evento));
}

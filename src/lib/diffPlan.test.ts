import { describe, expect, it } from "vitest";
import { diffPlan, type RutaComparable } from "./diffPlan";

const h = (hh: number, mm = 0) => Date.parse(`2026-12-19T${String(hh).padStart(2, "0")}:${String(mm).padStart(2, "0")}:00-05:00`);
const ruta = (vehiculo: string, ...paradas: Array<[string, string, number]>): RutaComparable => ({
  vehiculo,
  paradas: paradas.flatMap(([tipo, tramo, llegada]) => [
    { tipo: "cargue", tramo, evento: `ev-${tramo}`, lugar: "Bodega", llegada: llegada - 3_600_000 },
    { tipo, tramo, evento: `ev-${tramo}`, lugar: `lugar-${tramo}`, llegada },
  ]),
});

describe("replanificación: cambios frente al plan aprobado (F3.1.5)", () => {
  it("sin cambios no hay diferencias (las cargas y movimientos menores a 15 min no cuentan)", () => {
    const aprobado = [ruta("C1", ["entrega_bodega", "a", h(12)])];
    const actual = [ruta("C1", ["entrega_bodega", "a", h(12, 10)])];
    expect(diffPlan(aprobado, actual)).toEqual([]);
  });

  it("detecta tramo nuevo, quitado, cambio de camión y de hora", () => {
    const aprobado = [ruta("C1", ["entrega_bodega", "a", h(12)], ["recogida", "b", h(23)]), ruta("C2", ["entrega_cocina", "c", h(17)])];
    const actual = [ruta("C1", ["entrega_bodega", "a", h(13)]), ruta("C2", ["entrega_cocina", "c", h(17)], ["recogida", "b", h(23)], ["entrega_bodega", "d", h(10)])];
    const tipos = diffPlan(aprobado, actual).map((c) => `${c.tipo}:${c.tramo}:${c.detalle}`);
    expect(tipos).toEqual([
      "nuevo:d:Nuevo en C2 a las 10:00",
      "camion:b:C1 → C2",
      "hora:a:12:00 → 13:00",
    ]);
  });

  it("un tramo que iba y ahora no cabe se distingue de uno que ya no va", () => {
    const aprobado = [ruta("C1", ["entrega_bodega", "a", h(12)], ["entrega_bodega", "b", h(15)])];
    const actual: RutaComparable[] = [];
    const cambios = diffPlan(aprobado, actual, [{ tramo: "a", evento: "ev-a", lugar: "lugar-a" }]);
    expect(cambios.map((c) => c.tipo)).toEqual(["sin_camion", "quitado"]);
  });
});

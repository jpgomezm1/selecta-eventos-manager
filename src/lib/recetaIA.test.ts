import { describe, expect, it } from "vitest";
import { armarReceta, extraerJson, type InsumoReceta } from "./recetaIA";

const ins = (id: string, nombre: string): InsumoReceta => ({ id, nombre, unidad: "gr", costo_por_unidad: 10, con_factura: true, es_preparacion: false });
const insumos = [ins("a", "Pollo"), ins("b", "Sal"), ins("c", "Ajo")];

describe("receta armada por la IA", () => {
  it("lee el JSON aunque venga envuelto en texto", () => {
    expect(extraerJson('```json\n{"nombre":"X"}\n```')).toEqual({ nombre: "X" });
    expect(() => extraerJson("no sé")).toThrow();
  });

  it("descarta números fuera de la lista y cantidades en cero, y suma repetidos", () => {
    const r = armarReceta(
      { nombre: " Pollo al ajo ", porciones: 8, ingredientes: [{ n: 1, cantidad: 1000 }, { n: 3, cantidad: 20 }, { n: 3, cantidad: 10 }, { n: 9, cantidad: 5 }, { n: 2, cantidad: 0 }] },
      insumos,
      10
    );
    expect(r.nombre).toBe("Pollo al ajo");
    expect(r.porciones).toBe(8);
    expect(r.lineas.map((l) => [l.insumo.id, l.cantidad])).toEqual([["a", 1000], ["c", 30]]);
  });

  it("si la IA no dice porciones, usa las pedidas", () => {
    expect(armarReceta({ ingredientes: [] }, insumos, 12).porciones).toBe(12);
  });
});

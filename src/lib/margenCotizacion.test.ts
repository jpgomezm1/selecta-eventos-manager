import { describe, expect, it } from "vitest";
import { margenAlimentos } from "./margenCotizacion";

describe("margen estimado de alimentos (F1.1.7)", () => {
  const costos = new Map([["a", 5_000], ["b", 0]]);
  it("calcula el margen y lo compara con la meta", () => {
    const m = margenAlimentos([{ plato_id: "a", precio_unitario: 8_000, cantidad: 100 }], costos, 43);
    expect(Math.round(m.margenPct!)).toBe(38);
    expect(m.bajoMeta).toBe(true);
  });
  it("platos sin costo: no se alarma, se avisa que el dato está incompleto", () => {
    const m = margenAlimentos([{ plato_id: "b", precio_unitario: 8_000, cantidad: 10 }], costos, 43);
    expect(m.platosSinCosto).toBe(1);
    expect(m.bajoMeta).toBe(false);
  });
  it("sin platos no hay margen", () => expect(margenAlimentos([], costos, 43).margenPct).toBeNull());
});

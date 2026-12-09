import { describe, expect, it } from "vitest";
import { repartirDevolucion, repartirProporcional, sobrantes } from "./repartirDevolucion";

describe("repartirProporcional", () => {
  it("reparte por resto mayor sin pasar topes", () => {
    expect(repartirProporcional(10, [20, 10])).toEqual([7, 3]);
    expect(repartirProporcional(30, [20, 10])).toEqual([20, 10]);
    expect(repartirProporcional(50, [20, 10])).toEqual([20, 10]);
    expect(repartirProporcional(0, [5, 5])).toEqual([0, 0]);
    expect(repartirProporcional(3, [0, 0])).toEqual([0, 0]);
  });
});

describe("repartirDevolucion (recorrido #71)", () => {
  const rem = [
    { remision_id: "A", esperado: { copa: 80, flauta: 11 } },
    { remision_id: "B", esperado: { copa: 40 } },
  ];
  it("pieza de un solo evento: exacto", () => {
    const r = repartirDevolucion(rem, { copa: { buenos: 120, rotos: 0 }, flauta: { buenos: 9, rotos: 1 } });
    expect(r[0].items.find((i) => i.menaje_id === "flauta")).toEqual({ menaje_id: "flauta", buenos: 9, rotos: 1, perdidos: 1 });
  });
  it("pieza compartida: el faltante se reparte en proporción", () => {
    const r = repartirDevolucion(rem, { copa: { buenos: 114, rotos: 3 }, flauta: { buenos: 11, rotos: 0 } });
    const a = r[0].items.find((i) => i.menaje_id === "copa")!;
    const b = r[1].items.find((i) => i.menaje_id === "copa")!;
    expect(a.buenos + b.buenos).toBe(114);
    expect(a.rotos + b.rotos).toBe(3);
    expect(a.perdidos + b.perdidos).toBe(3);
    expect(a.buenos).toBe(76);
    expect(b.buenos).toBe(38);
  });
  it("nada contado: todo perdido; lo de más se reporta", () => {
    const r = repartirDevolucion(rem, {});
    expect(r[1].items[0]).toEqual({ menaje_id: "copa", buenos: 0, rotos: 0, perdidos: 40 });
    expect(sobrantes(rem, { copa: { buenos: 125, rotos: 0 } })).toEqual({ copa: 5 });
  });
});

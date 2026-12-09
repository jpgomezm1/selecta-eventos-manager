import { describe, expect, it } from "vitest";
import { faltaPorHacer } from "./produccionTanda";

describe("faltaPorHacer (recorrido #48)", () => {
  it("una preparación producida y guardada en nevera no se cuenta dos veces", () => {
    expect(faltaPorHacer({ cantidad: 12000, producido: 11500, en_curso: 0, en_nevera: 11500 })).toBe(500);
  });
  it("lo que había en nevera de antes cubre", () => {
    expect(faltaPorHacer({ cantidad: 1000, producido: 0, en_curso: 0, en_nevera: 1200 })).toBe(0);
  });
  it("lo que está en una tanda empezada no se vuelve a pedir", () => {
    expect(faltaPorHacer({ cantidad: 100, producido: 20, en_curso: 50, en_nevera: null })).toBe(30);
  });
});

import { describe, expect, it } from "vitest";
import { aplicarMenajeIncluido } from "./menajeIncluido";
import type { CotizacionItemsState } from "@/types/cotizador";

const items: CotizacionItemsState = {
  platos: [],
  personal: [],
  transportes: [],
  menaje: [
    { menaje_id: "copa", nombre: "Copa", precio_alquiler: 1500, cantidad: 100 },
    { menaje_id: "mantel", nombre: "Mantel", precio_alquiler: 13500, cantidad: 10 },
  ],
};
const catalogo: Record<string, number> = { copa: 1500, mantel: 13500 };

describe("menaje incluido (A9)", () => {
  it("incluido deja las líneas en $0 y marca la opción", () => {
    const r = aplicarMenajeIncluido(items, true, (id) => catalogo[id]);
    expect(r.menaje_incluido).toBe(true);
    expect(r.menaje.map((m) => m.precio_alquiler)).toEqual([0, 0]);
    expect(r.menaje.map((m) => m.cantidad)).toEqual([100, 10]);
  });
  it("cobrado aparte devuelve el precio de cada línea", () => {
    const incl = aplicarMenajeIncluido(items, true, (id) => catalogo[id]);
    const r = aplicarMenajeIncluido(incl, false, (id) => catalogo[id]);
    expect(r.menaje_incluido).toBe(false);
    expect(r.menaje.map((m) => m.precio_alquiler)).toEqual([1500, 13500]);
  });
});

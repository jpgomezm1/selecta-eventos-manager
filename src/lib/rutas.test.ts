import { describe, expect, it } from "vitest";
import { clavePar, distanciaM, planearPiernas, totalizar, type ResultadoPierna } from "./rutas";

const cocina = { lat: 6.2108394, lng: -75.568687 };
const bodega = { lat: 6.1784773, lng: -75.4404994 };
const forest = { lat: 6.1412, lng: -75.4251 };

describe("recorrido de un tramo (F2.4.4)", () => {
  it("entrega de bodega con 2 viajes: base→bodega, 2 cargados, 1 regreso vacío y vuelta a la base", () => {
    const p = planearPiernas({ tipo: "entrega_bodega", viajes: 2, base: cocina, deposito: bodega, lugar: forest });
    expect(p.map((x) => [x.veces, x.cargado])).toEqual([[1, false], [2, true], [1, false], [1, false]]);
  });

  it("la comida sale de la cocina, que es la base: no hay pierna base→cocina", () => {
    const p = planearPiernas({ tipo: "entrega_cocina", viajes: 1, base: cocina, deposito: cocina, lugar: forest });
    expect(p).toHaveLength(2);
    expect(p[0]).toMatchObject({ desde: cocina, hasta: forest, cargado: true, veces: 1 });
    expect(p[1]).toMatchObject({ desde: forest, hasta: cocina, cargado: false });
  });

  it("la recogida va vacía al lugar y cargada a la bodega", () => {
    const p = planearPiernas({ tipo: "recogida", viajes: 1, base: cocina, deposito: bodega, lugar: forest });
    expect(p.map((x) => [x.desde, x.hasta, x.cargado])).toEqual([
      [cocina, forest, false],
      [forest, bodega, true],
      [bodega, cocina, false],
    ]);
  });

  it("suma km cargados y vacíos con sus repeticiones", () => {
    const piernas = planearPiernas({ tipo: "entrega_bodega", viajes: 2, base: cocina, deposito: bodega, lugar: forest });
    const rutas = new Map<string, ResultadoPierna>([
      [clavePar(cocina, bodega), { km: 35.8, minutos: 50 }],
      [clavePar(bodega, forest), { km: 9, minutos: 15, polilinea: "abc" }],
      [clavePar(forest, bodega), { km: 9.2, minutos: 16 }],
      [clavePar(forest, cocina), { km: 40, minutos: 60 }],
    ]);
    expect(totalizar(piernas, rutas)).toEqual({ kmCargado: 18, kmVacio: 85, minutos: 50 + 30 + 16 + 60, polilineas: ["abc"] });
  });

  it("como el Excel (sin la base): ida cargada y regreso, tantas veces como viajes", () => {
    const p = planearPiernas({ tipo: "entrega_bodega", viajes: 2, base: cocina, deposito: bodega, lugar: forest, incluirBase: false });
    expect(p.map((x) => [x.desde, x.hasta, x.veces, x.cargado])).toEqual([
      [bodega, forest, 2, true],
      [forest, bodega, 2, false],
    ]);
  });

  it("distancia en línea recta entre la cocina y la bodega ≈ 15 km", () => {
    expect(Math.round(distanciaM(cocina, bodega) / 1000)).toBe(15);
  });
});

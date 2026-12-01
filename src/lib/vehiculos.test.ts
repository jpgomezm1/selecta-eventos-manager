import { describe, expect, it } from "vitest";
import { capacidadUtil, viajesNecesarios } from "./vehiculos";

const camion = { capacidad_m3: 14, factor_llenado: 0.85 };

describe("vehículos (F2.4.1)", () => {
  it("el camión mediano de 14 m³ al 85 % lleva 11,9 m³ útiles", () => {
    expect(capacidadUtil(camion)).toBe(11.9);
  });
  it("una boda de 100 (≈ 11–15 m³) necesita 1 o 2 viajes", () => {
    expect(viajesNecesarios(11, camion)).toBe(1);
    expect(viajesNecesarios(15, camion)).toBe(2);
    expect(viajesNecesarios(0, camion)).toBe(0);
  });
});

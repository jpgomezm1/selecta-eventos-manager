import { describe, expect, it } from "vitest";
import { cuandoPrueba } from "./pruebaMenu";

describe("prueba de menú", () => {
  it("muestra el día sin correrse por la zona horaria", () => {
    expect(cuandoPrueba({ fecha: "2027-01-15", hora: "11:00" })).toBe("viernes 15 de enero · 11:00");
    expect(cuandoPrueba({ fecha: "2027-01-15", hora: null })).toBe("viernes 15 de enero");
  });
});

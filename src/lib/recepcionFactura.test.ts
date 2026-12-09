import { describe, expect, it } from "vitest";
import { mismoNumeroDocumento } from "./recepcionFactura";

describe("mismoNumeroDocumento (recorrido #36)", () => {
  it("ignora espacios, guiones, mayúsculas y ceros a la izquierda", () => {
    expect(mismoNumeroDocumento("FE 1234", "fe-0001234")).toBe(true);
    expect(mismoNumeroDocumento("1234", "FE1234")).toBe(true);
    expect(mismoNumeroDocumento("FE1234", "FV1234")).toBe(false);
    expect(mismoNumeroDocumento("FE1234", "FE12345")).toBe(false);
    expect(mismoNumeroDocumento("", "FE1")).toBe(false);
  });
});

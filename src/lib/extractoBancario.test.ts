import { describe, expect, it } from "vitest";
import { leerExtractoBancolombia, rangoExtracto, soloDigitos } from "./extractoBancario";

// Filas inventadas con la forma exacta del CSV de Bancolombia (sin datos reales).
const CSV = [
  "111-222333-44, 625, , 20261204, , 9447300.00, 5376, PAGO DE PROV CLIENTE PRUEBA S, 0,",
  "111-222333-44, 625, , 20261205, , -2615.77, 3339, IMPTO GOBIERNO 4X1000, 0,",
  "111-222333-44, 99, , 20261205, , -20927.33, 9183, COMPRA INTL  PROVEEDOR  X, 0,",
  "",
  "basura, sin, formato",
].join("\r\n");

describe("leerExtractoBancolombia", () => {
  const r = leerExtractoBancolombia(CSV);
  it("lee cuenta, fechas, signos y descripción", () => {
    expect(r.cuenta).toBe("111-222333-44");
    expect(r.movimientos).toHaveLength(3);
    expect(r.movimientos[0]).toEqual({ fecha: "2026-12-04", valor: 9447300, codigo: "5376", descripcion: "PAGO DE PROV CLIENTE PRUEBA S", oficina: "625" });
    expect(r.movimientos[1].valor).toBeCloseTo(-2615.77);
    expect(r.movimientos[2].descripcion).toBe("COMPRA INTL PROVEEDOR X");
  });
  it("descarta lo que no entiende sin romper", () => {
    expect(r.descartadas).toEqual([5]);
  });
  it("rango y cuenta normalizada", () => {
    expect(rangoExtracto(r.movimientos)).toEqual(["2026-12-04", "2026-12-05"]);
    expect(soloDigitos("111-222333-44")).toBe("11122233344");
  });
});

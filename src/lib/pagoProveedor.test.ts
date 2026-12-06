import { describe, expect, it } from "vitest";
import { baseRetencion, netoAPagar, repartirNotasCredito, valorRetencion } from "./pagoProveedor";

describe("pago a proveedor", () => {
  it("la base de ReteFuente es el subtotal; sin factura, el saldo; ReteIVA va sobre el IVA", () => {
    const c = { id: "a", saldo: 1_190_000, subtotal: 1_000_000, iva: 190_000 };
    expect(baseRetencion(c, "retefuente")).toBe(1_000_000);
    expect(baseRetencion(c, "reteiva")).toBe(190_000);
    expect(baseRetencion({ ...c, subtotal: null, iva: null }, "reteica")).toBe(1_190_000);
    expect(baseRetencion({ ...c, iva: null }, "reteiva")).toBe(0);
  });

  it("calcula la retención y el neto a pagar", () => {
    expect(valorRetencion(1_000_000, 2.5)).toBe(25_000);
    expect(valorRetencion(190_000, 15)).toBe(28_500);
    expect(netoAPagar(1_190_000, 100_000, 53_500)).toBe(1_036_500);
    expect(netoAPagar(50_000, 80_000, 0)).toBe(0);
  });

  it("reparte las notas crédito sin pasar del saldo ni de lo disponible", () => {
    const r = repartirNotasCredito(
      [
        { id: "a", saldo: 100 },
        { id: "b", saldo: 300 },
      ],
      [
        { id: "n1", disponible: 150 },
        { id: "n2", disponible: 100 },
      ]
    );
    expect(r.a).toEqual([{ id: "n1", monto: 100 }]);
    expect(r.b).toEqual([
      { id: "n1", monto: 50 },
      { id: "n2", monto: 100 },
    ]);
  });
});

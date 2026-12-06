import { describe, expect, it } from "vitest";
import { repartirPago } from "./repartirPago";

const facturas = [
  { id: "b", saldo: 300_000, fecha_emision: "2026-11-20" },
  { id: "a", saldo: 500_000, fecha_emision: "2026-11-01" },
];

describe("repartir un pago entre varias facturas (B1)", () => {
  it("cubre primero la más vieja y el resto va a la siguiente", () => {
    expect(repartirPago(600_000, facturas)).toEqual({ montos: { a: 500_000, b: 100_000 }, sobra: 0 });
  });
  it("lo que pasa de los saldos queda sin repartir", () => {
    expect(repartirPago(900_000, facturas)).toEqual({ montos: { a: 500_000, b: 300_000 }, sobra: 100_000 });
  });
});

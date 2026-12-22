import { describe, expect, it } from "vitest";
import { mensajeError } from "./errores";

describe("mensajeError (F0.7.9)", () => {
  it("red caída", () => expect(mensajeError(new TypeError("Failed to fetch"))).toMatch(/conexión/));
  it("permiso", () => expect(mensajeError({ code: "42501", message: "permission denied" })).toMatch(/permiso/));
  it("regla de negocio en español se respeta", () =>
    expect(mensajeError({ code: "22023", message: "El abono supera el saldo." })).toBe("El abono supera el saldo."));
  it("raise sin código propio (P0001) se respeta", () =>
    expect(mensajeError({ code: "P0001", message: "Falta el anticipo." })).toBe("Falta el anticipo."));
  it("error interno de Postgres no se muestra en inglés (QA2 #1)", () =>
    expect(mensajeError({ code: "21000", message: "more than one row returned by a subquery used as an expression" })).toMatch(/servidor/));
  it("desconocido cae al mensaje original", () => expect(mensajeError({ message: "x" })).toBe("x"));
});

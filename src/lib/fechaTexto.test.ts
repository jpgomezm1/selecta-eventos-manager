import { describe, expect, it } from "vitest";
import { enmascararFecha, isoATexto, textoAIso } from "./fechaTexto";

describe("fechaTexto", () => {
  it("muestra dd/mm/aaaa", () => {
    expect(isoATexto("2026-12-08")).toBe("08/12/2026");
    expect(isoATexto("")).toBe("");
    expect(isoATexto(null)).toBe("");
  });
  it("lee lo que escribe la gente", () => {
    expect(textoAIso("08/12/2026")).toBe("2026-12-08");
    expect(textoAIso("8/12/2026")).toBe("2026-12-08");
    expect(textoAIso("08-12-26")).toBe("2026-12-08");
    expect(textoAIso("12122026")).toBe("2026-12-12");
  });
  it("rechaza fechas imposibles en vez de correrlas a otro mes", () => {
    expect(textoAIso("31/02/2026")).toBeNull();
    expect(textoAIso("12/13/2026")).toBeNull();
    expect(textoAIso("hola")).toBeNull();
  });
  it("pone las barras mientras se escribe", () => {
    expect(enmascararFecha("0812")).toBe("08/12");
    expect(enmascararFecha("08122026")).toBe("08/12/2026");
    expect(enmascararFecha("08/12/20261")).toBe("08/12/2026");
  });
});

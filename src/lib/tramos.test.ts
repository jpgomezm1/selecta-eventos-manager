import { describe, expect, it } from "vitest";
import { aInputLocal, deInputLocal, formatVentana } from "./tramos";

describe("ventanas de los tramos (F2.4.3)", () => {
  it("muestra la ventana en hora de Colombia", () => {
    expect(formatVentana("2026-12-19T17:00:00Z", "2026-12-19T20:00:00Z")).toBe("sáb 19 dic · 12:00–15:00");
  });
  it("una recogida que cruza la medianoche muestra las dos fechas", () => {
    expect(formatVentana("2026-12-20T05:00:00Z", "2026-12-20T09:00:00Z")).toBe("dom 20 dic · 00:00–04:00");
    expect(formatVentana("2026-12-20T04:00:00Z", "2026-12-20T07:00:00Z")).toBe("sáb 19 dic 23:00 – dom 20 dic 02:00");
  });
  it("sin ventana", () => {
    expect(formatVentana(null, null)).toBe("Sin ventana");
  });
  it("ida y vuelta con el campo de fecha y hora", () => {
    expect(aInputLocal("2026-12-19T17:00:00Z")).toBe("2026-12-19T12:00");
    expect(deInputLocal("2026-12-19T12:00")).toBe("2026-12-19T12:00:00-05:00");
    expect(new Date(deInputLocal(aInputLocal("2026-12-20T06:30:00Z"))).toISOString()).toBe("2026-12-20T06:30:00.000Z");
  });
});

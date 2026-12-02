import { describe, expect, it } from "vitest";
import { horaColombia, hoyColombia, inicioJornadaMs, lunesDe, sumarDias } from "./semana";

describe("semana de logística (F3.1.3)", () => {
  it("el lunes de la semana", () => {
    expect(lunesDe("2026-12-19")).toBe("2026-12-14"); // sábado
    expect(lunesDe("2026-12-20")).toBe("2026-12-14"); // domingo
    expect(lunesDe("2026-12-14")).toBe("2026-12-14");
    expect(sumarDias("2026-12-14", 6)).toBe("2026-12-20");
  });
  it("horas y día en Colombia", () => {
    expect(horaColombia(Date.parse("2026-12-19T17:00:00Z"))).toBe("12:00");
    expect(hoyColombia(Date.parse("2026-12-02T03:00:00Z"))).toBe("2026-12-01"); // 10 p. m. en Colombia
    expect(new Date(inicioJornadaMs("2026-12-19", 5)).toISOString()).toBe("2026-12-19T10:00:00.000Z");
  });
});

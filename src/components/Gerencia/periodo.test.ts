import { describe, expect, it } from "vitest";
import { rango } from "./periodo";

describe("rango", () => {
  const hoy = new Date(2026, 11, 6);
  it("mes, trimestre, año y 12 meses", () => {
    expect(rango("mes", hoy)).toEqual({ desde: "2026-12-01", hasta: "2026-12-31" });
    expect(rango("trimestre", hoy)).toEqual({ desde: "2026-10-01", hasta: "2026-12-31" });
    expect(rango("anio", hoy)).toEqual({ desde: "2026-01-01", hasta: "2026-12-31" });
    expect(rango("12m", hoy)).toEqual({ desde: "2026-01-01", hasta: "2026-12-31" });
  });
  it("próximos y amplio miran hacia adelante", () => {
    expect(rango("proximos", hoy)).toEqual({ desde: "2026-12-06", hasta: "2027-03-31" });
    expect(rango("amplio", hoy)).toEqual({ desde: "2025-12-01", hasta: "2027-06-30" });
  });
});

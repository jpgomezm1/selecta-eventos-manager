import { describe, expect, it } from "vitest";
import { proyectarFlujo, type MovimientoCaja } from "./flujoCaja";

const m = (tipo: "cobro" | "pago", fecha: string, monto: number): MovimientoCaja => ({
  tipo, fuente: tipo === "cobro" ? "cuota" : "gasto", fecha, vence: fecha, monto, descripcion: "", empresa: null,
});

describe("flujo de caja proyectado (F3.3.3)", () => {
  // Hoy martes 1 de diciembre de 2026: la primera semana va del lunes 30 de noviembre al domingo 6.
  const hoy = "2026-12-01";

  it("reparte por semana con saldo acumulado desde el saldo en bancos", () => {
    const f = proyectarFlujo([m("cobro", "2026-12-05", 5_000_000), m("pago", "2026-12-10", 4_000_000), m("cobro", "2026-12-26", 7_000_000)], 10_000_000, hoy, 4);
    expect(f.semanas.map((s) => [s.desde, s.cobros, s.pagos, s.saldo])).toEqual([
      ["2026-11-30", 5_000_000, 0, 15_000_000],
      ["2026-12-07", 0, 4_000_000, 11_000_000],
      ["2026-12-14", 0, 0, 11_000_000],
      ["2026-12-21", 7_000_000, 0, 18_000_000],
    ]);
    expect(f.primeraNegativa).toBeNull();
  });

  it("los pagos atrasados entran en la primera semana; los cobros atrasados quedan aparte salvo que se pidan", () => {
    const movs = [m("pago", "2026-11-20", 2_000_000), m("cobro", "2026-11-25", 3_000_000)];
    const sin = proyectarFlujo(movs, 1_000_000, hoy, 2);
    expect(sin.semanas[0].pagos).toBe(2_000_000);
    expect(sin.semanas[0].cobros).toBe(0);
    expect(sin.cobrosAtrasados.total).toBe(3_000_000);
    expect(sin.primeraNegativa?.desde).toBe("2026-11-30");
    const con = proyectarFlujo(movs, 1_000_000, hoy, 2, true);
    expect(con.semanas[0].saldo).toBe(2_000_000);
    expect(con.primeraNegativa).toBeNull();
  });

  it("lo que cae después del horizonte se informa aparte, no se suma", () => {
    const f = proyectarFlujo([m("cobro", "2027-03-01", 9), m("pago", "2027-03-02", 4)], 0, hoy, 4);
    expect(f.semanas.every((s) => s.neto === 0)).toBe(true);
    expect(f.despues).toEqual({ cobros: 9, pagos: 4 });
  });
});

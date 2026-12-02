import { describe, expect, it } from "vitest";
import { SIN_EMPRESA, armarAgenda, estaVencida, moverAgenda, rangoAgenda, type CuentaAgenda } from "./agendaPagos";

const c = (id: string, monto: number, prog: string, empresa: string | null, vence = prog, estado: CuentaAgenda["estado"] = "pendiente"): CuentaAgenda => ({
  id, monto, estado, vencimiento: vence, fecha_programada: prog, empresa_emisora_id: empresa ? `id-${empresa}` : null, empresa,
});

describe("agenda de pagos (F3.3.2)", () => {
  it("la semana va de lunes a domingo y el mes del 1 al último día", () => {
    expect(rangoAgenda("semana", "2026-12-03")).toEqual({ desde: "2026-11-30", hasta: "2026-12-06" });
    expect(rangoAgenda("semana", "2026-12-06")).toEqual({ desde: "2026-11-30", hasta: "2026-12-06" });
    expect(rangoAgenda("mes", "2026-02-14")).toEqual({ desde: "2026-02-01", hasta: "2026-02-28" });
    expect(rangoAgenda("mes", "2026-12-31")).toEqual({ desde: "2026-12-01", hasta: "2026-12-31" });
  });

  it("avanza y retrocede por semana o por mes (también cruzando el año)", () => {
    expect(moverAgenda("semana", "2026-12-03", 1)).toBe("2026-12-07");
    expect(moverAgenda("mes", "2026-12-15", 1)).toBe("2027-01-01");
    expect(moverAgenda("mes", "2026-01-31", -1)).toBe("2025-12-01");
  });

  it("agrupa lo del periodo por empresa, con total, y deja sin empresa al final", () => {
    const a = armarAgenda(
      [
        c("1", 100, "2026-12-02", "Isabela"),
        c("2", 50, "2026-12-01", null),
        c("3", 300, "2026-12-04", "Arco"),
        c("4", 200, "2026-12-01", "Isabela"),
        c("5", 999, "2026-12-03", "Arco", "2026-12-03", "pagada"),
        c("6", 70, "2026-12-09", "Arco"),
      ],
      "2026-11-30", "2026-12-06", "2026-12-01"
    );
    expect(a.porEmpresa.map((g) => [g.empresa, g.total, g.cuentas.map((x) => x.id)])).toEqual([
      ["Arco", 300, ["3"]],
      ["Isabela", 300, ["4", "1"]],
      [SIN_EMPRESA, 50, ["2"]],
    ]);
    expect(a.totalPeriodo).toBe(650);
  });

  it("lo programado antes del periodo y sin pagar aparece aparte como atrasado", () => {
    const a = armarAgenda([c("1", 80, "2026-11-20", "Arco"), c("2", 40, "2026-12-02", "Arco")], "2026-11-30", "2026-12-06", "2026-12-01");
    expect(a.atrasadas.map((x) => x.id)).toEqual(["1"]);
    expect(a.totalAtrasadas).toBe(80);
  });

  it("vencida es pendiente con vencimiento antes de hoy, aunque se haya programado después", () => {
    expect(estaVencida(c("1", 1, "2026-12-10", null, "2026-11-28"), "2026-12-01")).toBe(true);
    expect(estaVencida(c("2", 1, "2026-12-10", null, "2026-12-01"), "2026-12-01")).toBe(false);
    expect(estaVencida(c("3", 1, "2026-11-01", null, "2026-11-01", "pagada"), "2026-12-01")).toBe(false);
  });
});

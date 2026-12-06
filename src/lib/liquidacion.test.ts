import { describe, expect, it } from "vitest";
import { agruparPorPersona, filasListaPagos, quincenaAnterior, quincenaDe, type LineaLiquidacion } from "./liquidacion";

const linea = (p: Partial<LineaLiquidacion>): LineaLiquidacion => ({
  linea_id: "l", evento_personal_id: "ep", personal_id: "p1", nombre: "Ana", cedula: "1", telefono: null,
  evento_id: "e", evento: "Boda", fecha: "2026-12-05", cargo: "Mesero", modalidad: "por_hora", horas: 5, horas_base: 5,
  base: 100, pago_extra: 0, recargos: 0, recargos_detalle: [], ajuste: 0, motivo_ajuste: null, total: 100, avisos: [],
  numero_comprobante: null, ...p,
});

describe("quincenas", () => {
  it("primera y segunda quincena", () => {
    expect(quincenaDe(new Date(2026, 11, 5))).toEqual({ desde: "2026-12-01", hasta: "2026-12-15" });
    expect(quincenaDe(new Date(2026, 1, 20))).toEqual({ desde: "2026-02-16", hasta: "2026-02-28" });
    expect(quincenaDe(new Date(2028, 1, 20))).toEqual({ desde: "2028-02-16", hasta: "2028-02-29" });
  });
  it("la anterior cruza el mes y el año", () => {
    expect(quincenaAnterior(new Date(2026, 11, 20))).toEqual({ desde: "2026-12-01", hasta: "2026-12-15" });
    expect(quincenaAnterior(new Date(2027, 0, 3))).toEqual({ desde: "2026-12-16", hasta: "2026-12-31" });
  });
});

describe("agrupar por persona", () => {
  it("suma turnos y avisos, ordena por nombre", () => {
    const g = agruparPorPersona([
      linea({ personal_id: "p2", nombre: "Óscar", total: 50 }),
      linea({ total: 100 }),
      linea({ total: 30, avisos: ["sin marcas"] }),
    ]);
    expect(g.map((p) => p.nombre)).toEqual(["Ana", "Óscar"]);
    expect(g[0].total).toBe(130);
    expect(g[0].avisos).toBe(1);
    expect(filasListaPagos(g)[0]).toMatchObject({ Nombre: "Ana", Turnos: 2, "Total a pagar": 130 });
  });
  it("descuenta los almuerzos de cada persona", () => {
    const base = { linea_id: "x", evento_personal_id: "e", nombre: "Ana", cedula: null, telefono: null, evento_id: "ev", evento: "Boda", fecha: "2026-12-03", cargo: "Mesero", modalidad: "por_evento", horas: 8, horas_base: 8, base: 100000, pago_extra: 0, recargos: 0, recargos_detalle: [], ajuste: 0, motivo_ajuste: null, avisos: [], numero_comprobante: null };
    const g = agruparPorPersona(
      [{ ...base, personal_id: "a", total: 100000 } as LineaLiquidacion],
      [{ id: "d1", personal_id: "a", fecha: "2026-12-04", concepto: "Almuerzo", monto: 8000 }, { id: "d2", personal_id: "otra", fecha: "2026-12-04", concepto: "Almuerzo", monto: 5000 }]
    );
    expect(g[0]).toMatchObject({ bruto: 100000, total: 92000 });
    expect(filasListaPagos(g)[0]).toMatchObject({ Trabajado: 100000, "Almuerzos descontados": 8000, "Total a pagar": 92000 });
  });
});

import { describe, expect, it } from "vitest";
import { calcularPagoPersonal } from "./calcularPagoPersonal";
import { construirCostoPorPlato } from "./rentabilidadEvento";

describe("calcularPagoPersonal", () => {
  it("por hora multiplica tarifa por horas", () => {
    expect(calcularPagoPersonal("por_hora", 23000, 9)).toBe(207000);
  });
  it("jornadas fijas no dependen de las horas", () => {
    expect(calcularPagoPersonal("jornada_9h", 90000, 12)).toBe(90000);
    expect(calcularPagoPersonal("por_evento", 800000)).toBe(800000);
  });
  it("jornada hasta 10 h cobra extras sobre la tarifa extra", () => {
    expect(calcularPagoPersonal("jornada_hasta_10h", 90000, 12, 12000)).toBe(114000);
    expect(calcularPagoPersonal("jornada_hasta_10h", 90000, 8, 12000)).toBe(90000);
  });
  it("jornada hasta 10 h con extras y sin tarifa extra lanza error", () => {
    expect(() => calcularPagoPersonal("jornada_hasta_10h", 90000, 12)).toThrow();
  });
});

describe("construirCostoPorPlato (regresión del costo por porción)", () => {
  it("divide el costo de la receta por sus porciones", () => {
    const mapa = construirCostoPorPlato([
      { plato_id: "tabule", cantidad: 1000, ingrediente: { costo_por_unidad: 7 }, porciones_receta: 70 },
      { plato_id: "tabule", cantidad: 400, ingrediente: { costo_por_unidad: 0.5 }, porciones_receta: 70 },
    ]);
    expect(mapa.get("tabule")).toBeCloseTo((7000 + 200) / 70, 6);
  });
  it("sin porciones asume receta de 1 porción", () => {
    const mapa = construirCostoPorPlato([
      { plato_id: "x", cantidad: 150, ingrediente: { costo_por_unidad: 54 }, porciones_receta: null },
    ]);
    expect(mapa.get("x")).toBe(8100);
  });
});

import { subtotalPersonal, totalPersonal, cantidadPersonalTexto, cobraPorHora } from "./cotizacionPersonal";

describe("precio del personal en la cotización", () => {
  it("por hora: tarifa × personas × horas", () => {
    // 8 meseros × 12 h × $33.000 (boda de la prueba E2E)
    expect(subtotalPersonal({ tarifa_estimada_por_persona: 33000, cantidad: 8, horas: 12 })).toBe(3168000);
  });
  it("tarifa fija: sin horas multiplica por 1", () => {
    expect(subtotalPersonal({ tarifa_estimada_por_persona: 800000, cantidad: 1, horas: null })).toBe(800000);
  });
  it("total de la boda E2E con horas reales", () => {
    const total = totalPersonal([
      { tarifa_estimada_por_persona: 33000, cantidad: 8, horas: 12 },
      { tarifa_estimada_por_persona: 33000, cantidad: 2, horas: 12 },
      { tarifa_estimada_por_persona: 800000, cantidad: 1 },
      { tarifa_estimada_por_persona: 33000, cantidad: 2, horas: 12 },
    ]);
    expect(total).toBe(33000 * 12 * 12 + 800000); // 5.552.000 en vez de 1.196.000
  });
  it("texto de cantidad", () => {
    expect(cantidadPersonalTexto({ cantidad: 8, horas: 12 })).toBe("8 × 12 h");
    expect(cantidadPersonalTexto({ cantidad: 8, horas: 11.5 })).toBe("8 × 11,5 h");
    expect(cantidadPersonalTexto({ cantidad: 1 })).toBe("1");
  });
  it("solo por_hora cobra por horas", () => {
    expect(cobraPorHora("por_hora")).toBe(true);
    expect(cobraPorHora("jornada_hasta_10h")).toBe(false);
    expect(cobraPorHora(undefined)).toBe(false);
  });
});

import { normalizarWhatsapp } from "./contactoSelecta";

describe("normalizarWhatsapp", () => {
  it("agrega el 57 a un celular colombiano", () => {
    expect(normalizarWhatsapp("300 000 0000")).toBe("573000000000");
    expect(normalizarWhatsapp("+57 300-000-0000")).toBe("573000000000");
  });
  it("descarta números incompletos o vacíos", () => {
    expect(normalizarWhatsapp("")).toBeNull();
    expect(normalizarWhatsapp("12345")).toBeNull();
  });
});

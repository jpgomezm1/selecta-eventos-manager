import { describe, expect, it } from "vitest";
import {
  recargoPersonal,
  textoRecargo,
  cantidadPersonalTexto,
  cobraPorHora,
  nombrePersonal,
  precioPorPersona,
  subtotalPersonal,
  totalPersonal,
  unidadTarifaPersonal,
} from "./cotizacionPersonal";

describe("precio del personal en la cotización (T.1.1)", () => {
  it("un cargo por hora cobra tarifa × personas × horas (hallazgo #3 del diagnóstico)", () => {
    expect(subtotalPersonal({ tarifa_estimada_por_persona: 20_000, cantidad: 8, horas: 12 })).toBe(1_920_000);
    expect(precioPorPersona({ tarifa_estimada_por_persona: 20_000, cantidad: 8, horas: 12 })).toBe(240_000);
  });

  it("un cargo de tarifa fija (sin horas, o con horas en 0) multiplica por 1", () => {
    expect(subtotalPersonal({ tarifa_estimada_por_persona: 180_000, cantidad: 3 })).toBe(540_000);
    expect(subtotalPersonal({ tarifa_estimada_por_persona: 180_000, cantidad: 3, horas: 0 })).toBe(540_000);
  });

  it("valores vacíos o no numéricos no rompen el total", () => {
    expect(totalPersonal([
      { tarifa_estimada_por_persona: 20_000, cantidad: 2, horas: 5 },
      { tarifa_estimada_por_persona: Number.NaN, cantidad: 4 },
    ])).toBe(200_000);
  });

  it("textos para el resumen, el PDF y el link", () => {
    expect(cobraPorHora("por_hora")).toBe(true);
    expect(unidadTarifaPersonal("jornada_10h")).toBe("Por persona");
    expect(cantidadPersonalTexto({ cantidad: 8, horas: 12 })).toBe("8 × 12 h");
    expect(cantidadPersonalTexto({ cantidad: 8, horas: 7.5 })).toBe("8 × 7,5 h");
    expect(cantidadPersonalTexto({ cantidad: 3 })).toBe("3");
    expect(nombrePersonal({ rol: "Mesero", horas: 12 })).toBe("Mesero · 12 h");
    expect(nombrePersonal({ rol: "Chef" })).toBe("Chef");
  });
});

describe("recargo de ley en la cotización (decisión de JP, 21-dic)", () => {
  const mesero = {
    tarifa_estimada_por_persona: 33000, cantidad: 2, horas: 8, recargo: 280500,
    recargo_detalle: [
      { tipo: "nocturno", horas: 7, pct: 35, valor: 161700 },
      { tipo: "dominical", horas: 2, pct: 90, valor: 118800 },
    ],
  };
  const capitan = { tarifa_estimada_por_persona: 800000, cantidad: 1, horas: null };

  it("la línea no lo incluye; el total sí", () => {
    expect(subtotalPersonal(mesero)).toBe(528000);
    expect(recargoPersonal([mesero, capitan])).toBe(280500);
    expect(totalPersonal([mesero, capitan])).toBe(528000 + 800000 + 280500);
  });

  it("sin recargo el total no cambia", () => {
    expect(totalPersonal([capitan])).toBe(800000);
  });

  it("describe las horas y el porcentaje en orden fijo", () => {
    expect(textoRecargo([mesero.recargo_detalle, undefined])).toBe("7 h nocturnas al 35 %, 2 h dominicales al 90 %");
    expect(textoRecargo([[{ tipo: "festivo", horas: 4.5, pct: 90, valor: 1 }]])).toBe("4,5 h festivas al 90 %");
  });
});

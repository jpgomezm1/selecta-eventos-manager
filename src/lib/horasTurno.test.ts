import { describe, expect, it } from "vitest";
import { horasEntre, horasJornadaEvento } from "./horasTurno";

describe("horasEntre", () => {
  it("turno del mismo día", () => {
    expect(horasEntre("17:00", "23:00")).toBe(6);
    expect(horasEntre("08:30", "17:15")).toBe(8.75);
  });

  it("turno que cruza la medianoche", () => {
    expect(horasEntre("17:00", "02:00")).toBe(9);
    expect(horasEntre("18:00", "03:00")).toBe(9);
    expect(horasEntre("23:30", "00:15")).toBe(0.75);
  });

  it("acepta segundos (formato time de Postgres)", () => {
    expect(horasEntre("17:00:00", "02:00:00")).toBe(9);
  });

  it("null si falta un dato, es ilegible o es igual", () => {
    expect(horasEntre(null, "02:00")).toBeNull();
    expect(horasEntre("17:00", undefined)).toBeNull();
    expect(horasEntre("", "")).toBeNull();
    expect(horasEntre("17", "02:00")).toBeNull();
    expect(horasEntre("25:00", "02:00")).toBeNull();
    expect(horasEntre("10:00", "10:00")).toBeNull();
  });
});

describe("horasJornadaEvento", () => {
  it("cuenta desde el montaje hasta el fin del evento", () => {
    // Boda de la prueba E2E: montaje 14:00, evento 18:00–02:00 → 12 h
    expect(
      horasJornadaEvento({ horaMontajeInicio: "14:00", horaInicio: "18:00", horaFin: "02:00" })
    ).toBe(12);
  });

  it("sin montaje cuenta desde el inicio del evento", () => {
    expect(horasJornadaEvento({ horaInicio: "19:00", horaFin: "23:00" })).toBe(4);
  });

  it("null si no hay horario", () => {
    expect(horasJornadaEvento({})).toBeNull();
  });
});

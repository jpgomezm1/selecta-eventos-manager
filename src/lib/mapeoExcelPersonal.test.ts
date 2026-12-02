import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { limpiarValorMonetario, mapearModalidad, mapearRol, normalizarTexto, validarCedula, validarNombre } from "./mapeoExcelPersonal";

// Contrato con el Excel del cliente (INSTRUCCIONES_CARGA_MASIVA.md): si una prueba falla, hay que
// actualizar también esas tablas en la documentación.
describe("carga masiva de personal desde Excel (T.1.1)", () => {
  beforeEach(() => vi.spyOn(console, "warn").mockImplementation(() => {}));
  afterEach(() => vi.restoreAllMocks());

  it("normaliza mayúsculas, tildes y espacios", () => {
    expect(normalizarTexto("  coordinación   en horario ")).toBe("COORDINACION EN HORARIO");
  });

  it("mapea los roles y modalidades del Excel; lo desconocido queda en null", () => {
    expect(mapearRol("mesero")).toBe("Mesero");
    expect(mapearRol("Weeding planner")).toBe("Coordinador");
    expect(mapearRol("Fotógrafo")).toBe("Fotógrafo");
    expect(mapearRol("Astronauta")).toBeNull();
    expect(mapearModalidad("hora")).toBe("por_hora");
    expect(mapearModalidad("Jornada hasta 10 horas")).toBe("jornada_hasta_10h");
    expect(mapearModalidad("jornada nocturna")).toBe("jornada_nocturna");
    expect(mapearModalidad("quincenal")).toBeNull();
  });

  it("limpia valores con signo, puntos de miles y coma decimal", () => {
    expect(limpiarValorMonetario("$ 23.000")).toBe(23_000);
    expect(limpiarValorMonetario("1.234,5")).toBe(1234.5);
    expect(limpiarValorMonetario(18000)).toBe(18_000);
    expect(limpiarValorMonetario("n/a")).toBe(0);
  });

  it("valida cédula (6 a 12 dígitos) y nombre con apellido", () => {
    expect(validarCedula("1036123456")).toBe(true);
    expect(validarCedula("12345")).toBe(false);
    expect(validarCedula("10.361.234")).toBe(false);
    expect(validarNombre("Ana Gómez")).toBe(true);
    expect(validarNombre("Ana")).toBe(false);
  });
});

import { describe, expect, it } from "vitest";
import { debeRegistrar, textoError } from "./registroErrores";

describe("registro de errores del navegador (T.2.1)", () => {
  it("no repite el mismo error dentro del minuto y descarta el ruido del navegador", () => {
    const vistos = new Map<string, number>();
    expect(debeRegistrar("TypeError: x is undefined", vistos, 0)).toBe(true);
    expect(debeRegistrar("TypeError: x is undefined", vistos, 30_000)).toBe(false);
    expect(debeRegistrar("TypeError: x is undefined", vistos, 61_000)).toBe(true);
    expect(debeRegistrar("ResizeObserver loop completed with undelivered notifications.", vistos)).toBe(false);
    expect(debeRegistrar("Script error.", vistos)).toBe(false);
    expect(debeRegistrar("   ", vistos)).toBe(false);
  });

  it("convierte cualquier cosa lanzada en un mensaje legible", () => {
    expect(textoError(new RangeError("fuera de rango")).mensaje).toBe("RangeError: fuera de rango");
    expect(textoError("texto").mensaje).toBe("texto");
    expect(textoError({ code: 42 }).mensaje).toBe('{"code":42}');
  });
});

import { describe, expect, it } from "vitest";
import { cantidadInicialMenaje } from "./menajeSugerido";

describe("cantidadInicialMenaje", () => {
  it("lo de cada puesto entra con los invitados", () => {
    expect(cantidadInicialMenaje("Copas", 80)).toBe(80);
    expect(cantidadInicialMenaje("Platos", 120)).toBe(120);
    expect(cantidadInicialMenaje("Cubiertos y utensilios", 50)).toBe(50);
    expect(cantidadInicialMenaje("Servilletas", 30)).toBe(30);
  });
  it("mobiliario, decoración y sin invitados entran con 1", () => {
    expect(cantidadInicialMenaje("Mobiliario", 80)).toBe(1);
    expect(cantidadInicialMenaje("Candelabros", 80)).toBe(1);
    expect(cantidadInicialMenaje("Base", 80)).toBe(1);
    expect(cantidadInicialMenaje("Bases y niveles", 80)).toBe(1);
    expect(cantidadInicialMenaje("Bowls", 80)).toBe(1);
    expect(cantidadInicialMenaje("Copas", 0)).toBe(1);
    expect(cantidadInicialMenaje(null, 80)).toBe(1);
  });
});

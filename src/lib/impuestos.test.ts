import { describe, expect, it } from "vitest";
import { desgloseIva } from "./impuestos";

describe("modos de IVA", () => {
  it("sumado y visible: subtotal + IVA + total", () => {
    expect(desgloseIva(10_000_000, "sumado_visible", 19)).toMatchObject({ base: 10_000_000, iva: 1_900_000, total: 11_900_000, mostrarMonto: true, nota: null });
  });
  it("solo indicado: nota sin monto (el total a cobrar sí lo incluye)", () => {
    expect(desgloseIva(10_000_000, "sumado_indicado", 19)).toMatchObject({ mostrarMonto: false, nota: "+ IVA 19%", total: 11_900_000 });
  });
  it("incluido: el precio ya trae el IVA", () => {
    const d = desgloseIva(11_900_000, "incluido", 19);
    expect(d.total).toBe(11_900_000);
    expect(d.base).toBe(10_000_000);
    expect(d.iva).toBe(1_900_000);
    expect(d.nota).toBe("IVA incluido");
  });
  it("no aplica", () => {
    expect(desgloseIva(5_000_000, "no_aplica")).toMatchObject({ iva: 0, total: 5_000_000, nota: "Este cliente no lleva IVA" });
  });
  it("sin modo = solo indicado", () => {
    expect(desgloseIva(100, null).nota).toBe("+ IVA 19%");
  });
});

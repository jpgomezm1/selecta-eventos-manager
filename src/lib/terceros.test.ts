import { describe, expect, it } from "vitest";
import { costoTerceros, margenTercero, tercerosParaGuardar, totalTerceros } from "./terceros";

const carpa = { descripcion: " Carpa 10x10 ", proveedor_id: "p1", cantidad: 2, costo_unitario: 1000000, precio_unitario: 1500000 };

describe("servicios de terceros", () => {
  it("suma precio y costo por cantidad", () => {
    expect(totalTerceros({ terceros: [carpa] })).toBe(3000000);
    expect(costoTerceros({ terceros: [carpa] })).toBe(2000000);
    expect(totalTerceros({})).toBe(0);
  });
  it("margen sobre el precio", () => {
    expect(margenTercero(carpa)).toBeCloseTo(33.33, 1);
    expect(margenTercero({ costo_unitario: 1, precio_unitario: 0 })).toBeNull();
  });
  it("guarda solo lo completo y limpia la descripción", () => {
    const r = tercerosParaGuardar({ terceros: [carpa, { ...carpa, descripcion: "  " }, { ...carpa, proveedor_id: "" }] });
    expect(r).toHaveLength(2);
    expect(r[0].descripcion).toBe("Carpa 10x10");
    expect(r[1].proveedor_id).toBeNull();
  });
});

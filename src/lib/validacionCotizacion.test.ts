import { describe, expect, it } from "vitest";
import { avisosCotizacion } from "./validacionCotizacion";
import type { CotizacionItemsState } from "@/types/cotizador";

const items = (personal: number, plato = 40): CotizacionItemsState => ({
  platos: [{ plato_id: "p", nombre: "Empanadas", precio_unitario: 1, cantidad: plato }],
  personal: [{ personal_costo_id: "m", rol: "Mesero", tarifa_estimada_por_persona: 1, cantidad: personal }],
  transportes: [],
  menaje: [],
});

describe("avisos al guardar la cotización (QA2 #27)", () => {
  it("avisa 10.000 meseros y la fecha pasada", () => {
    const r = avisosCotizacion({ items: [items(10000)], invitados: 40, fecha: "2020-01-01", hoy: "2026-12-22" });
    expect(r).toHaveLength(2);
    expect(r[0]).toContain("ya pasó");
    expect(r[1]).toContain("Mesero");
  });
  it("lo normal no avisa", () => {
    expect(avisosCotizacion({ items: [items(4, 120)], invitados: 40, fecha: "2027-01-10", hoy: "2026-12-22" })).toEqual([]);
  });
  it("no repite el mismo aviso en varias opciones", () => {
    expect(avisosCotizacion({ items: [items(500), items(500)], invitados: 40, hoy: "2026-12-22" })).toHaveLength(1);
  });
});

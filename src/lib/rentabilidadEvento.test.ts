import { describe, expect, it } from "vitest";
import { calcularRentabilidad, type EventoCosto } from "./rentabilidadEvento";

const base = {
  platos: [{ plato_id: "p1", cantidad: 100, subtotal: 5_000_000 }],
  personal: [{ subtotal: 1_000_000 }],
  menaje: [],
  transporte: [] as { subtotal: number }[],
  costoPorPlato: new Map([["p1", 15_000]]),
  pagosPersonal: [{ pago_calculado: 600_000 }],
  costosManuales: [] as EventoCosto[],
  imprevistoPct: 0,
  totalCotizado: 6_000_000,
  precioLugar: 0,
};

describe("rentabilidad del evento", () => {
  it("F0.2.7 · los consumos adicionales suman al ingreso y su costo de plato", () => {
    const r = calcularRentabilidad({
      ...base,
      consumosAdicionales: [{ plato_id: "p1", cantidad: 10, subtotal: 815_000 }],
    });
    expect(r.ingresos.consumos).toBe(815_000);
    expect(r.ingresos.total).toBe(6_815_000);
    expect(r.ingresos.ajuste).toBe(0); // los consumos no se confunden con un descuento
    expect(r.costos.alimentos).toBe(110 * 15_000);
  });

  it("F0.2.8 · margen alto con transporte sin costo queda parcial, no saludable", () => {
    const r = calcularRentabilidad({
      ...base,
      transporte: [{ subtotal: 400_000 }],
      totalCotizado: 6_400_000,
    });
    expect(r.margen).toBeGreaterThan(30);
    expect(r.semaforo).toBe("parcial");
    expect(r.costosFaltantes).toEqual(["Transporte (cobrado, sin costo cargado)"]);
  });

  it("F0.2.8 · con todos los costos cargados vuelve a verde", () => {
    const r = calcularRentabilidad({
      ...base,
      transporte: [{ subtotal: 400_000 }],
      totalCotizado: 6_400_000,
      costosManuales: [
        { id: "c", evento_id: "e", categoria: "Transporte y fletes", descripcion: null, proveedor: null, monto: 250_000, estado_pago: "pendiente" },
      ],
    });
    expect(r.costosFaltantes).toEqual([]);
    expect(r.semaforo).toBe("verde");
  });

  it("F0.2.8 · un margen rojo sigue rojo aunque falten costos", () => {
    const r = calcularRentabilidad({ ...base, totalCotizado: 1_700_000, pagosPersonal: [{ pago_calculado: null }], personalSinLiquidar: 1 });
    expect(r.semaforo).toBe("rojo");
    expect(r.costosFaltantes[0]).toMatch(/Personal/);
  });
});

describe("rentabilidad cuadra con el cierre", () => {
  it("resta el menaje que no salió y marca el menaje sin costo como faltante", () => {
    const r = calcularRentabilidad({
      ...base,
      menaje: [{ subtotal: 2_000_000 }],
      totalCotizado: 8_000_000,
      menajeNoDespachado: 500_000,
      consumosAdicionales: [{ plato_id: "p1", cantidad: 5, subtotal: 32_500 }],
    });
    expect(r.ingresos.total).toBe(8_000_000 - 500_000 + 32_500);
    expect(r.costosFaltantes).toContain("Menaje (cobrado, sin costo de lavado, alquiler o reposición)");
    expect(r.semaforo).toBe("parcial");
  });
});

describe("costo real de las compras (F2.2.8)", () => {
  it("corrige alimentos con lo que de verdad costó lo comprado", () => {
    const r = calcularRentabilidad({
      ...base,
      costoAlimentosCompras: { teorico: 1_500_000, real: 1_620_000, insumosConCompra: 3, insumos: 8 },
    });
    expect(r.costos.alimentosTeorico).toBe(100 * 15_000);
    expect(r.costos.ajusteCompras).toBe(120_000);
    expect(r.costos.alimentos).toBe(1_620_000);
  });
  it("sin compras registradas queda el teórico", () => {
    const r = calcularRentabilidad({ ...base, costoAlimentosCompras: { teorico: 1_500_000, real: 1_500_000, insumosConCompra: 0, insumos: 8 } });
    expect(r.costos.ajusteCompras).toBe(0);
    expect(r.costos.alimentos).toBe(1_500_000);
  });
});

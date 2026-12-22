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

describe("recorrido #111 · personal sin liquidar", () => {
  it("se estima con lo cotizado mientras nadie tenga pago calculado", () => {
    const r = calcularRentabilidad({ ...base, pagosPersonal: [{ pago_calculado: null }], personalSinLiquidar: 1 });
    expect(r.costos.personal).toBe(1_000_000);
    expect(r.costos.personalEstimado).toBe(true);
    expect(r.semaforo).toBe("parcial");
  });
  it("sin nadie asignado también se estima y queda como faltante", () => {
    const r = calcularRentabilidad({ ...base, pagosPersonal: [] });
    expect(r.costos.personal).toBe(1_000_000);
    expect(r.costosFaltantes).toContain("Personal (nadie asignado todavía)");
  });
  it("con pagos calculados manda lo calculado", () => {
    const r = calcularRentabilidad(base);
    expect(r.costos.personal).toBe(600_000);
    expect(r.costos.personalEstimado).toBe(false);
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

import { construirCostoPorPlato } from "./rentabilidadEvento";

describe("sub-recetas (F2.3.1)", () => {
  const ing = (plato_id: string, cantidad: number, costo: number, porciones: number) => ({ plato_id, cantidad, ingrediente: { costo_por_unidad: costo }, porciones_receta: porciones });
  it("suma el costo de la sub-receta en cadena", () => {
    // fondo 1000 ml: 100 gr ajo a $10 → $1/ml · salsa 2000 gr: 1500 ml crema a $20 + 500 ml fondo → $30.500 → $15,25/gr
    // pasta 10 porciones: 400 gr salsa → $6.100 → $610 por porción (igual que la base: $61.000 por 100 pastas)
    const m = construirCostoPorPlato(
      [ing("fondo", 100, 10, 1000), ing("salsa", 1500, 20, 2000)],
      [
        { plato_id: "salsa", subreceta_id: "fondo", cantidad: 500, porciones_receta: 1000, plato_porciones: 2000 },
        { plato_id: "pasta", subreceta_id: "salsa", cantidad: 400, porciones_receta: 2000, plato_porciones: 10 },
      ]
    );
    expect(m.get("fondo")).toBeCloseTo(1);
    expect(m.get("salsa")).toBeCloseTo(15.25);
    expect(m.get("pasta")).toBeCloseTo(610);
  });
  it("un ciclo no cuelga el cálculo", () => {
    const m = construirCostoPorPlato([ing("a", 1, 100, 1)], [
      { plato_id: "a", subreceta_id: "b", cantidad: 1, porciones_receta: 1, plato_porciones: 1 },
      { plato_id: "b", subreceta_id: "a", cantidad: 1, porciones_receta: 1, plato_porciones: 1 },
    ]);
    expect(Number.isFinite(m.get("a"))).toBe(true);
  });
});

describe("costo real de transporte (F3.1.6)", () => {
  const conTransporte = { ...base, transporte: [{ subtotal: 400_000 }] };

  it("el costo de las rutas aprobadas entra como costo y deja de faltar", () => {
    const r = calcularRentabilidad({ ...conTransporte, costoTransporte: { costo: 165_000, fuente: "rutas" } });
    expect(r.costos.transporte).toBe(165_000);
    expect(r.costos.transporteFuente).toBe("rutas");
    expect(r.costos.total).toBe(100 * 15_000 + 600_000 + 165_000);
    expect(r.costosFaltantes.some((c) => c.startsWith("Transporte"))).toBe(false);
  });

  it("un costo manual de transporte manda: no se cuenta dos veces", () => {
    const r = calcularRentabilidad({
      ...conTransporte,
      costosManuales: [{ categoria: "Transporte y fletes", monto: 200_000 } as EventoCosto],
      costoTransporte: { costo: 165_000, fuente: "rutas" },
    });
    expect(r.costos.transporte).toBe(0);
    expect(r.costos.transporteFuente).toBe("manual");
    expect(r.costos.total).toBe(100 * 15_000 + 600_000 + 200_000);
  });

  it("sin rutas ni costo manual, el transporte cobrado sigue faltando", () => {
    const r = calcularRentabilidad({ ...conTransporte, costoTransporte: { costo: 0, fuente: "sin_datos" } });
    expect(r.costos.transporteFuente).toBe("sin_datos");
    expect(r.costosFaltantes).toContain("Transporte (cobrado, sin costo cargado)");
  });
});

describe("réplica SQL del margen (F3.4)", () => {
  it("el caso de prueba de _fn_rentabilidad_evento da lo mismo aquí: ventas 5 M, costo 1,1 M, 78 %", () => {
    // Evento sin cotización, consumo libre de $5 M, costos manuales $1 M (incluye transporte) e imprevistos 10 %.
    const r = calcularRentabilidad({
      platos: [], personal: [], menaje: [], transporte: [], costoPorPlato: new Map(), pagosPersonal: [],
      costosManuales: [{ categoria: "Transporte y fletes", monto: 300_000 } as EventoCosto, { categoria: "Otros", monto: 700_000 } as EventoCosto],
      imprevistoPct: 10, totalCotizado: 0, precioLugar: 0,
      consumosAdicionales: [{ plato_id: null, cantidad: 1, subtotal: 5_000_000 }],
      costoTransporte: { costo: 999_999, fuente: "rutas" },
    });
    expect(r.ingresos.total).toBe(5_000_000);
    expect(Math.round(r.costos.total)).toBe(1_100_000);
    expect(r.margen).toBeCloseTo(78, 5);
  });
});

describe("cocina en el margen (QA3 #2)", () => {
  it("mermas, mano de obra medida y CIF suman al costo igual que _fn_rentabilidad_evento", () => {
    // Alimentos 1 M, mano de obra 100.000, CIF 5 % sobre (1 M + 100.000) = 55.000, mermas 20.000, imprevisto 10 %.
    const r = calcularRentabilidad({
      platos: [{ plato_id: "p1", cantidad: 100, subtotal: 3_000_000 }],
      personal: [], menaje: [], transporte: [], costoPorPlato: new Map([["p1", 10_000]]), pagosPersonal: [],
      costosManuales: [], imprevistoPct: 10, totalCotizado: 3_000_000, precioLugar: 0,
      cocina: { mermas: 20_000, manoObra: 100_000 }, cifPct: 5,
    });
    expect(r.costos.cif).toBe(55_000);
    expect(Math.round(r.costos.total)).toBe(Math.round((1_000_000 + 100_000 + 55_000 + 20_000) * 1.1));
    expect(r.costos.alimentosConCompras).toBe(false);
  });
});

describe("rentabilidad con cambios del evento y menaje roto (recorrido 2026-12-02)", () => {
  it("un cambio de invitados no aparece como descuento y el total cuadra con el cierre", () => {
    // Cotizado 6 M para 100; el cliente pasa a 110: los platos ya suben a 5,5 M y el cambio cobra 0,5 M.
    const r = calcularRentabilidad({
      ...base,
      platos: [{ plato_id: "p1", cantidad: 110, subtotal: 5_500_000 }],
      consumosAdicionales: [{ plato_id: null, tipo: "cambio_evento", cantidad: 1, subtotal: 500_000 }],
      menajePerdido: 56_000,
      menajeNoDespachado: 9_000,
    });
    expect(r.ingresos.cambios).toBe(500_000);
    expect(r.ingresos.ajuste).toBe(0);
    // Igual que fn_reporte_facturacion_evento.total_a_facturar: cotizado − no salió + consumos + perdido.
    expect(r.ingresos.total).toBe(6_000_000 - 9_000 + 500_000 + 56_000);
    // El costo de alimentos sale de las 110 porciones, sin contar dos veces el cargo del cambio.
    expect(r.costos.alimentos).toBe(110 * 15_000);
  });

  it("una baja que no se retiene resta del ingreso sin aparecer como descuento", () => {
    // Cotizado 6 M para 100; bajan a 80: los platos quedan en 4 M y la baja es un cargo de −1 M.
    const r = calcularRentabilidad({
      ...base,
      platos: [{ plato_id: "p1", cantidad: 80, subtotal: 4_000_000 }],
      consumosAdicionales: [{ plato_id: null, tipo: "baja_evento", cantidad: 1, subtotal: -1_000_000 }],
    });
    expect(r.ingresos.ajuste).toBe(0);
    expect(r.ingresos.total).toBe(5_000_000);
  });

  it("un descuento real de la cotización sigue apareciendo aunque haya cambios", () => {
    const r = calcularRentabilidad({
      ...base,
      totalCotizado: 5_700_000,
      platos: [{ plato_id: "p1", cantidad: 110, subtotal: 5_500_000 }],
      consumosAdicionales: [{ plato_id: null, tipo: "cambio_tardio", cantidad: 1, subtotal: 500_000 }],
    });
    expect(r.ingresos.ajuste).toBe(-300_000);
  });
});

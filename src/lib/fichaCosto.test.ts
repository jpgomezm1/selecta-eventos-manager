import { describe, expect, it } from "vitest";
import { PARAMETROS_EXCEL, calcularFicha, redondearArriba } from "./fichaCosto";

describe("ficha de costo (F2.3.2)", () => {
  it("reproduce el Excel de costos: Lajitas de solomito 3 pimientas (Anexo B)", () => {
    // Materia prima $27.754 · MO 5 min directa ($666) + 10 min indirecta ($600) · CIF 5 % → costo $30.471 → precio $54.000
    const f = calcularFicha({ materiaPrimaReceta: 27754, porciones: 1, minutosDirecta: 5, minutosIndirecta: 10, precioVigente: 54000 }, PARAMETROS_EXCEL);
    expect(f.manoObraDirecta).toBeCloseTo(666);
    expect(f.manoObraIndirecta).toBeCloseTo(600);
    expect(Math.round(f.cif)).toBe(1451);
    expect(Math.round(f.costoReceta)).toBe(30471);
    expect(f.precioSugerido).toBe(54000);
    expect(f.semaforo).toBe("verde");
  });

  it("divide por porciones y suma el empaque por porción", () => {
    const f = calcularFicha({ materiaPrimaReceta: 100000, porciones: 10, costoEmpaque: 500, minutosDirecta: 30 }, PARAMETROS_EXCEL);
    // base = 100.000 + 5.000 + 3.996 = 108.996 · CIF 5.449,8 → 114.445,8 ÷ 10 = 11.444,58 → ÷ 0,57 = 20.078 → 21.000
    expect(f.costoPorcion).toBeCloseTo(11444.58, 1);
    expect(f.precioSugerido).toBe(21000);
    expect(f.semaforo).toBe("sin_precio");
  });

  it("semáforo según el margen real contra el objetivo", () => {
    const base = { materiaPrimaReceta: 10000, porciones: 1 };
    expect(calcularFicha({ ...base, precioVigente: 20000 }, PARAMETROS_EXCEL).semaforo).toBe("verde"); // 47,5 %
    expect(calcularFicha({ ...base, precioVigente: 18000 }, PARAMETROS_EXCEL).semaforo).toBe("amarillo"); // 41,7 %
    expect(calcularFicha({ ...base, precioVigente: 14000 }, PARAMETROS_EXCEL).semaforo).toBe("rojo"); // 25 %
    expect(calcularFicha({ materiaPrimaReceta: 0, porciones: 1, precioVigente: 5000 }, PARAMETROS_EXCEL).semaforo).toBe("sin_costo");
  });

  it("redondea hacia arriba al múltiplo", () => {
    expect(redondearArriba(53457.9, 1000)).toBe(54000);
    expect(redondearArriba(54000, 1000)).toBe(54000);
    expect(redondearArriba(1234, 0)).toBe(1234);
  });
});

describe("ficha de producto de reventa (F2.3.9)", () => {
  it("una botella cuesta lo que se compró: sin CIF ni aviso de mano de obra", () => {
    const f = calcularFicha({ materiaPrimaReceta: 44382, porciones: 1, precioVigente: 62000, esReventa: true }, PARAMETROS_EXCEL);
    expect(f.cif).toBe(0);
    expect(f.costoPorcion).toBe(44382);
    expect(f.sinManoObra).toBe(false);
    expect(Math.round(f.margenReal!)).toBe(28);
    expect(f.semaforo).toBe("rojo");
    expect(f.precioSugerido).toBe(78000);
  });
});

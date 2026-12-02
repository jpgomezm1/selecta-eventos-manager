import { describe, expect, it } from "vitest";
import { computeChecklist, type ChecklistData } from "./eventoChecklist";

const base: ChecklistData = {
  personalAsignadoCount: 0,
  personalRequeridoCount: 0,
  ordenCompra: null,
  menajeReserva: null,
  transporteOrden: null,
  fechaEvento: "2099-01-23",
  estadoLiquidacion: "pendiente",
  menajeDespachado: false,
};
const item = (d: ChecklistData, key: string) => computeChecklist(d).items.find((i) => i.key === key)!;

describe("lista de progreso del evento", () => {
  it("el transporte se da por programado con los tramos del plan de camiones", () => {
    expect(item({ ...base, tramos: { total: 3, programados: 3 } }, "transporte_programado").completed).toBe(true);
    expect(item({ ...base, tramos: { total: 3, programados: 2 } }, "transporte_programado").completed).toBe(false);
    // Sin tramos, la orden vieja sigue sirviendo.
    expect(item({ ...base, transporteOrden: { estado: "programado" } }, "transporte_programado").completed).toBe(true);
  });

  it("un evento cerrado o facturado cuenta como ejecutado aunque la fecha sea futura", () => {
    expect(item({ ...base, estadoEvento: "facturado" }, "evento_ejecutado").completed).toBe(true);
    expect(item({ ...base, estadoEvento: "congelado" }, "evento_ejecutado").completed).toBe(false);
  });

  it("si un cambio dejó compras pendientes, lo dice", () => {
    const c = item({ ...base, ordenCompra: { estado: "pendiente" } }, "orden_compra_completada");
    expect(c.completed).toBe(false);
    expect(c.label).toContain("por comprar");
  });
});

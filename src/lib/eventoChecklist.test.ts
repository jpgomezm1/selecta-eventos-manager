import { describe, expect, it } from "vitest";
import { avisoCambioEtapa, computeChecklist, type ChecklistData } from "./eventoChecklist";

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

  it("la facturación la define Finanzas y es lo primero que sigue", () => {
    const pendiente = computeChecklist({ ...base, facturacionDefinida: false });
    expect(pendiente.items[0]).toMatchObject({ key: "facturacion_definida", completed: false, tab: "financiero" });
    expect(item({ ...base, facturacionDefinida: true }, "facturacion_definida").completed).toBe(true);
    // Sin el dato (datos viejos) no aparece la tarea.
    expect(computeChecklist(base).items.some((i) => i.key === "facturacion_definida")).toBe(false);
  });
});

describe("aviso al iniciar o cerrar el evento (QA2 #15)", () => {
  const items = [
    { key: "menaje_despachado", label: "Menaje despachado", completed: false },
    { key: "personal_asignado", label: "Personal asignado", completed: true },
    { key: "menaje_devuelto", label: "Menaje devuelto", completed: false },
  ];
  it("dice qué falta y si todavía no es el día", () => {
    const a = avisoCambioEtapa("en_ejecucion", items, "2026-12-30", "2026-12-22");
    expect(a.description).toContain("todavía no es hoy");
    expect(a.description).toContain("Falta: Menaje despachado.");
    expect(a.description).not.toContain("Personal asignado");
  });
  it("al cerrar mira el menaje devuelto", () => {
    const a = avisoCambioEtapa("cerrado_operativo", items, "2026-12-20", "2026-12-22");
    expect(a.description).toContain("Falta: Menaje devuelto.");
    expect(a.confirmText).toBe("Cerrar operación");
  });
});

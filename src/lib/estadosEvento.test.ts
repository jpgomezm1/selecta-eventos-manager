import { describe, expect, it } from "vitest";
import { accionHacia, TRANSICIONES } from "./estadosEvento";

describe("estados del evento (F0.5.2)", () => {
  it("no hay saltos: de confirmado no se pasa a facturado", () => {
    expect(TRANSICIONES.confirmado).not.toContain("facturado");
    expect(TRANSICIONES.pagado).toEqual([]);
    expect(TRANSICIONES.cancelado).toEqual([]);
  });
  it("textos de las acciones", () => {
    expect(accionHacia("tentativo", "confirmado")).toBe("Confirmar");
    expect(accionHacia("congelado", "confirmado")).toBe("Volver a confirmado");
    expect(accionHacia("confirmado", "cancelado")).toBe("Cancelar evento");
  });
});

import { describe, expect, it } from "vitest";
import { admitePedidos } from "./pedidosCliente";

describe("sobre qué ítems se piden cambios", () => {
  it("servicio y logística no; menú, menaje, lugar y agregar algo sí", () => {
    expect(admitePedidos("personal")).toBe(false);
    expect(admitePedidos("transporte")).toBe(false);
    expect(admitePedidos("plato")).toBe(true);
    expect(admitePedidos("menaje")).toBe(true);
    expect(admitePedidos("lugar")).toBe(true);
    expect(admitePedidos("general")).toBe(true);
  });
});

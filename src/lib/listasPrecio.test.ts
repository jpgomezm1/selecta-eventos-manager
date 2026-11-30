import { describe, expect, it } from "vitest";
import { precioConLista, type ListaConItems } from "./listasPrecio";

const lista: ListaConItems = {
  lista: { id: "l", nombre: "Corporativos", pct_descuento: 8, vigente_desde: "2026-01-01", vigente_hasta: "2026-12-31", activa: true },
  especiales: [{ item_tipo: "plato", item_id: "p-especial", precio: 20_000 }],
};

describe("listas de precios (F1.1.5)", () => {
  it("cliente con lista −8% cotiza con su lista", () => {
    expect(precioConLista(lista, "plato", "otro", 50_000, "2026-11-30")).toBe(46_000);
  });
  it("el precio especial manda sobre el %", () => {
    expect(precioConLista(lista, "plato", "p-especial", 50_000, "2026-11-30")).toBe(20_000);
  });
  it("lista vencida o inactiva = precio base", () => {
    expect(precioConLista(lista, "plato", "otro", 50_000, "2027-01-02")).toBe(50_000);
    expect(precioConLista({ ...lista, lista: { ...lista.lista, activa: false } }, "plato", "otro", 50_000, "2026-11-30")).toBe(50_000);
  });
  it("sin lista = precio base", () => expect(precioConLista(null, "menaje", "m", 1_000)).toBe(1_000));
});

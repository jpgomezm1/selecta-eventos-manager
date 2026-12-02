import { describe, expect, it } from "vitest";
import { armarCarta, filtrarCarta, seccionDeCategoria } from "./cartaPlatos";

const p = (nombre: string, categoria: string | null) => ({ nombre, categoria });

describe("carta visual de platos", () => {
  it("junta categorías repetidas y ordena como una carta", () => {
    const carta = armarCarta([
      p("Mousse", "Postres"),
      p("Salmón al grill", "Fuerte"),
      p("Ceviche", "Entrada"),
      p("Ensalada César", "Entradas"),
      p("Mojito", "Cocteles"),
      p("Croqueta", "Pasaboca"),
      p("Algo raro", "Categoría nueva"),
    ]);
    expect(carta.map((s) => s.titulo)).toEqual(["Pasabocas", "Entradas", "Platos fuertes", "Postres", "Barra y bebidas", "Más del portafolio"]);
    expect(carta.find((s) => s.titulo === "Entradas")!.platos.map((x) => x.nombre)).toEqual(["Ceviche", "Ensalada César"]);
  });

  it("reconoce categorías con tildes o sin ellas", () => {
    expect(seccionDeCategoria("Guarnición")).toBe("Acompañamientos");
    expect(seccionDeCategoria("Panaderia")).toBe("Panadería y desayunos");
    expect(seccionDeCategoria(null)).toBe("Más del portafolio");
  });

  it("busca sin tildes", () => {
    expect(filtrarCarta([p("Salmón al grill", "Fuerte"), p("Lomo", "Fuerte")], "salmon").map((x) => x.nombre)).toEqual(["Salmón al grill"]);
  });
});

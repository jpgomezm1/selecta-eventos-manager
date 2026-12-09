import { describe, expect, it } from "vitest";
import { fechaLocal, formatCantidad, formatCOP, formatFecha, formatFechaLarga, formatNumero, formatPrecioLinea } from "./formato";

describe("formato (F0.7.3 / F0.7.4)", () => {
  it("línea en $0 de la propuesta dice Incluido", () => {
    expect(formatPrecioLinea(0)).toBe("Incluido");
    expect(formatPrecioLinea(15000)).toBe("$ 15.000");
  });
  it("dinero en pesos colombianos", () => {
    expect(formatCOP(12066000)).toBe("$ 12.066.000");
    expect(formatCOP("3864300.4")).toBe("$ 3.864.300");
    expect(formatCOP(null)).toBe("$ 0");
  });
  it("números", () => expect(formatNumero(1.5)).toBe("1,5"));
  it("una fecha yyyy-MM-dd no se corre un día", () => {
    expect(fechaLocal("2026-12-05").getDate()).toBe(5);
    expect(formatFecha("2026-12-05")).toBe("05/12/2026");
    expect(formatFechaLarga("2026-12-05")).toBe("sábado, 5 de diciembre de 2026");
  });
});

describe("formatCantidad (recorrido #29)", () => {
  it("gramos y ml en entero hacia arriba; kg con dos decimales", () => {
    expect(formatCantidad(2533.33, "ml")).toBe("2.534");
    expect(formatCantidad(65.67, "gr")).toBe("66");
    expect(formatCantidad(15, "gr")).toBe("15");
    expect(formatCantidad(1.2345, "kg")).toBe("1,24");
    expect(formatCantidad(3, "kg")).toBe("3");
  });
});

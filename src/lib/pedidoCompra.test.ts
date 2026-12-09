import { describe, expect, it } from "vitest";
import { enlaceCorreo, lineaPedido, textoPedido } from "./pedidoCompra";

describe("lineaPedido", () => {
  it("por paquetes", () => {
    expect(lineaPedido({ insumo: "Margarina", unidad: "gr", paquetes: 3, presentacion_cantidad: 250, presentacion_unidad: "gr", cantidad_pedida: 750 })).toBe(
      "3 × Margarina (250 gr)"
    );
  });
  it("a granel pasa a kilos y litros", () => {
    expect(lineaPedido({ insumo: "Tomate", unidad: "gr", paquetes: null, presentacion_cantidad: null, presentacion_unidad: null, cantidad_pedida: 1500 })).toBe("1,5 kg de Tomate");
    expect(lineaPedido({ insumo: "Leche", unidad: "ml", paquetes: null, presentacion_cantidad: null, presentacion_unidad: null, cantidad_pedida: 2000 })).toBe("2 lt de Leche");
    // recorrido #29: sin decimales raros
    expect(lineaPedido({ insumo: "Crema", unidad: "ml", paquetes: null, presentacion_cantidad: null, presentacion_unidad: null, cantidad_pedida: 2533.33 })).toBe("2,6 lt de Crema");
    expect(lineaPedido({ insumo: "Sal", unidad: "gr", paquetes: null, presentacion_cantidad: null, presentacion_unidad: null, cantidad_pedida: 65.67 })).toBe("66 gr de Sal");
    expect(lineaPedido({ insumo: "Limón", unidad: "und", paquetes: null, presentacion_cantidad: null, presentacion_unidad: null, cantidad_pedida: 12 })).toBe("12 und de Limón");
  });
});

describe("textoPedido", () => {
  const p = {
    numero: "PC-00012",
    proveedor: "COLANTA",
    contacto: "Marta Ruiz",
    fecha_requerida: "2026-12-17",
    items: [{ insumo: "Margarina", unidad: "gr", paquetes: 3, presentacion_cantidad: 250, presentacion_unidad: "gr", cantidad_pedida: 750 }],
  };
  it("saluda al contacto, nombra la fecha y lista los insumos", () => {
    const t = textoPedido(p);
    expect(t).toContain("Hola Marta, de Selecta. Este es nuestro pedido PC-00012 para el jueves 17 de diciembre:");
    expect(t).toContain("• 3 × Margarina (250 gr)");
  });
  it("arma el correo con asunto", () => {
    expect(enlaceCorreo("ventas@colanta.co", p)).toMatch(/^mailto:ventas@colanta\.co\?subject=Pedido%20PC-00012/);
  });
});

import { factorUnidad } from "./pedidoCompra";

describe("factorUnidad", () => {
  it("convierte peso y volumen", () => {
    expect(factorUnidad("kg", "gr")).toBe(1000);
    expect(factorUnidad("lt", "ml")).toBe(1000);
    expect(factorUnidad("gr", "kg")).toBe(0.001);
    expect(factorUnidad("und", "und")).toBe(1);
  });
  it("no mezcla peso con unidades", () => {
    expect(factorUnidad("kg", "und")).toBeNull();
  });
});

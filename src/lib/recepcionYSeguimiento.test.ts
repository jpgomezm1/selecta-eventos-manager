import { describe, expect, it } from "vitest";
import { cruzarFactura, notaExtras } from "./recepcionFactura";
import { estadoSeguimiento, ordenarSeguimiento, porLlegarPorInsumo, type LineaSeguimiento } from "./seguimientoCompras";

describe("cruce de la factura con el pedido", () => {
  const pedido = [
    { ingrediente_id: "salmon", unidad: "gr", pendiente: 20000 },
    { ingrediente_id: "limon", unidad: "gr", pendiente: 5000 },
    { ingrediente_id: "hielo", unidad: "und", pendiente: 10 },
    { ingrediente_id: "eneldo", unidad: "gr", pendiente: 200 },
  ];

  it("marca lo que coincide, lo distinto, la unidad rara y lo que no viene", () => {
    const { renglones, extras } = cruzarFactura(pedido, [
      { nombre_factura: "SALMON FRESCO", cantidad: 20, unidad: "kg", costo_total: 1_400_000, ingrediente_id: "salmon" },
      { nombre_factura: "LIMON TAHITI", cantidad: 3, unidad: "kg", costo_total: 12_000, ingrediente_id: "limon" },
      { nombre_factura: "HIELO", cantidad: 30, unidad: "kg", costo_total: 30_000, ingrediente_id: "hielo" },
      { nombre_factura: "DOMICILIO", cantidad: 1, unidad: "und", costo_total: 8_000, ingrediente_id: null },
    ]);
    expect(renglones.get("salmon")).toMatchObject({ estado: "coincide", cantidad: 20000, costo: 1_400_000 });
    expect(renglones.get("limon")).toMatchObject({ estado: "distinta", cantidad: 3000 });
    expect(renglones.get("hielo")).toMatchObject({ estado: "unidad", cantidad: null, costo: 30_000 });
    expect(renglones.get("eneldo")).toMatchObject({ estado: "no_viene", cantidad: null });
    expect(extras.map((e) => e.nombre_factura)).toEqual(["DOMICILIO"]);
    expect(notaExtras(extras)).toBe("En la factura y no en el pedido: DOMICILIO (1 und).");
  });

  it("suma dos renglones de la factura que son el mismo insumo", () => {
    const { renglones } = cruzarFactura(pedido, [
      { nombre_factura: "SALMON A", cantidad: 12, unidad: "kg", costo_total: 800_000, ingrediente_id: "salmon" },
      { nombre_factura: "SALMON B", cantidad: 8000, unidad: "gr", costo_total: 600_000, ingrediente_id: "salmon" },
    ]);
    expect(renglones.get("salmon")).toMatchObject({ estado: "coincide", cantidad: 20000, costo: 1_400_000 });
  });

  it("sin extras no agrega nota", () => {
    expect(notaExtras([])).toBeNull();
  });
});

describe("seguimiento de compras", () => {
  const base: LineaSeguimiento = {
    item_id: "1", pedido_id: "p", numero: "PC-1", estado: "enviado", proveedor: "X", telefono: null,
    fecha_requerida: "2026-12-10", enviado_at: null, ultima_recepcion: null, ingrediente_id: "a", insumo: "A",
    unidad: "gr", cantidad_pedida: 1000, cantidad_recibida: 0, pendiente: 1000, costo_estimado: 0, costo_real: null, destinos: [],
  };
  const hoy = "2026-12-05";

  it("clasifica cada renglón", () => {
    expect(estadoSeguimiento(base, hoy)).toBe("por_llegar");
    expect(estadoSeguimiento({ ...base, fecha_requerida: "2026-12-01" }, hoy)).toBe("atrasado");
    expect(estadoSeguimiento({ ...base, cantidad_recibida: 400, pendiente: 600 }, hoy)).toBe("parcial");
    expect(estadoSeguimiento({ ...base, estado: "recibido", cantidad_recibida: 1000, pendiente: 0 }, hoy)).toBe("llego");
    expect(estadoSeguimiento({ ...base, estado: "recibido", cantidad_recibida: 500, pendiente: 0 }, hoy)).toBe("cerrado_incompleto");
  });

  it("ordena con los atrasados primero y suma lo que viene en camino", () => {
    const lineas = [
      { ...base, item_id: "llego", insumo: "B", estado: "recibido", cantidad_recibida: 1000, pendiente: 0 },
      { ...base, item_id: "porllegar", insumo: "C" },
      { ...base, item_id: "atrasado", insumo: "D", fecha_requerida: "2026-12-01" },
    ];
    expect(ordenarSeguimiento(lineas, hoy).map((l) => l.item_id)).toEqual(["atrasado", "porllegar", "llego"]);
    expect(porLlegarPorInsumo([{ ingrediente_id: "a", pendiente: 300 }, { ingrediente_id: "a", pendiente: 200 }, { ingrediente_id: "b", pendiente: 0 }]))
      .toEqual(new Map([["a", 500]]));
  });
});

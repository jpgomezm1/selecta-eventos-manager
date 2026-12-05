import { describe, expect, it } from "vitest";
import { cruzarFactura, itemsDesdeCorreo, unidadUbl, type LineaCorreo } from "./recepcionFactura";

const SALMON = "salmon";
const lineas: LineaCorreo[] = [
  { ingrediente_id: SALMON, descripcion: "Salmon Fresco", cantidad_factura: 1.88, unidad_factura: "58", cantidad: 1880, costo_total: 131600 },
  { ingrediente_id: null, descripcion: "Palmitos de cangrejo", cantidad_factura: 1, unidad_factura: "94", cantidad: null, costo_total: 8740 },
];

describe("recepción con la factura del correo", () => {
  it("las líneas asociadas entran en la unidad del insumo y cruzan con el pedido", () => {
    const items = itemsDesdeCorreo(lineas, (id) => (id === SALMON ? "gr" : undefined));
    const cruce = cruzarFactura([{ ingrediente_id: SALMON, unidad: "gr", pendiente: 1880 }], items);
    expect(cruce.renglones.get(SALMON)).toMatchObject({ estado: "coincide", cantidad: 1880, costo: 131600 });
    expect(cruce.renglones.get(SALMON)?.comoViene).toContain("1.88 kg");
  });

  it("si llegó otra cantidad la marca para revisar", () => {
    const items = itemsDesdeCorreo(lineas, (id) => (id === SALMON ? "gr" : undefined));
    const cruce = cruzarFactura([{ ingrediente_id: SALMON, unidad: "gr", pendiente: 2500 }], items);
    expect(cruce.renglones.get(SALMON)?.estado).toBe("distinta");
  });

  it("lo que no está en el pedido queda como extra con la unidad de la factura", () => {
    const items = itemsDesdeCorreo(lineas, (id) => (id === SALMON ? "gr" : undefined));
    const cruce = cruzarFactura([{ ingrediente_id: SALMON, unidad: "gr", pendiente: 1880 }], items);
    expect(cruce.extras).toEqual([expect.objectContaining({ nombre_factura: "Palmitos de cangrejo", cantidad: 1, unidad: "und" })]);
  });

  it("un insumo asociado que no está en el pedido también es extra", () => {
    const items = itemsDesdeCorreo(lineas, () => undefined);
    const cruce = cruzarFactura([{ ingrediente_id: "otro", unidad: "gr", pendiente: 100 }], items);
    expect(cruce.renglones.get("otro")?.estado).toBe("no_viene");
    expect(cruce.extras).toHaveLength(2);
    expect(unidadUbl("KGM")).toBe("kg");
  });
});

import { describe, expect, it } from "vitest";
import { estadoCuentaTercero } from "./terceros";

const base = { proveedor_id: "p", costo_unitario: 100, cuentas_por_pagar: null };
const cxp = (estado: string, origen: string, numero_factura: string | null = null) => ({ estado, origen, numero_factura, monto: 100, vencimiento: "2027-01-01" });

describe("estado de la cuenta del servicio de tercero", () => {
  it("dice qué falta", () => {
    expect(estadoCuentaTercero({ ...base, proveedor_id: null })).toBe("Falta el proveedor");
    expect(estadoCuentaTercero(base)).toBe("Se crea al confirmar el evento");
    expect(estadoCuentaTercero({ ...base, cuentas_por_pagar: cxp("pendiente", "tercero") })).toBe("Por pagar · falta la factura");
    expect(estadoCuentaTercero({ ...base, cuentas_por_pagar: cxp("pendiente", "factura_compra", "FE-9") })).toBe("Por pagar · factura FE-9");
    expect(estadoCuentaTercero({ ...base, cuentas_por_pagar: cxp("pagada", "factura_compra") })).toBe("Pagada");
  });
});

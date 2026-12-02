import { describe, expect, it } from "vitest";
import { CONDICIONES_VACIAS, condicionesAPayload, condicionesDesdeCliente } from "./condicionesPago";

describe("condiciones de pago del cliente (T.1.1)", () => {
  it("los campos vacíos quedan en null: usan el parámetro general", () => {
    expect(condicionesAPayload(CONDICIONES_VACIAS)).toEqual({
      modalidad_pago: "anticipo", pct_anticipo: null, dias_limite_anticipo: null, dias_limite_saldo: null,
      plazo_credito: null, cupo_credito: null, control_despacho: "alerta", modo_iva: null, lista_precio_id: null,
    });
  });

  it("los números escritos con puntos de miles o símbolos se guardan limpios", () => {
    const p = condicionesAPayload({ ...CONDICIONES_VACIAS, modalidad_pago: "credito", plazo_credito: "30", cupo_credito: "$ 50000000", pct_anticipo: "50%" });
    expect(p.plazo_credito).toBe(30);
    expect(p.cupo_credito).toBe(50_000_000);
    expect(p.pct_anticipo).toBe(50);
  });

  it("ida y vuelta: lo que viene del cliente vuelve al formulario sin perder datos", () => {
    const f = condicionesDesdeCliente({ modalidad_pago: "prepago", pct_anticipo: 100, plazo_credito: null, control_despacho: "bloqueo" });
    expect(f.modalidad_pago).toBe("prepago");
    expect(f.pct_anticipo).toBe("100");
    expect(f.plazo_credito).toBe("");
    expect(condicionesAPayload(f).control_despacho).toBe("bloqueo");
    expect(condicionesDesdeCliente({}).modalidad_pago).toBe("anticipo");
  });
});

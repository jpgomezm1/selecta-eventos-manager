import { describe, expect, it, vi } from "vitest";

const capturado = vi.hoisted(() => ({ texto: "", nombre: "", paginas: 0 }));
vi.mock("jspdf", async () => {
  const real = (await vi.importActual<typeof import("jspdf")>("jspdf")).default;
  class Capturado extends real {
    constructor(...a: ConstructorParameters<typeof real>) {
      super(...a);
      (this as unknown as { save: (n?: string) => void }).save = (n?: string) => {
        capturado.texto = this.output();
        capturado.nombre = n ?? "";
        capturado.paginas = this.getNumberOfPages();
      };
    }
  }
  return { default: Capturado };
});

import { generarComprobantesPDF } from "./comprobante-pago-pdf";
import { agruparPorPersona, type LineaLiquidacion } from "./liquidacion";

const linea = (p: Partial<LineaLiquidacion>): LineaLiquidacion => ({
  linea_id: "l", evento_personal_id: "ep", personal_id: "p1", nombre: "Ana Ruiz", cedula: "43111222", telefono: null,
  evento_id: "e", evento: "Boda Valentina", fecha: "2026-12-05", cargo: "Mesero", modalidad: "por_hora", horas: 5, horas_base: 5,
  base: 115000, pago_extra: 34500, recargos: 0, recargos_detalle: [], ajuste: 10000, motivo_ajuste: "Transporte", total: 159500, avisos: [],
  numero_comprobante: "CP-000007", ...p,
});

describe("Comprobantes de pago (F2.1.9)", () => {
  it("una página por persona con turnos, ajuste y total", async () => {
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new Error("sin red")));
    await generarComprobantesPDF({
      desde: "2026-12-01",
      hasta: "2026-12-15",
      fechaPago: "2026-12-16",
      metodo: "transferencia",
      personas: agruparPorPersona([linea({}), linea({ personal_id: "p2", nombre: "Luis Mora", cedula: "71000999", numero_comprobante: "CP-000008", ajuste: 0, total: 149500 })]),
    });
    expect(capturado.nombre).toBe("comprobantes-2026-12-01-a-2026-12-15.pdf");
    expect(capturado.paginas).toBe(2);
    for (const t of ["CP-000007", "CP-000008", "Ana Ruiz", "43111222", "Luis Mora", "Boda Valentina", "Transporte", "transferencia"]) {
      expect(capturado.texto).toContain(t);
    }
  });
});

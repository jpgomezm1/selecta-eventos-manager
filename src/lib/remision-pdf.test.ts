import { describe, expect, it, vi } from "vitest";

const capturado = vi.hoisted(() => ({ texto: "", nombre: "" }));
vi.mock("jspdf", async () => {
  const real = (await vi.importActual<typeof import("jspdf")>("jspdf")).default;
  class Capturado extends real {
    constructor(...a: ConstructorParameters<typeof real>) {
      super(...a);
      (this as unknown as { save: (n?: string) => void }).save = (n?: string) => {
        capturado.texto = this.output();
        capturado.nombre = n ?? "";
      };
    }
  }
  return { default: Capturado };
});

import { generarRemisionPDF } from "./remision-pdf";

// PNG 1×1 válido
const PNG = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==";

describe("PDF de la remisión (F1.3.6)", () => {
  it("incluye número, evento, cantidades, nota y firmantes", async () => {
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new Error("sin red")));
    await generarRemisionPDF({
      numero: "REM-0007",
      emitida: "2026-11-30T18:00:00Z",
      evento: { nombre: "Boda Valentina", fecha: "2026-12-10", salida: "2026-12-09" },
      entrega: "Sebastián Ruiz",
      recibe: { nombre: "Carlos Pérez", documento: "71555444", placa: "WMX482" },
      items: [
        { nombre: "Copa de vino tinto", unidad: "unidad", pedida: 110, cantidad: 100, nota: "canasta incompleta" },
        { nombre: "Silla Tiffany dorada", unidad: "unidad", pedida: 100, cantidad: 100, nota: null },
      ],
      firmaEntrega: PNG,
      firmaRecibe: PNG,
      observaciones: null,
    });
    const { texto, nombre } = capturado;
    expect(nombre).toBe("REM-0007-Boda-Valentina.pdf");
    for (const t of ["REM-0007", "Boda Valentina", "Copa de vino tinto", "canasta incompleta", "Carlos P", "71555444", "WMX482"]) {
      expect(texto).toContain(t);
    }
    expect(texto).toContain("/Subtype /Image");
  });
});

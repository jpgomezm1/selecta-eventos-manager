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

import { generarActaPDF } from "./acta-cierre-pdf";

const PNG = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==";

describe("PDF del acta de cierre (F1.4.7)", () => {
  it("trae consumos, faltantes, incidentes, observaciones y las dos firmas", async () => {
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new Error("sin red")));
    await generarActaPDF({
      id: "a1",
      created_at: "2026-11-30T23:00:00Z",
      cliente_nombre: "Laura Restrepo",
      cliente_documento: "43123456",
      encargado_nombre: "Jhonatan",
      observaciones: "Faltaron 5 copas",
      resultado: null,
      comentario_cliente: null,
      firma_cliente: PNG,
      resumen: {
        evento: { nombre: "Boda Restrepo", fecha: "2026-11-30", invitados: 120, ubicacion: "Fizebad", cliente: "Familia Restrepo" },
        consumos: [{ concepto: "Botella de vino", cantidad: 2, precio: 85000, subtotal: 170000 }],
        total_consumos: 170000,
        faltantes: [{ nombre: "Copa de vino tinto", rotos: 3, perdidos: 2, costo_reposicion: 9500, valor: 47500 }],
        menaje_contado: true,
        incidentes: [{ descripcion: "Llovió en el montaje", gravedad: "baja" }],
      },
    });
    const { texto, nombre } = capturado;
    expect(nombre).toBe("Acta-Boda-Restrepo.pdf");
    for (const t of ["Boda Restrepo", "Botella de vino", "Copa de vino tinto", "3 rotos y 2 perdidos", "Llovi", "Faltaron 5 copas", "Laura Restrepo", "43123456", "Jhonatan"]) {
      expect(texto).toContain(t);
    }
    expect(texto).toContain("/Subtype /Image");
  });

  it("reporte del encargado: sin firma del cliente, con resultado y comentario", async () => {
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new Error("sin red")));
    await generarActaPDF({
      id: "a2",
      created_at: "2026-12-02T23:00:00Z",
      cliente_nombre: null,
      cliente_documento: null,
      firma_cliente: null,
      encargado_nombre: "Jhonatan",
      resultado: "con_novedades",
      observaciones: "El postre llego tarde",
      comentario_cliente: "Muy contentos con el servicio",
      resumen: {
        evento: { nombre: "Fiesta Gomez", fecha: "2026-12-02", invitados: 50, ubicacion: null, cliente: null },
        consumos: [],
        total_consumos: 0,
        faltantes: [],
        menaje_contado: false,
        incidentes: [],
      },
    });
    const { texto, nombre } = capturado;
    expect(nombre).toBe("Reporte-Fiesta-Gomez.pdf");
    for (const t of ["Reporte del encargado", "novedades", "El postre llego tarde", "Muy contentos", "Jhonatan"]) {
      expect(texto).toContain(t);
    }
    expect(texto).not.toContain("Por el cliente");
  });
});

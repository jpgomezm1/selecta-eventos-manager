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

import { cantidadPedido, generarPedidoCompraPDF } from "./pedido-compra-pdf";
import type { PedidoCompra } from "@/integrations/supabase/apiCompras";

const item = (x: Partial<PedidoCompra["items"][number]>): PedidoCompra["items"][number] => ({
  id: "i",
  ingrediente_id: "g",
  insumo: "Arroz",
  unidad: "kg",
  cantidad_necesaria: 70,
  presentacion_cantidad: null,
  presentacion_unidad: null,
  paquetes: null,
  cantidad_pedida: 70,
  precio_presentacion: null,
  costo_estimado: 0,
  cantidad_recibida: null,
  precio_real: null,
  ...x,
});

describe("orden de compra en PDF", () => {
  it("dice la cantidad en paquetes cuando hay presentación", () => {
    expect(cantidadPedido(item({ paquetes: 3, presentacion_cantidad: 25, presentacion_unidad: "kg", cantidad_pedida: 75 }))).toBe("3 × 25 kg (75 kg)");
    expect(cantidadPedido(item({}))).toBe("70 kg");
  });

  it("trae número, proveedor, insumos, total y el nombre del archivo", async () => {
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new Error("sin red")));
    await generarPedidoCompraPDF({
      id: "p1",
      numero: "OC-0007",
      estado: "borrador",
      fecha_requerida: "2027-01-20",
      enviado_at: null,
      created_at: "2026-12-02T15:00:00Z",
      notas: "Entregar en la cocina",
      proveedor_id: "pr",
      proveedor: "Pescatta",
      contacto: "Ventas",
      telefono: "3000000000",
      correo: null,
      canal_pedido: "whatsapp",
      dias_entrega: 2,
      nit: "900000000",
      items: [item({ insumo: "Salmon", unidad: "gr", cantidad_pedida: 17100, precio_presentacion: 79000, costo_estimado: 1350900 })],
      total: 1350900,
      recibido: 0,
    });
    const { texto, nombre } = capturado;
    expect(nombre).toBe("Orden-de-compra-OC-0007-Pescatta.pdf");
    for (const t of ["Orden de compra", "OC-0007", "Pescatta", "Salmon", "Entregar en la cocina", "1.350.900"]) {
      expect(texto).toContain(t);
    }
  });
});

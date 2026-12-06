import { describe, expect, it } from "vitest";
import { bloqueoQueSePide } from "./bloqueosAprobacion";

// Los textos son los que devuelve la base (fn_cambiar_estado_evento, fn_validar_despacho, ensure_event_from_version).
describe("bloqueos que se levantan con una aprobación (A5)", () => {
  it("confirmar sin anticipo pide condiciones de pago", () => {
    expect(bloqueoQueSePide("Para confirmar falta el anticipo, o una aprobación de condiciones de pago.", "e1")).toEqual({
      tipo: "condiciones_pago",
      entidad: "evento",
      entidadId: "e1",
    });
  });
  it("despacho bloqueado pide levantar el bloqueo", () => {
    expect(bloqueoQueSePide("Despacho bloqueado: el cliente debe $1.000 de este evento.", "e1")?.tipo).toBe(
      "levantar_bloqueo_despacho",
    );
  });
  it("cotización vencida pide aprobarla así", () => {
    expect(bloqueoQueSePide("Esta cotización venció: actualiza los precios", "c1")).toEqual({
      tipo: "aprobar_vencida",
      entidad: "cotizacion",
      entidadId: "c1",
    });
  });
  it("otros errores no ofrecen aprobación", () => {
    expect(bloqueoQueSePide("Para aprobar, enlaza el cliente de la cotización.", "c1")).toBeNull();
  });
});

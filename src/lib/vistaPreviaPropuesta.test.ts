import { describe, expect, it } from "vitest";
import type { CotizacionItemsState } from "@/types/cotizador";
import { datosPropuesta, propuestaDesdeBorrador, rangoHoras, totalItems, type BorradorPropuesta } from "./vistaPreviaPropuesta";

const items = (): CotizacionItemsState => ({
  platos: [
    { plato_id: "p1", nombre: "Ceviche", precio_unitario: 20000, cantidad: 10 },
    { plato_id: "p2", nombre: "Lomo", precio_unitario: 50000, cantidad: 10 },
  ],
  personal: [
    {
      personal_costo_id: "c1",
      rol: "Mesero",
      tarifa_estimada_por_persona: 100000,
      cantidad: 2,
      asignados: [{ personal_id: "x", nombre_completo: "Persona interna" }],
    },
  ],
  transportes: [{ transporte_id: "t1", lugar: "Rionegro", tarifa_unitaria: 80000, cantidad: 1 }],
  menaje: [{ menaje_id: "m1", nombre: "Copa", precio_alquiler: 1000, cantidad: 20 }],
});

const borrador = (extra: Partial<BorradorPropuesta> = {}): BorradorPropuesta => ({
  nombre: "  Boda de prueba ",
  clienteNombre: "Cliente de prueba",
  invitados: 10,
  fechaEvento: "2027-01-23",
  horaInicio: "18:00:00",
  horaFin: "23:00",
  comercial: "Comercial",
  tipoEvento: "boda",
  modoIva: "sumado_visible",
  lugares: [
    { nombre: "", es_seleccionado: false },
    { id: "l1", nombre: "Hacienda", ciudad: "Rionegro", precio_referencia: 500000, es_seleccionado: true },
  ],
  opciones: [
    { id: "a", nombre_opcion: "Opción A", items: items() },
    { id: "b", nombre_opcion: "Opción B", items: items(), total_override: 2000000 },
  ],
  categoriasPlato: { p1: "Entrada", p2: "Plato fuerte" },
  ...extra,
});

describe("propuesta desde el borrador", () => {
  it("arma cotización, versiones y lugares sin guardar nada", () => {
    const d = propuestaDesdeBorrador(borrador());
    expect(d.cotizacion.nombre_cotizacion).toBe("Boda de prueba");
    expect(d.cotizacion.numero_invitados).toBe(10);
    expect(d.cotizacion.ubicacion_evento).toBe("Hacienda");
    expect(d.versiones.map((v) => v.nombre_opcion)).toEqual(["Opción A", "Opción B"]);
    expect(d.versiones[1].total_override).toBe(2000000);
    expect(d.lugares).toHaveLength(1);
    expect(d.condiciones).toEqual([]);
  });

  it("quita las personas asignadas (dato interno)", () => {
    const d = propuestaDesdeBorrador(borrador());
    expect(d.versiones[0].items.personal[0]).not.toHaveProperty("asignados");
  });

  it("completa la categoría del plato desde el catálogo", () => {
    const d = propuestaDesdeBorrador(borrador());
    const platos = d.versiones[0].items.platos as Array<{ categoria?: string | null }>;
    expect(platos.map((p) => p.categoria)).toEqual(["Entrada", "Plato fuerte"]);
  });

  it("el total de la versión es la suma de los ítems, sin el lugar", () => {
    // 200.000 + 500.000 platos · 200.000 personal · 80.000 transporte · 20.000 menaje
    expect(totalItems(items())).toBe(1000000);
    expect(propuestaDesdeBorrador(borrador()).versiones[0].total).toBe(1000000);
  });

  it("sin nombre ni comercial usa valores neutros", () => {
    const d = propuestaDesdeBorrador(borrador({ nombre: "  ", comercial: "" }));
    expect(d.cotizacion.nombre_cotizacion).toBe("Propuesta sin nombre");
    expect(datosPropuesta(d).comercial).toBeNull();
  });
});

describe("datos de la propuesta", () => {
  it("suma el lugar y aplica el IVA visible", () => {
    const v = datosPropuesta(propuestaDesdeBorrador(borrador()));
    expect(v.plantilla).toBe("boda");
    expect(v.totales.total).toBe(1500000);
    expect(v.iva.iva).toBe(285000);
    expect(v.totalMostrado).toBe(1785000);
    // QA 21-dic: por invitado con el mismo IVA del total que ve el cliente.
    expect(v.totales.porInvitado).toBe(178500);
    expect(v.lugarTexto).toBe("Hacienda, Rionegro");
  });

  it("respeta el total manual de la opción elegida", () => {
    const v = datosPropuesta(propuestaDesdeBorrador(borrador()), { indice: 1 });
    expect(v.actual?.nombre_opcion).toBe("Opción B");
    expect(v.totales.total).toBe(2000000);
  });

  it("la plantilla elegida a mano manda sobre el tipo de evento", () => {
    expect(datosPropuesta(propuestaDesdeBorrador(borrador({ plantilla: "coctel" }))).plantilla).toBe("coctel");
    expect(datosPropuesta(propuestaDesdeBorrador(borrador({ tipoEvento: "Corporativo" }))).plantilla).toBe("corporativo");
  });

  it("fecha, horario y validez", () => {
    const v = datosPropuesta(propuestaDesdeBorrador(borrador({ creadaEn: "2026-12-01T12:00:00" })));
    expect(v.fechaLarga).toBe("sábado, 23 de enero de 2027");
    expect(v.horario).toBe("18:00 – 23:00");
    expect(v.horarioMontaje).toBeNull();
    expect(v.validez).toBe("jueves, 31 de diciembre de 2026");
    expect(datosPropuesta(propuestaDesdeBorrador(borrador())).validez).toBeNull();
  });

  it("rango de horas", () => {
    expect(rangoHoras("07:00", null)).toBe("Desde 07:00");
    expect(rangoHoras(null, "10:00")).toBeNull();
  });
});

import { describe, expect, it } from "vitest";
import {
  enlaceGoogleMaps,
  enlaceTelefono,
  enlaceWaze,
  hoyJornada,
  minutosDeRetraso,
  paradaActual,
  pideEvidencia,
  siguienteAccion,
  totalesPorEmbalaje,
} from "./hojaRuta";

describe("hoja de ruta del conductor (F3.2)", () => {
  it("la entrega pasa por salí, llegué y entregado; la recogida termina en recogido", () => {
    expect(siguienteAccion("entrega_bodega", "pendiente")?.estado).toBe("en_ruta");
    expect(siguienteAccion("entrega_bodega", "en_ruta")?.estado).toBe("llego");
    expect(siguienteAccion("entrega_cocina", "llego")).toEqual({ estado: "hecha", etiqueta: "Entregado" });
    expect(siguienteAccion("recogida", "llego")?.etiqueta).toBe("Recogido");
    expect(siguienteAccion("recogida", "hecha")).toBeNull();
  });

  it("el cargue es llegué a cargar y cargado; solo entregas y recogidas piden evidencia", () => {
    expect(siguienteAccion("cargue", "pendiente")?.etiqueta).toBe("Llegué a cargar");
    expect(siguienteAccion("cargue", "llego")?.estado).toBe("hecha");
    expect(pideEvidencia("cargue")).toBe(false);
    expect(pideEvidencia("regreso")).toBe(false);
    expect(pideEvidencia("urgente")).toBe(true);
  });

  it("la parada actual es la primera sin cerrar, en orden", () => {
    const p = [
      { orden: 2, estado: "pendiente" as const },
      { orden: 1, estado: "hecha" as const },
      { orden: 3, estado: "pendiente" as const },
    ];
    expect(paradaActual(p)?.orden).toBe(2);
    expect(paradaActual([{ orden: 1, estado: "omitida" as const }])).toBeNull();
  });

  it("navega a las coordenadas si las hay, si no al nombre del lugar", () => {
    expect(enlaceGoogleMaps(6.17, -75.58, "Forest")).toContain("destination=6.17%2C-75.58");
    expect(enlaceGoogleMaps(null, null, "Hacienda Forest · Llanogrande")).toContain("Hacienda%20Forest");
    expect(enlaceWaze(6.17, -75.58, "Forest")).toBe("https://waze.com/ul?ll=6.17,-75.58&navigate=yes");
    expect(enlaceWaze(null, null, "Forest")).toContain("q=Forest");
  });

  it("teléfono limpio para llamar; vacío o muy corto no da enlace", () => {
    expect(enlaceTelefono("+57 300 123 4567")).toBe("tel:+573001234567");
    expect(enlaceTelefono("123")).toBeNull();
    expect(enlaceTelefono(null)).toBeNull();
  });

  it("suma la carga por tipo de embalaje; si algún ítem no tiene embalaje, el total queda sin número", () => {
    const t = totalesPorEmbalaje([
      { nombre: "Plato", cantidad: 130, embalaje: "caja", embalajes: 7 },
      { nombre: "Cuchillo", cantidad: 130, embalaje: "caja", embalajes: 3 },
      { nombre: "Copa", cantidad: 130, embalaje: "canasta", embalajes: 6 },
      { nombre: "Mantel", cantidad: 20, embalaje: "Suelto", embalajes: null },
    ]);
    expect(t).toEqual([
      { embalaje: "caja", embalajes: 10, unidades: 260 },
      { embalaje: "canasta", embalajes: 6, unidades: 130 },
      { embalaje: "Suelto", embalajes: null, unidades: 20 },
    ]);
  });

  it("retraso en minutos y día de jornada (la madrugada cuenta como la noche anterior)", () => {
    expect(minutosDeRetraso("2026-12-19T14:00:00Z", "2026-12-19T14:25:00Z")).toBe(25);
    expect(minutosDeRetraso(null, "2026-12-19T14:25:00Z")).toBeNull();
    // 2 a. m. del 20 en Colombia = 07:00 UTC → jornada del 19
    expect(hoyJornada(new Date("2026-12-20T07:00:00Z"))).toBe("2026-12-19");
    // 10 a. m. del 20 en Colombia = 15:00 UTC → jornada del 20
    expect(hoyJornada(new Date("2026-12-20T15:00:00Z"))).toBe("2026-12-20");
  });
});

describe("plural de embalajes", () => {
  it("dice 7 cajas, 1 caja, 2 bolsones y 3 cruces", async () => {
    const { cantidadEmbalaje } = await import("./hojaRuta");
    expect(cantidadEmbalaje(7, "caja")).toBe("7 cajas");
    expect(cantidadEmbalaje(1, "Caja")).toBe("1 caja");
    expect(cantidadEmbalaje(2, "bolsón")).toBe("2 bolsones");
    expect(cantidadEmbalaje(3, "cruz")).toBe("3 cruces");
  });
});

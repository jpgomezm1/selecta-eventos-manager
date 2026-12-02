import { describe, expect, it } from "vitest";
import { esPlantilla, normalizarTipoEvento, plantillaPorTipoEvento, resolverPlantilla } from "./propuestaPlantillas";
import { fuentesImagen, IMAGENES_PROPUESTA, rutaImagenPropuesta } from "./propuestaImagenes";

describe("plantilla por tipo de evento", () => {
  it("cada tipo del cotizador tiene su plantilla", () => {
    expect(plantillaPorTipoEvento("boda")).toBe("boda");
    expect(plantillaPorTipoEvento("corporativo")).toBe("corporativo");
    expect(plantillaPorTipoEvento("social")).toBe("social");
    expect(plantillaPorTipoEvento("coctel")).toBe("coctel");
  });
  it("con tilde y mayúsculas también", () => {
    expect(normalizarTipoEvento(" Cóctel ")).toBe("coctel");
    expect(plantillaPorTipoEvento("Cóctel")).toBe("coctel");
    expect(plantillaPorTipoEvento("CORPORATIVO")).toBe("corporativo");
  });
  it("otro, vacío o desconocido → boda", () => {
    expect(plantillaPorTipoEvento("otro")).toBe("boda");
    expect(plantillaPorTipoEvento(null)).toBe("boda");
    expect(plantillaPorTipoEvento(undefined)).toBe("boda");
    expect(plantillaPorTipoEvento("Eventos Grandes")).toBe("boda");
  });
});

describe("plantilla elegida a mano", () => {
  it("la elegida manda sobre el tipo de evento", () => {
    expect(resolverPlantilla("coctel", "boda")).toBe("coctel");
    expect(resolverPlantilla("corporativo", "social")).toBe("corporativo");
  });
  it("sin elegir (o con un valor inválido) sale del tipo", () => {
    expect(resolverPlantilla(null, "social")).toBe("social");
    expect(resolverPlantilla("revista", "corporativo")).toBe("corporativo");
    expect(esPlantilla("revista")).toBe(false);
    expect(esPlantilla("boda")).toBe(true);
  });
});

describe("registro de imágenes", () => {
  it("rutas en public/propuestas/<plantilla>/", () => {
    expect(rutaImagenPropuesta("social", "portada")).toBe("/propuestas/social/portada.jpg");
    expect(IMAGENES_PROPUESTA.coctel.seccion.src).toBe("/propuestas/coctel/seccion.jpg");
  });
  it("primero la propia y luego el respaldo", () => {
    const f = fuentesImagen("boda", "portada");
    expect(f[0]).toBe("/propuestas/boda/portada.jpg");
    expect(f[1]).toMatch(/^https:\/\//);
  });
});

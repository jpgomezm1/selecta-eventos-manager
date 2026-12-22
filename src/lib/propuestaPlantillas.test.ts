import { describe, expect, it } from "vitest";
import { esPlantilla, normalizarTipoEvento, plantillaPorTipoEvento, resolverPlantilla } from "./propuestaPlantillas";
import { bancoDeFotos, esFotoDelBanco, fuentesImagen, IMAGENES_PROPUESTA, rutaImagenPropuesta } from "./propuestaImagenes";

describe("plantilla por tipo de evento", () => {
  it("cada tipo del cotizador tiene su plantilla", () => {
    expect(plantillaPorTipoEvento("boda")).toBe("boda");
    expect(plantillaPorTipoEvento("corporativo")).toBe("corporativo");
    expect(plantillaPorTipoEvento("social")).toBe("social");
    expect(plantillaPorTipoEvento("coctel")).toBe("coctel");
    expect(plantillaPorTipoEvento("togo")).toBe("togo");
  });
  it("To Go se reconoce escrito de varias formas", () => {
    expect(plantillaPorTipoEvento("Selecta To Go")).toBe("togo");
    expect(plantillaPorTipoEvento("to-go")).toBe("togo");
    expect(plantillaPorTipoEvento("Pedido para llevar")).toBe("togo");
  });
  it("con tilde y mayúsculas también", () => {
    expect(normalizarTipoEvento(" Cóctel ")).toBe("coctel");
    expect(plantillaPorTipoEvento("Cóctel")).toBe("coctel");
    expect(plantillaPorTipoEvento("CORPORATIVO")).toBe("corporativo");
  });
  it("otro o desconocido → boda; vacío → social (QA 21-dic)", () => {
    expect(plantillaPorTipoEvento("otro")).toBe("boda");
    expect(plantillaPorTipoEvento(null)).toBe("social");
    expect(plantillaPorTipoEvento(undefined)).toBe("social");
    expect(plantillaPorTipoEvento("")).toBe("social");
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

describe("banco de fotos", () => {
  it("la foto elegida va primero y luego las de la plantilla", () => {
    const f = fuentesImagen("boda", "portada", "/propuestas/boda/opciones/7.jpg");
    expect(f[0]).toBe("/propuestas/boda/opciones/7.jpg");
    expect(f[1]).toBe("/propuestas/boda/portada.jpg");
  });
  it("una foto externa o inventada no se usa", () => {
    expect(esFotoDelBanco("https://malo.com/x.jpg")).toBe(false);
    expect(esFotoDelBanco("/propuestas/boda/../../x.jpg")).toBe(false);
    expect(fuentesImagen("social", "seccion", "https://malo.com/x.jpg")[0]).toBe("/propuestas/social/seccion.jpg");
  });
  it("50 fotos nuevas más las 20 de antes: 70 en el banco", () => {
    const banco = bancoDeFotos();
    const total = Object.values(banco).reduce((a, l) => a + l.length, 0);
    expect(total).toBe(70);
    expect(banco.togo[0].src).toBe("/propuestas/togo/opciones/1.jpg");
    expect(Object.values(banco).flat().every((f) => esFotoDelBanco(f.src))).toBe(true);
  });
});

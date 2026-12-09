import { describe, expect, it } from "vitest";
import { calidadSegunPeso, dimensionesObjetivo } from "./fotoMovil";
import { faltaParaCerrar } from "./borradorMovil";

describe("fotos y borradores del celular (móvil fase 2)", () => {
  it("achica el lado mayor a 1600 sin deformar y no agranda fotos pequeñas", () => {
    expect(dimensionesObjetivo(4032, 3024)).toEqual({ ancho: 1600, alto: 1200 });
    expect(dimensionesObjetivo(3024, 4032)).toEqual({ ancho: 1200, alto: 1600 });
    expect(dimensionesObjetivo(800, 600)).toEqual({ ancho: 800, alto: 600 });
  });

  it("si la foto queda pesada, baja la calidad", () => {
    expect(calidadSegunPeso(1_000_000)).toBe(0.8);
    expect(calidadSegunPeso(4_000_000)).toBe(0.6);
  });

  it("para cerrar una entrega hace falta foto o firma (quién recibe es opcional)", () => {
    expect(faltaParaCerrar({})).toEqual(["foto o firma"]);
    expect(faltaParaCerrar({ firma: "data:image/png;base64,x" })).toEqual([]);
    expect(faltaParaCerrar({ foto: new Blob(["x"]) })).toEqual([]);
    // recorrido #82: la lista se revisa toda o se escribe la novedad
    expect(faltaParaCerrar({ foto: new Blob(["x"]), revisados: ["a"] }, 2)).toEqual(["revisar lo que llevas (1 de 2) o escribir qué faltó"]);
    expect(faltaParaCerrar({ foto: new Blob(["x"]), revisados: ["a"], nota: "faltaron 9 flautas" }, 2)).toEqual([]);
    expect(faltaParaCerrar({ foto: new Blob(["x"]), revisados: ["a", "b"] }, 2)).toEqual([]);
  });
});

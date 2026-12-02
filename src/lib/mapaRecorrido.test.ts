import { describe, expect, it } from "vitest";
import { codificarPolilinea } from "./peajes";
import {
  armarLineas,
  asignarPolilineas,
  claveTrayecto,
  decodificarSeguro,
  escaparHtml,
  limites,
  marcadoresDeParadas,
  polilineaCubre,
  puntoValido,
  trayectosDeParadas,
  trayectosDeTramos,
  trayectosSinTrazado,
} from "./mapaRecorrido";

const BODEGA = { lat: 6.2, lng: -75.57 };
const LUGAR = { lat: 6.155, lng: -75.374 };
const COCINA = { lat: 6.25, lng: -75.6 };
// Trazado "por calles" de bodega al lugar (con un punto intermedio).
const TRAZO = codificarPolilinea([BODEGA, { lat: 6.18, lng: -75.45 }, LUGAR]);

describe("trayectosDeParadas", () => {
  it("une paradas consecutivas y omite las que no tienen ubicación o son el mismo lugar", () => {
    const t = trayectosDeParadas(
      [
        { ...BODEGA },
        { lat: BODEGA.lat + 0.0001, lng: BODEGA.lng }, // ~11 m: mismo lugar
        { lat: null, lng: null },
        { ...LUGAR },
        { ...BODEGA },
      ],
      "red"
    );
    expect(t).toHaveLength(2);
    // Sale de la última parada del mismo sitio (la segunda), no se dibuja el salto de 11 m.
    expect(t[0].desde).toEqual({ lat: BODEGA.lat + 0.0001, lng: BODEGA.lng });
    expect(t[0].hasta).toEqual(LUGAR);
    expect(t[1].hasta).toEqual(BODEGA);
    expect(t.every((x) => x.color === "red")).toBe(true);
  });

  it("sin paradas válidas no hay trayectos", () => {
    expect(trayectosDeParadas([{ lat: 0, lng: 0 }, { lat: null, lng: 5 }], "red")).toEqual([]);
  });
});

describe("armarLineas", () => {
  it("usa la polilínea propia, luego la caché y si no, línea recta", () => {
    const cache = new Map<string, string | null>([[claveTrayecto(LUGAR, COCINA), codificarPolilinea([LUGAR, COCINA])]]);
    const lineas = armarLineas(
      [
        { desde: BODEGA, hasta: LUGAR, color: "a", polilinea: TRAZO },
        { desde: LUGAR, hasta: COCINA, color: "b" },
        { desde: COCINA, hasta: BODEGA, color: "c" },
      ],
      cache
    );
    expect(lineas.map((l) => l.tipo)).toEqual(["calle", "calle", "recta"]);
    expect(lineas[0].puntos).toHaveLength(3);
    expect(lineas[2].puntos).toEqual([COCINA, BODEGA]);
    expect(lineas[2].color).toBe("c");
  });

  it("una polilínea dañada o un null en la caché caen a la línea recta", () => {
    const cache = new Map<string, string | null>([[claveTrayecto(BODEGA, LUGAR), null]]);
    const [l] = armarLineas([{ desde: BODEGA, hasta: LUGAR, color: "a", polilinea: "@" }], cache);
    expect(l.tipo).toBe("recta");
  });
});

describe("trayectosSinTrazado", () => {
  it("pide solo lo que no tiene trazado ni está en la caché, sin repetir", () => {
    const cache = new Map<string, string | null>([[claveTrayecto(LUGAR, COCINA), null]]);
    const faltan = trayectosSinTrazado(
      [
        { desde: BODEGA, hasta: LUGAR, color: "a", polilinea: TRAZO },
        { desde: LUGAR, hasta: COCINA, color: "a" },
        { desde: COCINA, hasta: BODEGA, color: "a" },
        { desde: COCINA, hasta: BODEGA, color: "b" },
      ],
      cache
    );
    expect(faltan).toEqual([{ desde: COCINA, hasta: BODEGA }]);
  });
});

describe("polilíneas guardadas", () => {
  it("una polilínea cubre el trayecto si sus extremos caen cerca de las dos paradas, en ese sentido", () => {
    const puntos = decodificarSeguro(TRAZO)!;
    expect(polilineaCubre(puntos, BODEGA, LUGAR)).toBe(true);
    expect(polilineaCubre(puntos, LUGAR, BODEGA)).toBe(false);
  });

  it("asigna a cada trayecto la polilínea que lo cubre", () => {
    const [ida, vuelta] = asignarPolilineas(
      [
        { desde: BODEGA, hasta: LUGAR, color: "a" },
        { desde: LUGAR, hasta: BODEGA, color: "a" },
      ],
      [null, TRAZO]
    );
    expect(ida.polilinea).toBe(TRAZO);
    expect(vuelta.polilinea).toBeUndefined();
  });
});

describe("trayectosDeTramos", () => {
  const tramo = (p: Partial<Parameters<typeof trayectosDeTramos>[0][number]>) => ({
    id: "t1", tipo: "entrega_bodega", estado: "pendiente", origen: "Bodega", destino: "Finca",
    destino_lat: LUGAR.lat, destino_lng: LUGAR.lng, polilineas: null, ...p,
  });

  it("entrega va de la bodega al lugar y la recogida al revés; montaje y cancelados no se dibujan", () => {
    const puntos = new Map([
      ["t1", { deposito: BODEGA, lugar: LUGAR }],
      ["t2", { deposito: BODEGA, lugar: LUGAR }],
    ]);
    const r = trayectosDeTramos(
      [
        tramo({ id: "t1", polilineas: [TRAZO] }),
        tramo({ id: "t2", tipo: "recogida", origen: "Finca", destino: "Bodega" }),
        tramo({ id: "t3", tipo: "montaje" }),
        tramo({ id: "t4", estado: "cancelado" }),
      ],
      puntos,
      (i) => `c${i}`
    );
    expect(r.lugar).toEqual(LUGAR);
    expect(r.trayectos).toHaveLength(2);
    expect(r.trayectos[0]).toMatchObject({ desde: BODEGA, hasta: LUGAR, color: "c0", polilinea: TRAZO });
    expect(r.trayectos[1]).toMatchObject({ desde: LUGAR, hasta: BODEGA, color: "c1" });
    expect(r.depositos).toEqual([{ punto: BODEGA, nombre: "Bodega", color: "c0" }]);
  });

  it("sin datos del depósito (rol sin acceso al ruteo) usa el extremo de la polilínea guardada", () => {
    const r = trayectosDeTramos([tramo({ polilineas: [TRAZO] })], new Map(), () => "x");
    expect(r.trayectos).toHaveLength(1);
    expect(r.depositos[0].punto).toEqual(BODEGA);
  });

  it("sin ubicación del lugar no hay recorrido", () => {
    const r = trayectosDeTramos([tramo({ destino_lat: null, destino_lng: null })], new Map(), () => "x");
    expect(r).toEqual({ trayectos: [], lugar: null, depositos: [] });
  });
});

describe("marcadoresDeParadas", () => {
  it("numera y junta las paradas en el mismo lugar", () => {
    const m = marcadoresDeParadas(
      [
        { ...BODEGA, numero: 1, titulo: "Carga" },
        { ...LUGAR, numero: 2, titulo: "Entrega" },
        { lat: BODEGA.lat, lng: BODEGA.lng + 0.0002, numero: 3, titulo: "Regreso" },
        { lat: null, lng: null, numero: 4, titulo: "Sin ubicación" },
      ],
      "verde"
    );
    expect(m.map((x) => x.etiqueta)).toEqual(["1 · 3", "2"]);
    expect(m[0].titulo).toBe("1. Carga\n3. Regreso");
    expect(m[0].color).toBe("verde");
  });

  it("más de dos paradas en el mismo sitio se abrevian", () => {
    const m = marcadoresDeParadas([1, 2, 3].map((n) => ({ ...BODEGA, numero: n, titulo: "x" })), "v");
    expect(m[0].etiqueta).toBe("1+");
  });
});

describe("utilidades", () => {
  it("límites de los puntos válidos", () => {
    expect(limites([BODEGA, LUGAR, { lat: Number.NaN, lng: 1 }])).toEqual([[6.155, -75.57], [6.2, -75.374]]);
    expect(limites([])).toBeNull();
  });

  it("puntoValido descarta nulos, NaN y el (0,0)", () => {
    expect(puntoValido(BODEGA)).toBe(true);
    expect(puntoValido({ lat: 0, lng: 0 })).toBe(false);
    expect(puntoValido({ lat: null, lng: 1 })).toBe(false);
    expect(puntoValido(null)).toBe(false);
  });

  it("escapa el HTML de los marcadores", () => {
    expect(escaparHtml(`<b>"Finca" & 'Co'</b>`)).toBe("&lt;b&gt;&quot;Finca&quot; &amp; &#39;Co&#39;&lt;/b&gt;");
  });
});

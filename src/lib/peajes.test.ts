import { describe, expect, it } from "vitest";
import { codificarPolilinea, decodificarPolilinea, detectarPeajes, type Peaje } from "./peajes";

const peaje = (p: Partial<Peaje> & { nombre: string; lat: number; lng: number }): Peaje => ({
  id: p.nombre,
  grupo: null,
  tarifas: {},
  restringe_carga_desde: null,
  activo: true,
  ...p,
});

const PEAJES: Peaje[] = [
  peaje({ nombre: "Variante Las Palmas", lat: 6.17063, lng: -75.47879, tarifas: { "1": 20200, "3": 40200 } }),
  peaje({ nombre: "Túnel – Seminario", grupo: "tunel_oriente", lat: 6.22308, lng: -75.53386, tarifas: { "3": 58600 }, restringe_carga_desde: 3 }),
  peaje({ nombre: "Túnel – Sajonia", grupo: "tunel_oriente", lat: 6.17922, lng: -75.45281, tarifas: { "3": 58600 }, restringe_carga_desde: 3 }),
  peaje({ nombre: "Cabildo", lat: 6.3958, lng: -75.42367 }),
];

describe("peajes sobre la ruta (F2.4.5)", () => {
  it("decodifica el ejemplo oficial de polilínea de Google", () => {
    expect(decodificarPolilinea("_p~iF~ps|U_ulLnnqC_mqNvxq`@")).toEqual([
      { lat: 38.5, lng: -120.2 },
      { lat: 40.7, lng: -120.95 },
      { lat: 43.252, lng: -126.453 },
    ]);
  });

  it("detecta el peaje que queda sobre el trazado y cobra la categoría del vehículo", () => {
    // Trazado que pasa justo por la Variante Las Palmas.
    const t = decodificarPolilinea(codificarPolilinea([{ lat: 6.165, lng: -75.49 }, { lat: 6.1706, lng: -75.4788 }, { lat: 6.176, lng: -75.468 }]));
    expect(detectarPeajes(t, PEAJES, 3)).toEqual([{ id: "Variante Las Palmas", nombre: "Variante Las Palmas", valor: 40200, restringido: false }]);
  });

  it("las dos casetas del Túnel de Oriente cobran un solo paso y avisan la restricción para carga", () => {
    const t = [{ lat: 6.2231, lng: -75.5339 }, { lat: 6.2, lng: -75.49 }, { lat: 6.1792, lng: -75.4528 }];
    const d = detectarPeajes(t, PEAJES, 3);
    expect(d).toHaveLength(1);
    expect(d[0]).toMatchObject({ nombre: "Túnel de Oriente", valor: 58600, restringido: true });
    expect(detectarPeajes(t, PEAJES, 1)[0].restringido).toBe(false);
  });

  it("un peaje sin tarifa para la categoría queda como precio por confirmar", () => {
    const t = [{ lat: 6.39, lng: -75.43 }, { lat: 6.3958, lng: -75.4237 }, { lat: 6.4, lng: -75.42 }];
    expect(detectarPeajes(t, PEAJES, 3)).toEqual([{ id: "Cabildo", nombre: "Cabildo", valor: null, restringido: false }]);
  });

  it("una ruta que pasa a 1 km del peaje no lo cobra", () => {
    const t = [{ lat: 6.18, lng: -75.49 }, { lat: 6.18, lng: -75.47 }];
    expect(detectarPeajes(t, PEAJES, 3)).toEqual([]);
  });
});

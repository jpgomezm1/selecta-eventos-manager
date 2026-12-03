import { describe, expect, it } from "vitest";
import { sugerirPersonal } from "./sugerenciaPersonal";

const CATALOGO = [
  { id: "bar", rol: "BARMAN PARA SERVICIO DE BEBIDAS POR HORA" },
  { id: "cap", rol: "COORDINADOR A&B CAPITAN SERVICIO" },
  { id: "mes", rol: "PERSONAL DE SERVICIO MESERO POR HORA" },
  { id: "par", rol: "PERSONAL PARRILLERO POR HORA" },
  { id: "ali", rol: "PERSONAL SERVICIO DE ALIMENTOS POR HORA" },
  { id: "des", rol: "SERVICIO DE DESMONTAJE MOBILIARIO Y DECORACIÓN" },
  { id: "mon", rol: "SERVICIO DE MONTAJE MOBILIARIO Y DECORACIÓN" },
  { id: "ste", rol: "SERVICIO DE STEWARD PARA LAVADO DE MENAJE" },
  { id: "wed", rol: "WEDDING DAY" },
];
const cant = (s: ReturnType<typeof sugerirPersonal>) => Object.fromEntries(s.map((x) => [x.costoId, x.cantidad]));

describe("personal sugerido", () => {
  it("la boda de la demo: 100 invitados, salmón, postre y platos de vajilla", () => {
    const s = sugerirPersonal(CATALOGO, {
      invitados: 100,
      platos: [
        { nombre: "Papas criollas", categoria: "Acompañamientos" },
        { nombre: "Salmón al Grill", categoria: "Fuerte" },
        { nombre: "Crumble de frutos rojos", categoria: "Postres" },
      ],
      menaje: [{ categoria: "Vajilla" }],
    });
    expect(cant(s)).toEqual({ cap: 1, mes: 10, ali: 2, ste: 2 });
  });

  it("redondea hacia arriba: 101 invitados son 11 meseros", () => {
    expect(cant(sugerirPersonal(CATALOGO, { invitados: 101, platos: [], menaje: [] }))).toEqual({ cap: 1, mes: 11 });
  });

  it("bar, parrilla y mobiliario agregan sus perfiles", () => {
    const s = sugerirPersonal(CATALOGO, {
      invitados: 160,
      platos: [
        { nombre: "Picaña", categoria: "Parrilladas" },
        { nombre: "Vino tinto", categoria: "Vinos y Cervezas" },
      ],
      menaje: [{ categoria: "Sillas" }],
    });
    expect(cant(s)).toEqual({ cap: 1, mes: 16, bar: 4, par: 2, mon: 1, des: 1 });
  });

  it("parrilla más un plato caliente de cocina pide los dos perfiles", () => {
    const s = sugerirPersonal(CATALOGO, {
      invitados: 80,
      platos: [{ nombre: "Picaña", categoria: "Parrilladas" }, { nombre: "Arroz con coco", categoria: "Acompañamientos" }],
      menaje: [],
    });
    expect(cant(s)).toEqual({ cap: 1, mes: 8, par: 1, ali: 2 });
  });

  it("un refrigerio frío no pide cocina en el sitio", () => {
    const s = sugerirPersonal(CATALOGO, { invitados: 30, platos: [{ nombre: "Sándwich", categoria: "Refrigerios" }], menaje: [] });
    expect(cant(s)).toEqual({ cap: 1, mes: 3 });
  });

  it("usa las proporciones de Parámetros", () => {
    const s = sugerirPersonal(CATALOGO, { invitados: 100, platos: [], menaje: [] }, {
      mesero: 20, barman: 50, parrillero: 80, servicio_alimentos: 50, steward: 50,
    });
    expect(s.find((x) => x.costoId === "mes")).toMatchObject({ cantidad: 5, motivo: "1 por cada 20 invitados" });
  });

  it("sin invitados no sugiere nada y un perfil que no está en el catálogo se omite", () => {
    expect(sugerirPersonal(CATALOGO, { invitados: 0, platos: [], menaje: [] })).toEqual([]);
    expect(cant(sugerirPersonal([{ id: "mes", rol: "MESERO" }], { invitados: 25, platos: [], menaje: [] }))).toEqual({ mes: 3 });
  });
});

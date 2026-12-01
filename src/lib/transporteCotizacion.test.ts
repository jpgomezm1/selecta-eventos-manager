import { describe, expect, it } from "vitest";
import { firmaGuardada, firmaTransporte, transporteDesdeFila, transporteParaGuardar, type EntradasTransporte } from "./transporteCotizacion";

const base: EntradasTransporte = {
  menaje: [{ menaje_id: "b", cantidad: 10 }, { menaje_id: "a", cantidad: 300 }],
  porciones: 400,
  fecha: "2026-12-19",
  horaInicio: "19:00",
  horaFin: "01:00",
  horaMontaje: "15:00",
  lugar: { nombre: "Forest", lat: 6.1412, lng: -75.4251 },
};

describe("transporte calculado en el cotizador (F2.4.7)", () => {
  it("la firma no depende del orden del menaje y cambia si cambia algo que mueve el transporte", () => {
    const otra = { ...base, menaje: [...base.menaje].reverse() };
    expect(firmaTransporte(otra)).toBe(firmaTransporte(base));
    expect(firmaTransporte({ ...base, porciones: 500 })).not.toBe(firmaTransporte(base));
    expect(firmaTransporte({ ...base, horaFin: "02:00" })).not.toBe(firmaTransporte(base));
    expect(firmaTransporte({ ...base, lugar: { nombre: "Palau", lat: 6.13, lng: -75.42 } })).not.toBe(firmaTransporte(base));
  });

  it("un tramo calculado se guarda sin id de tabla, con su cálculo y el motivo solo si se cambió la tarifa", () => {
    const item = {
      transporte_id: "calc:entrega_bodega",
      lugar: "Entrega de bodega · Bodega → Forest",
      tarifa_unitaria: 180000,
      cantidad: 1,
      calculo: { firma: "x" },
      tarifa_calculada: 170000,
      motivo_ajuste: "Cliente de la casa",
    };
    expect(transporteParaGuardar(item)).toEqual({
      transporte_id: null,
      cantidad: 1,
      tarifa_unitaria: 180000,
      descripcion: "Entrega de bodega · Bodega → Forest",
      tipo_tramo: "entrega_bodega",
      calculo: { firma: "x" },
      tarifa_calculada: 170000,
      motivo_ajuste: "Cliente de la casa",
    });
    expect(transporteParaGuardar({ ...item, tarifa_unitaria: 170000 }).motivo_ajuste).toBeNull();
  });

  it("la tabla plana se guarda como siempre", () => {
    expect(transporteParaGuardar({ transporte_id: "uuid-1", lugar: "COPACABANA", tarifa_unitaria: 200000, cantidad: 2 })).toMatchObject({
      transporte_id: "uuid-1",
      descripcion: null,
      calculo: null,
    });
  });

  it("al cargar, una fila sin id de tabla vuelve a ser un tramo calculado", () => {
    const t = transporteDesdeFila({ transporte_id: null, tarifa_unitaria: 170000, cantidad: 1, descripcion: "Recogida", tipo_tramo: "recogida", calculo: { firma: "f" }, tarifa_calculada: 170000 });
    expect(t).toMatchObject({ transporte_id: "calc:recogida", lugar: "Recogida", tarifa_calculada: 170000 });
    expect(firmaGuardada([t])).toBe("f");
    expect(firmaGuardada([])).toBeNull();
  });
});

import { describe, expect, it } from "vitest";
import { leerFilasInventario, numero } from "./importarInventario";

describe("importador del inventario de bodega (F1.3.2)", () => {
  it("lee números con formato colombiano", () => {
    expect(numero("1.800")).toBe(1800);
    expect(numero("0,06")).toBe(0.06);
    expect(numero("$ 9.500")).toBe(9500);
    expect(numero("")).toBeNull();
    expect(Number.isNaN(numero("abc"))).toBe(true);
  });

  it("acepta encabezados con o sin tildes y tipos por nombre", () => {
    const { validas, errores } = leerFilasInventario([
      { NOMBRE: "Copa vino", Tipo: "Menaje", "Subcategoria": "Cristalería", "Cantidad total": 480, "Volumen embalaje m3": "0,06", "Unidades por embalaje": 25 },
      { Nombre: "Silla Tiffany", Tipo: "mobiliario", "Cantidad total": "120" },
      { Nombre: "Nevera", Tipo: "Equipo eléctrico", Cantidad: 2 },
    ]);
    expect(errores).toEqual([]);
    expect(validas.map((v) => v.tipo_bodega)).toEqual(["menaje", "mobiliario", "equipo_electrico"]);
    expect(validas[0].volumen_embalaje_m3).toBe(0.06);
    expect(validas[1].categoria).toBe("Mobiliario");
  });

  it("reporta errores por fila sin frenar las demás", () => {
    const { validas, errores } = leerFilasInventario([
      { Nombre: "Plato", "Cantidad total": 10.5 },
      { Nombre: "Mantel", Tipo: "Textil", "Cantidad total": 5 },
      { Nombre: "", "Cantidad total": 3 },
      { Nombre: "Vaso", "Cantidad total": 300 },
      { Nombre: "vaso", "Cantidad total": 10 },
      {},
    ]);
    expect(validas.map((v) => v.nombre)).toEqual(["Vaso"]);
    expect(errores.map((e) => e.fila)).toEqual([2, 3, 4, 6]);
  });
});

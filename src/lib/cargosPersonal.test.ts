import { describe, expect, it } from "vitest";
import { faltantesPorRol, rolEmpleadoDeCargo } from "./cargosPersonal";

describe("cargos de personal (F0.2.19)", () => {
  it("mapea los cargos del catálogo a roles de empleado", () => {
    expect(rolEmpleadoDeCargo("PERSONAL DE SERVICIO MESERO POR HORA")).toBe("Mesero");
    expect(rolEmpleadoDeCargo("COORDINADOR A&B CAPITAN SERVICIO")).toBe("Coordinador");
    expect(rolEmpleadoDeCargo("PERSONAL PARRILLERO POR HORA")).toBe("Chef");
    expect(rolEmpleadoDeCargo("SERVICIO DE MONTAJE MOBILIARIO Y DECORACIÓN")).toBe("Decorador");
    expect(rolEmpleadoDeCargo("BARMAN PARA SERVICIO DE BEBIDAS POR HORA")).toBe("Otro");
  });

  it("8 meseros + 1 coordinador cotizados, 9 meseros asignados: falta el coordinador", () => {
    const f = faltantesPorRol(
      [
        { rol: "PERSONAL DE SERVICIO MESERO POR HORA", cantidad: 8 },
        { rol: "COORDINADOR A&B CAPITAN SERVICIO", cantidad: 1 },
      ],
      Array.from({ length: 9 }, () => ({ rol: "Mesero" }))
    );
    expect(f).toEqual([{ rol: "Coordinador", requerido: 1, asignado: 0 }]);
  });

  it("completo por cargo no tiene faltantes", () => {
    expect(
      faltantesPorRol([{ rol: "BARMAN PARA SERVICIO DE BEBIDAS POR HORA", cantidad: 1 }], [{ rol: "Otro" }])
    ).toEqual([]);
  });
});

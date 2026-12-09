import { describe, expect, it } from "vitest";
import { faltaPorHacer, lineasAtrasadas } from "./produccionTanda";

describe("faltaPorHacer (recorrido #48)", () => {
  it("una preparación producida y guardada en nevera no se cuenta dos veces", () => {
    expect(faltaPorHacer({ cantidad: 12000, producido: 11500, en_curso: 0, en_nevera: 11500 })).toBe(500);
  });
  it("lo que había en nevera de antes cubre", () => {
    expect(faltaPorHacer({ cantidad: 1000, producido: 0, en_curso: 0, en_nevera: 1200 })).toBe(0);
  });
  it("lo que está en una tanda empezada no se vuelve a pedir", () => {
    expect(faltaPorHacer({ cantidad: 100, producido: 20, en_curso: 50, en_nevera: null })).toBe(30);
  });
});

describe("lineasAtrasadas (tour con la simulación)", () => {
  const base = { cantidad: 100, producido: 0, en_curso: 0, en_nevera: null };
  it("lo de ayer sin hacer, para un evento de mañana, está atrasado", () => {
    const l = { ...base, fecha_produccion: "2026-12-08", eventos: [{ fecha: "2026-12-10" }] };
    expect(lineasAtrasadas([l], "2026-12-09")).toHaveLength(1);
  });
  it("lo de ayer ya terminado no", () => {
    const l = { ...base, producido: 100, fecha_produccion: "2026-12-08", eventos: [{ fecha: "2026-12-10" }] };
    expect(lineasAtrasadas([l], "2026-12-09")).toHaveLength(0);
  });
  it("si el evento ya pasó, no", () => {
    const l = { ...base, fecha_produccion: "2026-12-06", eventos: [{ fecha: "2026-12-08" }] };
    expect(lineasAtrasadas([l], "2026-12-09")).toHaveLength(0);
  });
  it("lo de hoy no es atrasado", () => {
    const l = { ...base, fecha_produccion: "2026-12-09", eventos: [{ fecha: "2026-12-11" }] };
    expect(lineasAtrasadas([l], "2026-12-09")).toHaveLength(0);
  });
});

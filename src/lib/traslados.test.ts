import { describe, expect, it } from "vitest";
import { agruparCandidatos } from "./traslados";
import type { CandidatoTraslado } from "@/integrations/supabase/apiTraslados";

const c = (p: Partial<CandidatoTraslado>): CandidatoTraslado => ({
  desde_evento_id: "a",
  desde_evento: "Boda viernes",
  desde_fecha: "2027-03-05",
  desde_lugar: "Rionegro",
  menaje_id: "silla",
  nombre: "Silla Tiffany",
  unidad: "und",
  necesita: 60,
  en_origen: 80,
  ya_viene: 0,
  libre_en_origen: 80,
  ...p,
});

describe("agruparCandidatos", () => {
  it("sugiere lo que falta sin pasar de lo que el origen puede mandar", () => {
    const [g] = agruparCandidatos([c({}), c({ menaje_id: "copa", libre_en_origen: 10 })], { silla: 50, copa: 30 });
    expect(g.piezas.map((p) => [p.menaje_id, p.sugerido, p.maximo])).toEqual([
      ["silla", 50, 60],
      ["copa", 10, 10],
    ]);
  });

  it("respeta lo que ya está registrado", () => {
    const [g] = agruparCandidatos([c({ ya_viene: 20 })], { silla: 50 });
    expect(g.piezas[0].sugerido).toBe(20);
  });

  it("sin faltante no sugiere nada y el máximo nunca es negativo", () => {
    const [g] = agruparCandidatos([c({ libre_en_origen: -5 })]);
    expect(g.piezas[0]).toMatchObject({ sugerido: 0, maximo: 0 });
  });

  it("agrupa por evento y pone primero el más cercano", () => {
    const gs = agruparCandidatos([
      c({ desde_evento_id: "j", desde_evento: "Cóctel jueves", desde_fecha: "2027-03-04" }),
      c({}),
      c({ menaje_id: "copa" }),
    ]);
    expect(gs.map((g) => [g.evento, g.piezas.length])).toEqual([
      ["Boda viernes", 2],
      ["Cóctel jueves", 1],
    ]);
  });
});

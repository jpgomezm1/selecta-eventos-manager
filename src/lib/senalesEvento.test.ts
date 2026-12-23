import { describe, expect, it } from "vitest";
import { conteoSenales, desvioAlimentos, leerSenales, partesCosto, type RentabilidadGerencia, type SenalesEvento } from "./senalesEvento";

const r = (x: Partial<RentabilidadGerencia> = {}): RentabilidadGerencia => ({
  ventas: 10_000_000, costo: 6_000_000, margen: 4_000_000, margen_pct: 40, alimentos_teorico: 3_000_000, ajuste_compras: 0,
  costos_faltantes: 0, cotizado: 10_000_000, no_despachado: 0, consumos: 0, menaje_cobrado: 0, personal: 2_000_000,
  personal_sin_liquidar: 0, transporte: 500_000, manuales: 500_000, imprevisto: 0, imprevisto_pct: 0, ...x,
});
const s = (x: Partial<SenalesEvento> = {}): SenalesEvento => ({
  alimentos_teorico: 3_000_000, alimentos_real: 3_000_000, insumos: 10, insumos_con_compra: 0, urgencias: 0, urgencias_monto: 0,
  envios_urgentes: 0, envios_error_despacho: 0, horas_extra_cobradas: 0, horas_extra_pagadas: 0, ausentes: 0,
  menaje_perdido_valor: 0, menaje_cobrado: 0, cambios_tardios: 0, entregas: 0, entregas_tarde: 0, mermas: 0,
  facturado: 0, cobrado: 0, saldo: 0, por_cobrar: 0, mora_max: 0, ...x,
});
const textos = (l: { tono: string; texto: string }[], tono: string) => l.filter((x) => x.tono === tono).map((x) => x.texto).join(" | ");

describe("leerSenales", () => {
  it("evento limpio y con buen margen: solo cosas buenas", () => {
    const l = leerSenales(r(), s({ entregas: 2, facturado: 100, saldo: 0 }));
    expect(conteoSenales(l)).toEqual({ bien: 3, mal: 0, ojo: 0 });
  });

  it("margen bajo y costos faltantes", () => {
    const l = leerSenales(r({ margen_pct: 12, costos_faltantes: 2 }), s());
    expect(textos(l, "mal")).toContain("12 %");
    expect(textos(l, "bien")).toBe("");
    expect(textos(l, "ojo")).toContain("Faltan 2 costos");
  });

  it("alimentos: solo se juzgan si hubo compras cargadas al evento", () => {
    expect(desvioAlimentos(s({ alimentos_real: 4_000_000 }))).toBeNull();
    const l = leerSenales(r(), s({ alimentos_real: 3_600_000, insumos_con_compra: 4 }));
    expect(textos(l, "mal")).toContain("+20 %");
    expect(textos(leerSenales(r(), s({ alimentos_real: 3_050_000, insumos_con_compra: 4 })), "bien")).toContain("lo que decía la receta");
  });

  it("operación: urgencias, envíos, tarde, ausentes, horas extra sin cobrar, menaje sin recuperar", () => {
    const l = leerSenales(
      r(),
      s({ urgencias: 1, urgencias_monto: 80_000, envios_urgentes: 2, envios_error_despacho: 1, entregas: 3, entregas_tarde: 1, ausentes: 1,
          horas_extra_pagadas: 100_000, horas_extra_cobradas: 40_000, menaje_perdido_valor: 56_000, menaje_cobrado: 0 })
    );
    const mal = textos(l, "mal");
    expect(mal).toContain("1 compra de urgencia");
    expect(mal).toContain("1 envío urgente al evento por error de despacho");
    expect(mal).toContain("1 de 3 entregas");
    expect(mal).toContain("no llegó");
    expect(mal).toContain("horas extra");
    expect(mal).toContain("se recuperaron");
  });

  it("#112 · el envío urgente por el cliente no es 'salió mal'", () => {
    const l = leerSenales(r(), s({ envios_urgentes: 1, envios_error_despacho: 0 }));
    expect(textos(l, "mal")).not.toContain("envío urgente");
    expect(textos(l, "ojo")).toContain("pedido o cambio del cliente");
  });

  it("cobro: pagado, en mora o por vencer", () => {
    expect(textos(leerSenales(r(), s({ facturado: 10, saldo: 0 })), "bien")).toContain("cobrado completo");
    expect(textos(leerSenales(r(), s({ facturado: 10, saldo: 5, mora_max: 12 })), "mal")).toContain("12 días de mora");
    expect(textos(leerSenales(r(), s({ facturado: 10, saldo: 5 })), "ojo")).toContain("aún no vence");
  });
});

it("partesCosto suma lo mismo que el costo de la rentabilidad", () => {
  const x = r({ ajuste_compras: 200_000, imprevisto: 100_000 });
  expect(partesCosto(x).reduce((a, p) => a + p.monto, 0)).toBe(3_000_000 + 200_000 + 2_000_000 + 500_000 + 500_000 + 100_000);
});

it("partesCosto incluye mermas, mano de obra e indirectos de cocina (QA4 #24)", () => {
  const x = r({ mermas: 10_000, mano_obra_cocina: 40_000, cif: 60_778, cif_pct: 5 });
  const p = partesCosto(x);
  expect(p.reduce((a, q) => a + q.monto, 0)).toBe(3_000_000 + 2_000_000 + 500_000 + 500_000 + 10_000 + 40_000 + 60_778);
  expect(p[0].label).toBe("Alimentos y cocina");
  expect(p[0].sub.map((s) => s.label)).toEqual(["Insumos", "Mermas", "Mano de obra de cocina (medida)", "Indirectos de cocina (5 %)"]);
});

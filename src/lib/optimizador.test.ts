import { describe, expect, it } from "vitest";
import { diaJornada, matrizEstimada, planear, type ConfigPlan, type Trabajo, type VehiculoPlan } from "./optimizador";

const cocina = { lat: 6.2108, lng: -75.5687 };
const bodega = { lat: 6.1785, lng: -75.4405 };
const forest = { lat: 6.1265, lng: -75.4175 };
const poblado = { lat: 6.2071, lng: -75.5722 };

const cfg: ConfigPlan = { jornadaInicioHora: 5, jornadaMaxHoras: 12, maxMinAlimentos: 120, factorApoyo: 1.5, esperaMin: 30 };
const camion = (id: string, extra: Partial<VehiculoPlan> = {}): VehiculoPlan => ({
  id, nombre: id, base: cocina, capacidad_m3: 11.9, capacidad_kg: 3000, costo_km: 456, costo_hora: 35174,
  dia_pico_placa: null, apto_alimentos: true, ...extra,
});
// Sábado 19 de diciembre de 2026, hora de Colombia (UTC−5).
const h = (hh: number, dia = 19) => Date.parse(`2026-12-${dia}T${String(hh).padStart(2, "0")}:00:00-05:00`);
const trabajo = (id: string, extra: Partial<Trabajo> = {}): Trabajo => ({
  id, tramoId: id, evento: id, tipo: "entrega_bodega", origen: bodega, destino: forest, origenNombre: "Bodega", destinoNombre: "Forest",
  ventanaIni: h(9), ventanaFin: h(12), m3: 10, kg: 1000, minCargue: 20, minDescargue: 20, comida: false, ...extra,
});

describe("optimizador de rutas (F3.1)", () => {
  it("la madrugada cuenta como la jornada de la noche anterior", () => {
    expect(diaJornada(h(1, 20))).toBe("2026-12-19");
    expect(diaJornada(h(8, 20))).toBe("2026-12-20");
  });

  it("con ventanas de 9 a 12 un solo camión hace las dos entregas seguidas (más barato)", () => {
    const [dia] = planear([trabajo("a"), trabajo("b", { destino: poblado, destinoNombre: "El Poblado" })], [camion("C1"), camion("C2")], matrizEstimada, cfg);
    expect(dia.rutas).toHaveLength(1);
  });

  it("dos entregas grandes a la misma hora (9 a 10) van en camiones distintos", () => {
    const [dia] = planear(
      [trabajo("a", { ventanaFin: h(10) }), trabajo("b", { destino: poblado, destinoNombre: "El Poblado", ventanaFin: h(10) })],
      [camion("C1"), camion("C2")], matrizEstimada, cfg
    );
    expect(dia.sinAsignar).toEqual([]);
    expect(dia.rutas).toHaveLength(2);
    for (const r of dia.rutas) {
      const entrega = r.paradas.find((p) => p.tipo === "entrega_bodega")!;
      expect(entrega.llegada).toBeLessThanOrEqual(h(12));
      expect(entrega.llegada).toBeGreaterThanOrEqual(h(9));
    }
  });

  it("si llega antes de que abra la ventana, sale más tarde en vez de esperar", () => {
    const [dia] = planear([trabajo("a", { ventanaIni: h(14), ventanaFin: h(16) })], [camion("C1")], matrizEstimada, cfg);
    expect(dia.rutas[0].paradas.find((p) => p.tipo === "entrega_bodega")!.llegada).toBe(h(14));
  });

  it("pico y placa: el camión restringido no sale ese día hábil", () => {
    // Martes 15 de diciembre.
    const t = trabajo("a", { ventanaIni: h(9, 15), ventanaFin: h(12, 15) });
    const [dia] = planear([t], [camion("C1", { dia_pico_placa: 2 }), camion("C2")], matrizEstimada, cfg);
    expect(dia.rutas.map((r) => r.vehiculo.id)).toEqual(["C2"]);
  });

  it("la comida solo va en camiones aptos", () => {
    const comida = trabajo("c", { tipo: "entrega_cocina", origen: cocina, origenNombre: "Cocina", comida: true, m3: 1, kg: 100 });
    const [dia] = planear([comida], [camion("C1", { apto_alimentos: false }), camion("C2")], matrizEstimada, cfg);
    expect(dia.rutas[0].vehiculo.id).toBe("C2");
  });

  it("un camión hace dos entregas seguidas si le da el tiempo, y vuelve a la base", () => {
    const [dia] = planear(
      [trabajo("a", { ventanaIni: h(7), ventanaFin: h(10) }), trabajo("b", { ventanaIni: h(14), ventanaFin: h(17), destino: poblado, destinoNombre: "El Poblado" })],
      [camion("C1")], matrizEstimada, cfg
    );
    expect(dia.rutas).toHaveLength(1);
    // Entre las 7:20 y las 14:00 no se queda parado donde el cliente: vuelve a la base (tour 2026-12-09)
    expect(dia.rutas[0].paradas.map((p) => p.tipo)).toEqual(["cargue", "entrega_bodega", "regreso", "cargue", "entrega_bodega", "regreso"]);
    expect(dia.rutas[0].km).toBeGreaterThan(0);
  });

  it("si los dos camiones están ocupados, propone un vehículo de apoyo", () => {
    const t = (id: string) => trabajo(id, { ventanaFin: h(10) });
    const [dia] = planear([t("a"), t("b"), t("c")], [camion("C1"), camion("C2")], matrizEstimada, cfg);
    expect(dia.sinAsignar).toEqual([]);
    expect(dia.rutas.filter((r) => r.vehiculo.apoyo)).toHaveLength(1);
    expect(dia.rutas.find((r) => r.vehiculo.apoyo)!.avisos).toContain("Requiere contratar un vehículo de apoyo");
  });

  it("lo imposible queda sin asignar con el motivo: comida a más de 2 horas de camino", () => {
    const monteria = { lat: 8.75, lng: -75.88 };
    const lejos = trabajo("x", { tipo: "entrega_cocina", origen: cocina, destino: monteria, comida: true, m3: 1, kg: 100 });
    const [dia] = planear([lejos], [camion("C1")], matrizEstimada, cfg);
    expect(dia.sinAsignar[0].motivo).toBe("La comida estaría más de 120 min en el camión");
  });
});

describe("ajustes de logística (F3.1.4)", () => {
  it("un trabajo forzado a un camión va en ese camión aunque haya otro más barato", () => {
    const lejos = { ...cocina, lat: 6.3 };
    const [libre] = planear([trabajo("a")], [camion("C1"), camion("C2", { base: lejos })], matrizEstimada, cfg);
    expect(libre.rutas[0].vehiculo.id).toBe("C1");
    const [forzado] = planear([trabajo("a")], [camion("C1"), camion("C2", { base: lejos })], matrizEstimada, cfg, { a: "C2" });
    expect(forzado.rutas.map((r) => r.vehiculo.id)).toEqual(["C2"]);
  });

  it("si al camión elegido no le cabe, queda sin asignar con el motivo (no busca otro)", () => {
    const [dia] = planear([trabajo("a", { m3: 20 })], [camion("C1"), camion("C2", { capacidad_m3: 25 })], matrizEstimada, cfg, { a: "C1" });
    expect(dia.sinAsignar[0].motivo).toBe("C1: No cabe en el camión (volumen o peso)");
  });

  it("forzar un camión con pico y placa ese día lo explica", () => {
    const t = trabajo("a", { ventanaIni: h(9, 15), ventanaFin: h(12, 15) });
    const [dia] = planear([t], [camion("C1", { dia_pico_placa: 2 }), camion("C2")], matrizEstimada, cfg, { a: "C1" });
    expect(dia.sinAsignar[0].motivo).toBe("C1 no sale ese día (pico y placa)");
  });

  it("recorrido #73: la recogida llega al evento dentro de su ventana, no antes", () => {
    const rec = trabajo("rec", { tipo: "recogida", origen: forest, destino: bodega, origenNombre: "Forest", destinoNombre: "Bodega", ventanaIni: h(23), ventanaFin: h(2, 20) });
    const [d] = planear([rec], [camion("c1")], matrizEstimada, cfg);
    const cargue = d.rutas[0].paradas.find((p) => p.tipo === "cargue")!;
    expect(cargue.llegada).toBeGreaterThanOrEqual(h(23));
    expect(cargue.llegada).toBeLessThanOrEqual(h(2, 20));
  });

  it("recorrido #74: si un camión pasaría de la jornada máxima, la recogida va en el otro", () => {
    const ent = trabajo("ent", { ventanaIni: h(12), ventanaFin: h(15) });
    const rec = trabajo("rec", { tipo: "recogida", origen: forest, destino: bodega, origenNombre: "Forest", destinoNombre: "Bodega", ventanaIni: h(23), ventanaFin: h(2, 20) });
    const [d] = planear([ent, rec], [camion("c1"), camion("c2")], matrizEstimada, cfg);
    expect(d.rutas).toHaveLength(2);
    expect(d.rutas.every((r) => r.jornadaHoras <= 12)).toBe(true);
  });

  it("recorrido #77: el orden a mano cambia la secuencia del camión", () => {
    const a = trabajo("a", { ventanaIni: h(8), ventanaFin: h(14), destino: poblado, destinoNombre: "Poblado", m3: 3 });
    const b = trabajo("b", { ventanaIni: h(8), ventanaFin: h(16), m3: 3 });
    const forz = { a: "c1", b: "c1" };
    const [auto] = planear([a, b], [camion("c1")], matrizEstimada, cfg, forz);
    const [manual] = planear([a, b], [camion("c1")], matrizEstimada, cfg, forz, { b: h(14) - 1 });
    const seq = (d: typeof auto) => d.rutas[0].paradas.filter((p) => p.tipo !== "cargue" && p.tipo !== "regreso").map((p) => p.trabajoId);
    expect(seq(auto)).toEqual(["a", "b"]);
    expect(seq(manual)).toEqual(["b", "a"]);
  });
  describe("espera larga en el sitio (tour 2026-12-09)", () => {
    const entrega = trabajo("comida", { tipo: "entrega_cocina", origen: cocina, origenNombre: "Cocina", destino: poblado, destinoNombre: "Club", comida: true, m3: 2, kg: 200, ventanaIni: h(16), ventanaFin: h(18) });
    const recogida = (ini: number) => trabajo("rec", { tipo: "recogida", origen: poblado, origenNombre: "Club", destino: bodega, destinoNombre: "Bodega", m3: 2, kg: 200, ventanaIni: ini, ventanaFin: ini + 3 * 3_600_000 });

    it("si la recogida es 7 h después de la entrega, el camión vuelve a la base en medio", () => {
      const [dia] = planear([entrega, recogida(h(23))], [camion("C1")], matrizEstimada, cfg);
      const tipos = dia.rutas[0].paradas.map((p) => p.tipo);
      expect(tipos).toEqual(["cargue", "entrega_cocina", "regreso", "cargue", "recogida", "regreso"]);
      const medio = dia.rutas[0].paradas[2];
      expect(medio.evento).toBeNull();
      expect(medio.salida).toBeGreaterThan(medio.llegada);
    });

    it("si la espera es corta (menos de 3 h), se queda en el sitio", () => {
      const [dia] = planear([entrega, recogida(h(19))], [camion("C1")], matrizEstimada, cfg);
      expect(dia.rutas[0].paradas.map((p) => p.tipo)).toEqual(["cargue", "entrega_cocina", "cargue", "recogida", "regreso"]);
    });

    it("el umbral se puede cambiar en la configuración", () => {
      const [dia] = planear([entrega, recogida(h(23))], [camion("C1")], matrizEstimada, { ...cfg, esperaMaxSitioHoras: 10 });
      expect(dia.rutas[0].paradas.filter((p) => p.tipo === "regreso")).toHaveLength(1);
    });
  });
});

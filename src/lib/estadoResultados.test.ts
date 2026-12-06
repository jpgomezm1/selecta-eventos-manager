import { describe, expect, it } from "vitest";
import { armarEstadoResultados, mesesDelPeriodo, type EventoResultado } from "./estadoResultados";
import { calcularRentabilidad } from "./rentabilidadEvento";

const evento = (o: Partial<EventoResultado>): EventoResultado => ({
  id: "e", nombre: "Evento", fecha: "2026-12-19", estado: "confirmado", tipo_evento: "Boda", cliente: "Cliente A", comercial: "Ana",
  total_cotizado: 10_000_000, precio_lugar: 0, platos: [{ plato_id: "p1", cantidad: 100, subtotal: 8_000_000 }],
  personal_req: 2_000_000, menaje_req: 0, transporte_req: 0, consumos: [], menaje_no_despachado: 0, pagos: [1_000_000],
  costos_manuales: [], imprevisto_pct: 0, compras: null, transporte: { costo: 200_000, fuente: "rutas" }, ...o,
});
const costoPorPlato = new Map([["p1", 30_000]]);

describe("estado de resultados (F3.3.4)", () => {
  it("cada evento da el mismo margen que su panel de rentabilidad", () => {
    const e = evento({});
    const estado = armarEstadoResultados({ eventos: [e], gastos: [], meta_mensual: 0 }, costoPorPlato, "2026-12-01", "2026-12-31");
    const panel = calcularRentabilidad({
      platos: e.platos, personal: [{ subtotal: 2_000_000 }], menaje: [{ subtotal: 0 }], transporte: [{ subtotal: 0 }], costoPorPlato,
      pagosPersonal: [{ pago_calculado: 1_000_000 }], costosManuales: [], imprevistoPct: 0, totalCotizado: 10_000_000, precioLugar: 0,
      consumosAdicionales: [], menajeNoDespachado: 0, costoTransporte: { costo: 200_000, fuente: "rutas" },
    });
    expect(estado.ventas).toBe(panel.ingresos.total);
    expect(estado.costoDirecto).toBe(panel.costos.total);
    expect(estado.margenBruto).toBe(10_000_000 - (3_000_000 + 1_000_000 + 200_000));
  });

  it("resta los gastos generales por categoría y agrupa por tipo, cliente y comercial", () => {
    const estado = armarEstadoResultados(
      {
        eventos: [
          evento({ id: "1" }),
          evento({ id: "2", tipo_evento: "Corporativo", cliente: "Cliente B", total_cotizado: 5_000_000, pagos: [500_000], transporte: null }),
        ],
        gastos: [
          { categoria: "Arriendo", centro_costo: "Administración", monto: 4_000_000 },
          { categoria: "Servicios públicos", centro_costo: "Cocina", monto: 600_000 },
          { categoria: "Servicios públicos", centro_costo: "Bodega", monto: 400_000 },
        ],
        meta_mensual: 20_000_000,
      },
      costoPorPlato, "2026-12-01", "2026-12-31"
    );
    expect(estado.ventas).toBe(15_000_000);
    expect(estado.gastosPorCategoria).toEqual([{ categoria: "Arriendo", monto: 4_000_000 }, { categoria: "Servicios públicos", monto: 1_000_000 }]);
    expect(estado.resultado).toBe(estado.margenBruto - 5_000_000);
    expect(estado.porTipo.map((f) => [f.nombre, f.eventos, f.ventas])).toEqual([["Boda", 1, 10_000_000], ["Corporativo", 1, 5_000_000]]);
    expect(estado.porComercial).toHaveLength(1);
    expect(estado.meta?.cumplimiento).toBe(75);
  });

  it("los anticipos retenidos de eventos cancelados suman al resultado, no a las ventas ni a la meta", () => {
    const estado = armarEstadoResultados(
      {
        eventos: [evento({})],
        gastos: [{ categoria: "Arriendo", centro_costo: "Administración", monto: 1_000_000 }],
        meta_mensual: 20_000_000,
        cancelaciones: [
          { id: "c1", nombre: "Boda cancelada", fecha: "2026-12-10", cliente: "Cliente C", retenido: 3_000_000 },
          { id: "c2", nombre: "Sin pagos", fecha: "2026-12-11", cliente: "Cliente D", retenido: 0 },
        ],
      },
      costoPorPlato, "2026-12-01", "2026-12-31"
    );
    expect(estado.ventas).toBe(10_000_000);
    expect(estado.ingresosCancelacion).toBe(3_000_000);
    expect(estado.cancelaciones).toHaveLength(1);
    expect(estado.resultado).toBe(estado.margenBruto + 3_000_000 - 1_000_000);
    expect(estado.meta?.cumplimiento).toBe(50);
  });

  it("marca los eventos con costos sin cargar", () => {
    const estado = armarEstadoResultados(
      { eventos: [evento({ nombre: "Sin liquidar", pagos: [null] })], gastos: [], meta_mensual: 0 }, costoPorPlato, "2026-12-01", "2026-12-31"
    );
    expect(estado.eventosIncompletos).toEqual(["Sin liquidar"]);
    expect(estado.meta).toBeNull();
  });

  it("la meta mensual se escala a los meses del periodo", () => {
    expect(mesesDelPeriodo("2026-12-01", "2026-12-31")).toBe(1);
    expect(mesesDelPeriodo("2026-10-01", "2026-12-31")).toBe(3);
    expect(mesesDelPeriodo("2026-12-01", "2026-12-15")).toBe(0.48);
  });
});

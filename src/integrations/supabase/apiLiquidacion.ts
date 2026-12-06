import { rpc } from "./rpc";
import type { DescuentoLiquidacion, LineaLiquidacion } from "@/lib/liquidacion";

/** F2.1.9 · liquidación quincenal única. */
export interface Liquidacion {
  id: string;
  desde: string;
  hasta: string;
  estado: "borrador" | "pagada";
  created_at: string;
  fecha_pago: string | null;
  metodo_pago: string | null;
  personas: number;
  turnos: number;
  total: number;
}

const num = (v: unknown) => (v == null ? null : Number(v));

export const listLiquidaciones = () =>
  rpc<Liquidacion[]>("fn_listar_liquidaciones").then((d) =>
    (d ?? []).map((l) => ({ ...l, personas: Number(l.personas), turnos: Number(l.turnos), total: Number(l.total) }))
  );

export const detalleLiquidacion = (id: string) =>
  rpc<LineaLiquidacion[]>("fn_detalle_liquidacion", { p_id: id }).then((d) =>
    (d ?? []).map((l) => ({
      ...l,
      horas: num(l.horas),
      horas_base: num(l.horas_base),
      base: Number(l.base),
      pago_extra: Number(l.pago_extra),
      recargos: Number(l.recargos),
      ajuste: Number(l.ajuste),
      total: Number(l.total),
      avisos: l.avisos ?? [],
      recargos_detalle: l.recargos_detalle ?? [],
    }))
  );

/** Almuerzos del equipo que se descuentan en la quincena. */
export const descuentosLiquidacion = (id: string) =>
  rpc<DescuentoLiquidacion[]>("fn_descuentos_liquidacion", { p_id: id }).then((d) => (d ?? []).map((x) => ({ ...x, monto: Number(x.monto) })));

export const crearLiquidacion = (desde: string, hasta: string) => rpc<string>("fn_crear_liquidacion", { p_desde: desde, p_hasta: hasta });
export const recalcularLiquidacion = (id: string) => rpc<number>("fn_recalcular_liquidacion", { p_id: id });
export const ajustarLinea = (lineaId: string, ajuste: number, motivo: string) =>
  rpc("fn_ajustar_linea_liquidacion", { p_linea_id: lineaId, p_ajuste: ajuste, p_motivo: motivo });
export const eliminarLiquidacion = (id: string) => rpc("fn_eliminar_liquidacion", { p_id: id });
export const pagarLiquidacion = (id: string, fechaPago: string, metodo: string, notas: string) =>
  rpc<number>("fn_pagar_liquidacion", { p_id: id, p_fecha_pago: fechaPago, p_metodo: metodo, p_notas: notas });

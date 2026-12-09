import type { SupabaseClient } from "@supabase/supabase-js";
import { supabase } from "./client";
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

/* ── B6 · Plan B del día del evento ── */

/** Quien no llegó queda ausente y entra otra persona (de la base o nueva, por cédula) en su cupo. */
/** Recorrido #98 · buscar en el personal por nombre o cédula para el reemplazo. */
export const buscarPersonalReemplazo = (eventoId: string, q: string) =>
  rpc<{ id: string; nombre: string; rol: string; cedula_fin: string }[]>("fn_buscar_personal_reemplazo", { p_evento_id: eventoId, p_q: q }).then((d) => d ?? []);

export const reemplazarPersonal = (eventoPersonalId: string, p: { personalId?: string | null; nombre?: string; cedula?: string; telefono?: string }) =>
  rpc<string>("fn_reemplazar_personal", {
    p_evento_personal_id: eventoPersonalId,
    p_personal_id: p.personalId ?? null,
    p_nombre: p.nombre ?? null,
    p_cedula: p.cedula ?? null,
    p_telefono: p.telefono ?? null,
  });

/** Paga un solo turno (su propia liquidación de un turno); con caja, el efectivo sale de la caja menor. */
export const pagarTurnoIndividual = (eventoPersonalId: string, fecha: string, metodo: string, cajaId: string | null, notas: string) =>
  rpc<string>("fn_pagar_turno_individual", { p_evento_personal_id: eventoPersonalId, p_fecha: fecha, p_metodo: metodo, p_caja_id: cajaId, p_notas: notas });

/** Diferencia positiva = pago adicional; negativa = descuento pendiente para las próximas liquidaciones. */
export const corregirPagoTurno = (eventoPersonalId: string, diferencia: number, motivo: string, fecha: string, metodo: string, cuotas: number) =>
  rpc<string>("fn_corregir_pago_turno", {
    p_evento_personal_id: eventoPersonalId,
    p_diferencia: diferencia,
    p_motivo: motivo,
    p_fecha: fecha,
    p_metodo: metodo,
    p_cuotas: cuotas,
  });

export const reversarLiquidacion = (id: string, motivo: string) => rpc("fn_reversar_liquidacion", { p_id: id, p_motivo: motivo });

export interface AnticipoPersonal {
  id: string;
  tipo: "anticipo" | "prestamo" | "correccion";
  fecha: string;
  monto: number;
  cuotas: number;
  saldo: number;
  metodo_pago: string | null;
  notas: string | null;
  estado: "activo" | "saldado" | "anulado";
}

export async function anticiposDe(personalId: string): Promise<AnticipoPersonal[]> {
  // Tabla nueva sin tipar en types.ts.
  const { data, error } = await (supabase as unknown as SupabaseClient)
    .from("personal_anticipos")
    .select("id, tipo, fecha, monto, cuotas, saldo, metodo_pago, notas, estado")
    .eq("personal_id", personalId)
    .order("fecha", { ascending: false });
  if (error) throw error;
  return ((data ?? []) as AnticipoPersonal[]).map((a) => ({ ...a, monto: Number(a.monto), saldo: Number(a.saldo) }));
}

export const registrarAnticipo = (
  personalId: string,
  tipo: "anticipo" | "prestamo",
  monto: number,
  cuotas: number,
  fecha: string,
  metodo: string,
  cajaId: string | null,
  notas: string
) =>
  rpc<string>("fn_registrar_anticipo", {
    p_personal_id: personalId,
    p_tipo: tipo,
    p_monto: monto,
    p_cuotas: cuotas,
    p_fecha: fecha,
    p_metodo: metodo,
    p_caja_id: cajaId,
    p_notas: notas,
  });

export const anularAnticipo = (id: string, motivo: string) => rpc("fn_anular_anticipo", { p_id: id, p_motivo: motivo });

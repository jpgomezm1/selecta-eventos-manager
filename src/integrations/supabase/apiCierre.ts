import { rpc } from "@/integrations/supabase/rpc";

/** Quién asume cada sobrecosto del cierre (2026-12-03). Contrato en supabase/migrations/20261203000400_cierre_responsables.sql. */
export interface DecisionesCierre {
  facturado: boolean;
  horas_extra: {
    asume: "cliente" | "selecta" | null;
    horas: number;
    pago_personal: number;
    cobro_cliente: number;
    personas: number;
  };
  compras: {
    id: string;
    descripcion: string;
    proveedor: string | null;
    monto: number;
    causa: "error_despacho" | "calculo_corto" | "pedido_cliente";
    al_cliente: boolean;
    decidido: boolean;
  }[];
}

export const decisionesCierre = (eventoId: string) =>
  rpc<DecisionesCierre | null>("fn_decisiones_cierre", { p_evento_id: eventoId });

export const decidirHorasExtra = (eventoId: string, alCliente: boolean) =>
  rpc("fn_decidir_horas_extra", { p_evento_id: eventoId, p_cliente: alCliente });

export const decidirCompraEmergencia = (id: string, alCliente: boolean) =>
  rpc("fn_decidir_compra_emergencia", { p_id: id, p_cliente: alCliente });

/** Finanzas marca de quién fue la culpa de un menaje roto o perdido. Selecta: no se cobra y queda como pérdida del evento. */
export const marcarResponsableMenaje = (eventoId: string, menajeId: string, cantidad: number, selecta: boolean, motivo?: string) =>
  rpc("fn_menaje_responsable", {
    p_evento_id: eventoId,
    p_menaje_id: menajeId,
    p_cantidad: cantidad,
    p_selecta: selecta,
    p_motivo: motivo ?? null,
  });

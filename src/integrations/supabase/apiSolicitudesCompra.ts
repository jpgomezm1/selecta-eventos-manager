import { rpc } from "./rpc";

/** F2.2.2 · solicitudes de compra que salen del evento. */
export type EstadoSolicitudCompra = "pendiente" | "en_compra" | "atendida" | "cancelada";

export interface ItemSolicitudCompra {
  id: string;
  ingrediente_id: string;
  nombre: string;
  unidad: string | null;
  cantidad: number;
  costo_unitario: number;
  proveedor: string | null;
}

export interface SolicitudCompra {
  id: string;
  tipo: "evento" | "complemento";
  estado: EstadoSolicitudCompra;
  fecha_requerida: string;
  avisos: string[];
  notas: string | null;
  created_at: string;
  items: ItemSolicitudCompra[];
  total: number;
}

export const solicitudesDelEvento = (eventoId: string) =>
  rpc<SolicitudCompra[]>("fn_solicitudes_compra_evento", { p_evento_id: eventoId }).then((d) =>
    (d ?? []).map((s) => ({
      ...s,
      total: Number(s.total),
      avisos: s.avisos ?? [],
      items: (s.items ?? []).map((i) => ({ ...i, cantidad: Number(i.cantidad), costo_unitario: Number(i.costo_unitario) })),
    }))
  );

export const generarSolicitudCompra = (eventoId: string) => rpc<string>("fn_generar_solicitud_compra", { p_evento_id: eventoId });

export const cambiarEstadoSolicitud = (id: string, estado: EstadoSolicitudCompra) =>
  rpc("fn_estado_solicitud_compra", { p_id: id, p_estado: estado });

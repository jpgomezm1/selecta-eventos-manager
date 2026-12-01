import { rpc } from "./rpc";

/** F2.4.3 · tramos de transporte del evento, generados por el sistema. */
export type TipoTramo = "entrega_bodega" | "entrega_cocina" | "recogida" | "urgente" | "montaje";
export type EstadoTramo = "pendiente" | "programado" | "realizado" | "cancelado";

export interface Tramo {
  id: string;
  evento_id: string;
  tipo: TipoTramo;
  origen: string;
  destino: string;
  ventana_inicio: string | null;
  ventana_fin: string | null;
  ventana_estimada: boolean;
  ventana_manual: boolean;
  motivo_ajuste: string | null;
  volumen_m3: number;
  peso_kg: number;
  embalajes: number;
  viajes: number;
  km: number | null;
  horas: number | null;
  costo: number | null;
  tarifa: number | null;
  estado: EstadoTramo;
}

export const TIPO_TRAMO: Record<TipoTramo, string> = {
  entrega_bodega: "Entrega de bodega",
  entrega_cocina: "Entrega de comida",
  recogida: "Recogida",
  urgente: "Envío urgente",
  montaje: "Montaje",
};

export async function tramosEvento(eventoId: string): Promise<Tramo[]> {
  const filas = (await rpc<Tramo[]>("fn_tramos_evento", { p_evento_id: eventoId })) ?? [];
  return filas.map((t) => ({ ...t, volumen_m3: Number(t.volumen_m3), peso_kg: Number(t.peso_kg) }));
}

export async function generarTramos(eventoId: string): Promise<number> {
  return rpc<number>("fn_generar_tramos", { p_evento_id: eventoId });
}

export async function ajustarVentanaTramo(tramoId: string, inicio: string, fin: string, motivo: string): Promise<void> {
  await rpc("fn_ajustar_ventana_tramo", { p_tramo_id: tramoId, p_inicio: inicio, p_fin: fin, p_motivo: motivo });
}

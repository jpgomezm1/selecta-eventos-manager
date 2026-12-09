import { supabase } from "./client";
import { rpc } from "./rpc";
import type { EstadoParada, ItemCarga, TipoParada } from "@/lib/hojaRuta";

/** F3.2 · hoja de ruta del conductor. */
export interface ParadaHoja {
  id: string;
  orden: number;
  tipo: TipoParada;
  estado: EstadoParada;
  evento: string | null;
  evento_id: string | null;
  lugar: string;
  lat: number | null;
  lng: number | null;
  llegada_estimada: string | null;
  salida_estimada: string | null;
  en_ruta_at: string | null;
  llegada_real: string | null;
  salida_real: string | null;
  tiene_foto: boolean;
  tiene_firma: boolean;
  recibe_nombre: string | null;
  nota: string | null;
  /** Tipo del tramo (en una recogida, la parada "cargue" es la del evento). */
  tramo_tipo?: string | null;
  viajes: number | null;
  embalajes: number | null;
  volumen_m3: number | null;
  contacto: { cliente: string | null; telefono: string | null; encargado: string | null; encargado_telefono: string | null } | null;
  restricciones: {
    horario_cargue: { desde?: string; hasta?: string } | null;
    acceso_camion: string | null;
    tiene_cocina: boolean | null;
    notas: string | null;
    direccion: string | null;
  } | null;
  carga: (ItemCarga & { categoria: string | null; ubicacion: string | null })[] | null;
  alimentos: { porciones: number; cavas: number; kg: number; m3: number } | null;
  remision: { id: string; numero: string; fecha: string; recibe: string | null } | null;
}

export interface RutaHoja {
  id: string;
  fecha: string;
  vehiculo: string;
  placa: string | null;
  es_apoyo: boolean;
  estado: "aprobada" | "en_curso" | "terminada" | "cancelada";
  salida: string | null;
  regreso: string | null;
  km: number;
  avisos: string[];
  paradas: ParadaHoja[];
}

export const hojaRuta = (fecha: string) => rpc<RutaHoja[]>("fn_hoja_ruta", { p_fecha: fecha }).then((d) => d ?? []);

export async function subirFotoParada(paradaId: string, archivo: Blob, nombre = "foto.jpg"): Promise<string> {
  const ext = archivo.type === "image/jpeg" ? "jpg" : (nombre.split(".").pop() || "jpg").toLowerCase().replace(/[^a-z0-9]/g, "") || "jpg";
  const ruta = `paradas/${paradaId}/${crypto.randomUUID()}.${ext}`;
  const { error } = await supabase.storage.from("rutas").upload(ruta, archivo, { contentType: archivo.type || undefined });
  if (error) throw error;
  return ruta;
}

export const marcarParada = (
  paradaId: string,
  estado: EstadoParada,
  extra: { lat?: number | null; lng?: number | null; fotoPath?: string | null; firma?: string | null; recibe?: string; nota?: string } = {}
) =>
  rpc<{ estado: EstadoParada; ruta_terminada: boolean }>("fn_marcar_parada", {
    p_parada_id: paradaId,
    p_estado: estado,
    p_lat: extra.lat ?? null,
    p_lng: extra.lng ?? null,
    p_foto_path: extra.fotoPath ?? null,
    p_firma: extra.firma ?? null,
    p_recibe: extra.recibe?.trim() || null,
    p_nota: extra.nota?.trim() || null,
  });

/** Posición del celular; null si no hay permiso o tarda más de 6 s (la marca no se bloquea por eso). */
export function posicionActual(): Promise<{ lat: number; lng: number } | null> {
  if (typeof navigator === "undefined" || !navigator.geolocation) return Promise.resolve(null);
  return new Promise((resolve) => {
    navigator.geolocation.getCurrentPosition(
      (p) => resolve({ lat: p.coords.latitude, lng: p.coords.longitude }),
      () => resolve(null),
      { enableHighAccuracy: true, timeout: 4000, maximumAge: 60000 }
    );
  });
}

export const conductores = () => rpc<{ user_id: string; nombre: string; telefono: string | null }[]>("fn_conductores").then((d) => d ?? []);
export const vehiculosConductor = () => rpc<{ vehiculo_id: string; user_id: string | null }[]>("fn_vehiculos_conductor").then((d) => d ?? []);
export const asignarConductor = (vehiculoId: string, userId: string | null) =>
  rpc("fn_asignar_conductor", { p_vehiculo_id: vehiculoId, p_user_id: userId });

export const tiemposReales = (desde: string, hasta: string) =>
  rpc<{ tipo: TipoParada; paradas: number; estimado_min: number | null; real_min: number | null }[]>("fn_tiempos_reales", {
    p_desde: desde,
    p_hasta: hasta,
  }).then((d) => (d ?? []).map((t) => ({ ...t, paradas: Number(t.paradas), estimado_min: t.estimado_min == null ? null : Number(t.estimado_min), real_min: t.real_min == null ? null : Number(t.real_min) })));

/** F3.2.3 · PDF de la remisión de la parada (la misma que emitió bodega). */
export async function descargarRemisionParada(remisionId: string, evento: { nombre: string; fecha: string }): Promise<void> {
  const { data, error } = await supabase
    .from("bodega_remisiones")
    .select(
      "id, numero, created_at, entrega_nombre, recibe_nombre, recibe_documento, placa, firma_entrega, firma_recibe, observaciones, bodega_remision_items(cantidad_pedida, cantidad, nota, menaje_catalogo(nombre, unidad))"
    )
    .eq("id", remisionId)
    .single();
  if (error) throw error;
  type Fila = {
    numero: string; created_at: string; entrega_nombre: string; recibe_nombre: string; recibe_documento: string; placa: string | null;
    firma_entrega: string; firma_recibe: string; observaciones: string | null;
    bodega_remision_items: { cantidad_pedida: number; cantidad: number; nota: string | null; menaje_catalogo: { nombre: string; unidad: string } | null }[];
  };
  const r = data as unknown as Fila;
  const { generarRemisionPDF } = await import("@/lib/remision-pdf");
  await generarRemisionPDF({
    numero: r.numero,
    emitida: r.created_at,
    evento: { nombre: evento.nombre, fecha: evento.fecha, salida: r.created_at },
    entrega: r.entrega_nombre,
    recibe: { nombre: r.recibe_nombre, documento: r.recibe_documento, placa: r.placa },
    items: (r.bodega_remision_items ?? [])
      .map((i) => ({ nombre: i.menaje_catalogo?.nombre ?? "", unidad: i.menaje_catalogo?.unidad ?? "unidad", pedida: i.cantidad_pedida, cantidad: i.cantidad, nota: i.nota }))
      .sort((a, b) => a.nombre.localeCompare(b.nombre, "es")),
    firmaEntrega: r.firma_entrega,
    firmaRecibe: r.firma_recibe,
    observaciones: r.observaciones,
  });
}

import { supabase } from "./client";
import { crearCola, type Almacen, type ConteoPendiente, type Enviador } from "@/lib/colaConteos";

/** F1.3.7 · conteo en sitio: listados y cola local con reintento. */
export interface RemisionPorContar {
  remision_id: string;
  numero: string;
  evento_id: string;
  nombre_evento: string;
  fecha_evento: string;
  ubicacion: string | null;
  items: number;
  unidades: number;
  contado: boolean;
}

export interface ItemPorContar {
  menaje_id: string;
  nombre: string;
  unidad: string;
  despachado: number;
  embalaje: string | null;
  unidades_por_embalaje: number | null;
}

export async function conteosPendientes(): Promise<RemisionPorContar[]> {
  const { data, error } = await supabase.rpc("fn_conteos_pendientes");
  if (error) throw error;
  return (data ?? []) as unknown as RemisionPorContar[];
}

export async function conteoDetalle(remisionId: string): Promise<ItemPorContar[]> {
  const { data, error } = await supabase.rpc("fn_conteo_detalle", { p_remision_id: remisionId });
  if (error) throw error;
  return (data ?? []) as unknown as ItemPorContar[];
}

const almacenSeguro: Almacen = {
  getItem: (k) => {
    try {
      return localStorage.getItem(k);
    } catch {
      return null;
    }
  },
  setItem: (k, v) => {
    try {
      localStorage.setItem(k, v);
    } catch {
      /* sin espacio o bloqueado: el envío inmediato sigue funcionando */
    }
  },
  removeItem: (k) => {
    try {
      localStorage.removeItem(k);
    } catch {
      /* nada */
    }
  },
};

export const colaConteos = crearCola(almacenSeguro);

async function dataUrlABlob(dataUrl: string): Promise<Blob> {
  return (await fetch(dataUrl)).blob();
}

export const enviadorConteos: Enviador = {
  async subirFoto(ruta, dataUrl) {
    const { error } = await supabase.storage
      .from("remisiones")
      .upload(ruta, await dataUrlABlob(dataUrl), { contentType: "image/jpeg", upsert: false });
    if (error) throw error;
  },
  async registrar(c: ConteoPendiente, fotos) {
    const { error } = await supabase.rpc("fn_registrar_conteo", {
      p_client_id: c.client_id,
      p_remision_id: c.remision_id,
      p_tipo: c.tipo ?? "sitio",
      p_items: c.items.map((i) => ({
        menaje_id: i.menaje_id,
        buenos: i.buenos,
        rotos: i.rotos,
        nota: i.nota ?? null,
        foto_path: fotos[i.menaje_id] ?? null,
      })) as unknown as import("./types").Json,
      p_contado_nombre: c.contado_nombre,
      p_cliente_nombre: c.cliente_nombre || null,
      p_firma_cliente: c.firma_cliente,
      p_cliente_acepta: c.cliente_acepta,
      p_contado_at: c.contado_at,
      p_observaciones: c.observaciones || null,
    });
    if (error) throw error;
  },
};

export const enviarConteosPendientes = () => colaConteos.enviarPendientes(enviadorConteos);

/** Foto del celular reducida (máx. 1280 px, JPEG) para que quepa en la cola local. */
export async function comprimirFoto(archivo: File, lado = 1280, calidad = 0.6): Promise<string> {
  const url = URL.createObjectURL(archivo);
  try {
    const img = await new Promise<HTMLImageElement>((ok, mal) => {
      const i = new Image();
      i.onload = () => ok(i);
      i.onerror = mal;
      i.src = url;
    });
    const k = Math.min(1, lado / Math.max(img.width, img.height));
    const c = document.createElement("canvas");
    c.width = Math.round(img.width * k);
    c.height = Math.round(img.height * k);
    c.getContext("2d")!.drawImage(img, 0, 0, c.width, c.height);
    return c.toDataURL("image/jpeg", calidad);
  } finally {
    URL.revokeObjectURL(url);
  }
}

/** F1.3.8 · conteo en bodega y comparación con el del sitio. */
export interface FilaComparacion {
  menaje_id: string;
  nombre: string;
  despachado: number;
  sitio_buenos: number | null;
  sitio_rotos: number | null;
  sitio_perdidos: number | null;
  bodega_buenos: number | null;
  bodega_rotos: number | null;
  bodega_perdidos: number | null;
  diferencia: boolean;
}

export interface EstadoConteos {
  sitio: { contado_nombre: string; cliente_nombre: string | null; cliente_acepta: boolean; firma: boolean; contado_at: string } | null;
  bodega: { contado_nombre: string; contado_at: string } | null;
}

export async function estadoConteos(remisionId: string): Promise<EstadoConteos> {
  const { data, error } = await supabase.rpc("fn_estado_conteos", { p_remision_id: remisionId });
  if (error) throw error;
  return (data as unknown as EstadoConteos) ?? { sitio: null, bodega: null };
}

export async function comparacionConteos(remisionId: string): Promise<FilaComparacion[]> {
  const { data, error } = await supabase.rpc("fn_comparacion_conteos", { p_remision_id: remisionId });
  if (error) throw error;
  return (data ?? []) as unknown as FilaComparacion[];
}

export async function registrarConteoBodega(
  remisionId: string,
  items: Array<{ menaje_id: string; buenos: number; rotos: number }>,
  contadoNombre: string
): Promise<{ faltantes: string | null; diferencias: string | null }> {
  const { data, error } = await supabase.rpc("fn_registrar_conteo", {
    p_client_id: crypto.randomUUID(),
    p_remision_id: remisionId,
    p_tipo: "bodega",
    p_items: items as unknown as import("./types").Json,
    p_contado_nombre: contadoNombre,
    p_cliente_nombre: null,
    p_firma_cliente: null,
    p_cliente_acepta: false,
    p_contado_at: new Date().toISOString(),
  });
  if (error) throw error;
  return data as unknown as { faltantes: string | null; diferencias: string | null };
}

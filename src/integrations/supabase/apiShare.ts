import { supabase } from "@/integrations/supabase/client";
import type {
  Cotizacion,
  CotizacionVersion,
  CotizacionItemsState,
  LugarOption,
} from "@/types/cotizador";

export interface ShareToken {
  id: string;
  cotizacion_id: string;
  token: string;
  created_by: string | null;
  created_at: string;
  is_active: boolean;
}

/** Get the active share token for a cotizacion (if any) */
export async function getShareToken(cotizacionId: string): Promise<ShareToken | null> {
  const { data, error } = await supabase
    .from("cotizacion_share_tokens")
    .select("*")
    .eq("cotizacion_id", cotizacionId)
    .eq("is_active", true)
    .maybeSingle();
  if (error) throw error;
  return data as ShareToken | null;
}

/** Create a share token (or return existing active one) */
export async function createShareToken(cotizacionId: string): Promise<{ token: string; url: string }> {
  // Check if one already exists
  const existing = await getShareToken(cotizacionId);
  if (existing) {
    return {
      token: existing.token,
      url: `${window.location.origin}/compartido/${existing.token}`,
    };
  }

  // Get current user
  const { data: { user } } = await supabase.auth.getUser();

  const { data, error } = await supabase
    .from("cotizacion_share_tokens")
    .insert({
      cotizacion_id: cotizacionId,
      created_by: user?.id ?? null,
    })
    .select("token")
    .single();
  if (error) throw error;

  return {
    token: data.token,
    url: `${window.location.origin}/compartido/${data.token}`,
  };
}

/** Deactivate a share token */
export async function deactivateShareToken(tokenId: string): Promise<void> {
  const { error } = await supabase
    .from("cotizacion_share_tokens")
    .update({ is_active: false })
    .eq("id", tokenId);
  if (error) throw error;
}

/** El enlace existe pero pasó su fecha de vencimiento (F0.1.4b). */
export class PropuestaVencida extends Error {
  constructor() {
    super("La propuesta venció");
    this.name = "PropuestaVencida";
  }
}

type RpcItems = {
  platos: Array<{ plato_id: string; nombre: string; precio_unitario: number | string; cantidad: number }>;
  transportes: Array<{ transporte_id: string; lugar: string; tarifa_unitaria: number | string; cantidad: number }>;
  personal: Array<{
    personal_costo_id: string;
    rol: string;
    modalidad_cobro: string | null;
    tarifa_estimada_por_persona: number | string;
    cantidad: number;
    horas: number | string | null;
  }>;
  menaje: Array<{ menaje_id: string; nombre: string; precio_alquiler: number | string; cantidad: number }>;
};

/**
 * Propuesta pública por token (sin sesión). Todo pasa por la RPC
 * fn_cotizacion_publica: el visitante anónimo no puede leer tablas (F0.1.3),
 * y la RPC devuelve solo lo que muestra la propuesta y solo si el token está
 * activo y vigente. Devuelve null si el enlace no existe o fue desactivado;
 * lanza PropuestaVencida si venció.
 */
export async function getCotizacionByShareToken(token: string): Promise<{
  cotizacion: Cotizacion;
  versiones: Array<CotizacionVersion & { items: CotizacionItemsState }>;
  lugares: LugarOption[];
  /** F1.1.10 · condiciones comerciales armadas desde los parámetros */
  condiciones: string[];
} | null> {
  const { data, error } = await supabase.rpc("fn_cotizacion_publica", { p_token: token });
  if (error) throw error;

  const r = (data ?? {}) as {
    estado?: string;
    cotizacion?: Record<string, unknown>;
    versiones?: Array<Record<string, unknown> & { items: RpcItems }>;
    lugares?: LugarOption[];
    condiciones?: string[];
  };
  if (r.estado === "vencido") throw new PropuestaVencida();
  if (r.estado !== "ok" || !r.cotizacion) return null;

  const n = (v: unknown) => Number(v) || 0;
  const versiones = (r.versiones ?? []).map((v) => ({
    ...(v as unknown as CotizacionVersion),
    total: n(v.total),
    total_override: v.total_override != null ? Number(v.total_override) : null,
    items: {
      platos: v.items.platos.map((x) => ({ ...x, precio_unitario: n(x.precio_unitario) })),
      transportes: v.items.transportes.map((x) => ({ ...x, tarifa_unitaria: n(x.tarifa_unitaria) })),
      personal: v.items.personal.map((x) => ({
        ...x,
        tarifa_estimada_por_persona: n(x.tarifa_estimada_por_persona),
        horas: x.horas != null ? Number(x.horas) : null,
      })),
      menaje: v.items.menaje.map((x) => ({ ...x, precio_alquiler: n(x.precio_alquiler) })),
    } as CotizacionItemsState,
  }));

  return {
    cotizacion: {
      ...r.cotizacion,
      total_cotizado: n(r.cotizacion.total_cotizado),
      cliente: (r.cotizacion.cliente ?? null) as Cotizacion["cliente"],
      contacto: null,
    } as unknown as Cotizacion,
    versiones,
    lugares: (r.lugares ?? []).map((l) => ({ ...l, precio_referencia: n(l.precio_referencia) })),
    condiciones: r.condiciones ?? [],
  };
}

export type ResultadoAceptacion =
  | { estado: "aceptada"; total: number; anticipo: number; pct_anticipo: number; condiciones: string[] }
  | { estado: "ya_aceptada"; aceptada_at: string };

/** F1.1.9 · el cliente acepta desde el enlace (sin sesión). */
export async function aceptarPropuesta(token: string, versionId: string, nombre: string, documento: string): Promise<ResultadoAceptacion> {
  const { data, error } = await supabase.rpc("fn_aceptar_propuesta", {
    p_token: token,
    p_version_id: versionId,
    p_nombre: nombre,
    p_documento: documento,
    p_user_agent: navigator.userAgent,
  });
  if (error) throw error;
  const r = data as Record<string, unknown>;
  if (r.estado === "ya_aceptada") return { estado: "ya_aceptada", aceptada_at: String(r.aceptada_at) };
  return {
    estado: "aceptada",
    total: Number(r.total),
    anticipo: Number(r.anticipo),
    pct_anticipo: Number(r.pct_anticipo),
    condiciones: (r.condiciones as string[]) ?? [],
  };
}

import { FunctionsHttpError } from "@supabase/supabase-js";
import { supabase } from "./client";

/** Llamadas al proxy de Google Maps (edge function maps-proxy, F0.6.1). */
export type SugerenciaLugar = { placeId: string; principal: string; secundario: string; ciudad: string | null };
export type LugarGoogle = {
  nombre: string;
  direccion: string;
  ciudad: string | null;
  lat: number;
  lng: number;
  place_id: string;
  direccion_normalizada: string;
};

async function llamar(body: Record<string, unknown>): Promise<unknown | "no_configurado"> {
  const { data, error } = await supabase.functions.invoke("maps-proxy", { body });
  if (error) {
    if (error instanceof FunctionsHttpError && error.context?.status === 503) return "no_configurado";
    throw error;
  }
  return data;
}

/** "Rionegro, Antioquia, Colombia" → "Rionegro" */
function ciudadDe(texto?: string): string | null {
  const primera = texto?.split(",")[0]?.trim();
  return primera || null;
}

export async function buscarLugares(texto: string, sessionToken: string): Promise<SugerenciaLugar[] | "no_configurado"> {
  const r = await llamar({ op: "autocomplete", input: texto, sessionToken });
  if (r === "no_configurado") return r;
  type Pred = { placePrediction?: { placeId: string; text?: { text: string }; structuredFormat?: { mainText?: { text: string }; secondaryText?: { text: string } } } };
  return ((r as { suggestions?: Pred[] })?.suggestions ?? [])
    .map((s) => s.placePrediction)
    .filter((p): p is NonNullable<Pred["placePrediction"]> => !!p)
    .map((p) => ({
      placeId: p.placeId,
      principal: p.structuredFormat?.mainText?.text ?? p.text?.text ?? "",
      secundario: p.structuredFormat?.secondaryText?.text ?? "",
      ciudad: ciudadDe(p.structuredFormat?.secondaryText?.text),
    }));
}

export async function detalleLugar(placeId: string, sessionToken: string): Promise<LugarGoogle | null | "no_configurado"> {
  const r = await llamar({ op: "details", placeId, sessionToken });
  if (r === "no_configurado") return r;
  const d = r as { id?: string; displayName?: { text: string }; formattedAddress?: string; location?: { latitude: number; longitude: number } };
  if (!d?.location) return null;
  const partes = (d.formattedAddress ?? "").split(",").map((x) => x.trim());
  return {
    nombre: d.displayName?.text ?? "",
    direccion: partes[0] ?? "",
    ciudad: partes.length > 2 ? partes[partes.length - 3] ?? null : null,
    lat: d.location.latitude,
    lng: d.location.longitude,
    place_id: d.id ?? placeId,
    direccion_normalizada: d.formattedAddress ?? "",
  };
}

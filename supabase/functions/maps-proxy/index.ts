import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

/**
 * Proxy de Google Maps (backlog F0.6.1). La llave vive como secreto de
 * Supabase (GOOGLE_MAPS_API_KEY) y nunca llega al navegador. Solo usuarios con
 * sesión, con límite por usuario (mismo patrón que generate-recipe).
 *
 * Body: { op: "autocomplete", input, sessionToken? }
 *     | { op: "details", placeId, sessionToken? }
 *     | { op: "geocode", address }
 *     | { op: "route", origin: {lat,lng}, destination: {lat,lng} }
 *
 * Sin la llave responde 503 { error: "maps_no_configurado" } y la app sigue
 * con el campo de texto normal.
 */
const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};
const WINDOW_SECONDS = 60;
const LIMIT = 60;

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...corsHeaders, "Content-Type": "application/json" } });

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST") return json({ error: "Method not allowed" }, 405);

  const key = Deno.env.get("GOOGLE_MAPS_API_KEY");
  if (!key) return json({ error: "maps_no_configurado", message: "Falta la llave de Google Maps." }, 503);

  const supabaseUrl = Deno.env.get("SUPABASE_URL")!;
  const anonKey = Deno.env.get("SUPABASE_ANON_KEY")!;
  const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
  const authHeader = req.headers.get("Authorization");
  if (!authHeader?.startsWith("Bearer ")) return json({ error: "Missing Authorization header" }, 401);

  const userClient = createClient(supabaseUrl, anonKey, { global: { headers: { Authorization: authHeader } } });
  const { data: { user } } = await userClient.auth.getUser();
  if (!user) return json({ error: "Invalid or expired JWT" }, 401);

  const admin = createClient(supabaseUrl, serviceRoleKey);
  const cutoff = new Date(Date.now() - WINDOW_SECONDS * 1000).toISOString();
  const { count } = await admin
    .from("edge_function_calls")
    .select("*", { count: "exact", head: true })
    .eq("user_id", user.id)
    .eq("function_name", "maps-proxy")
    .gte("called_at", cutoff);
  if ((count ?? 0) >= LIMIT) return json({ error: "Rate limit exceeded", retry_after_seconds: WINDOW_SECONDS }, 429);
  admin.from("edge_function_calls").insert({ user_id: user.id, function_name: "maps-proxy" }).then(() => {}, () => {});

  // T.2.3 · tope diario de llamadas a Google (parámetro tope_diario_google_maps; 0 = sin tope). Fail open.
  const { data: uso, error: usoError } = await admin.rpc("fn_registrar_uso_api", { p_api: "google_maps" });
  if (usoError) console.error("[tope-diario] fallo:", usoError.message);
  else if (uso && uso.permitido === false) {
    return json({ error: "tope_diario", message: `Se alcanzó el tope diario de Google Maps (${uso.tope} llamadas).` }, 429);
  }

  let body: Record<string, unknown>;
  try {
    body = await req.json();
  } catch {
    return json({ error: "Invalid JSON body" }, 400);
  }

  try {
    switch (body.op) {
      case "autocomplete": {
        const r = await fetch("https://places.googleapis.com/v1/places:autocomplete", {
          method: "POST",
          headers: { "Content-Type": "application/json", "X-Goog-Api-Key": key },
          body: JSON.stringify({
            input: String(body.input ?? ""),
            sessionToken: body.sessionToken,
            languageCode: "es",
            includedRegionCodes: ["co"],
            // Sesgo a Antioquia (Medellín y Oriente).
            locationBias: { circle: { center: { latitude: 6.2, longitude: -75.5 }, radius: 50000 } },
          }),
        });
        return json(await r.json(), r.status);
      }
      case "details": {
        const r = await fetch(
          `https://places.googleapis.com/v1/places/${encodeURIComponent(String(body.placeId))}?languageCode=es` +
            (body.sessionToken ? `&sessionToken=${encodeURIComponent(String(body.sessionToken))}` : ""),
          { headers: { "X-Goog-Api-Key": key, "X-Goog-FieldMask": "id,displayName,formattedAddress,location" } }
        );
        return json(await r.json(), r.status);
      }
      case "geocode": {
        const url = `https://maps.googleapis.com/maps/api/geocode/json?region=co&language=es&address=${encodeURIComponent(
          String(body.address ?? "")
        )}&key=${key}`;
        const r = await fetch(url);
        return json(await r.json(), r.status);
      }
      case "route": {
        // F2.4.4 · con departureTime (ISO) futuro se pide el tiempo con tráfico previsto a esa hora.
        const o = body.origin as { lat: number; lng: number };
        const d = body.destination as { lat: number; lng: number };
        const salida = typeof body.departureTime === "string" ? new Date(body.departureTime) : null;
        const conTrafico = !!salida && !isNaN(salida.getTime()) && salida.getTime() > Date.now() + 60_000;
        const r = await fetch("https://routes.googleapis.com/directions/v2:computeRoutes", {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "X-Goog-Api-Key": key,
            "X-Goog-FieldMask":
              "routes.distanceMeters,routes.duration,routes.staticDuration,routes.travelAdvisory.tollInfo,routes.polyline.encodedPolyline",
          },
          body: JSON.stringify({
            origin: { location: { latLng: { latitude: o.lat, longitude: o.lng } } },
            destination: { location: { latLng: { latitude: d.lat, longitude: d.lng } } },
            travelMode: "DRIVE",
            extraComputations: ["TOLLS"],
            ...(conTrafico ? { routingPreference: "TRAFFIC_AWARE", departureTime: salida!.toISOString() } : {}),
            // F2.4.5 · paso obligado (p. ej. Variante Las Palmas cuando la ruta iría por el Túnel de Oriente).
            ...(body.via
              ? { intermediates: [{ via: true, location: { latLng: { latitude: (body.via as { lat: number }).lat, longitude: (body.via as { lng: number }).lng } } }] }
              : {}),
          }),
        });
        return json(await r.json(), r.status);
      }
      default:
        return json({ error: "op inválida" }, 400);
    }
  } catch (err) {
    return json({ error: (err as Error).message }, 502);
  }
});

/**
 * Conexión del Gmail de compras (solo lectura).
 *
 * POST (desde la app, con la sesión de un admin o finanzas): devuelve la URL de Google
 *   para autorizar. El "state" va firmado con la service role key y vence en 15 min.
 * GET (Google vuelve aquí con ?code&state): cambia el código por la llave de acceso
 *   (refresh token), la guarda en el Vault (fn_gmail_guardar_conexion), dispara la primera
 *   sincronización y devuelve a la app (/compras?gmail=ok|error).
 *
 * Variables: GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET (secretos de Supabase), APP_URL (opcional).
 * En Google Cloud, la URI de redirección autorizada es exactamente
 *   https://<proyecto>.supabase.co/functions/v1/gmail-oauth
 */

import { createClient } from "https://esm.sh/@supabase/supabase-js@2.45.0";

const SCOPE = "https://www.googleapis.com/auth/gmail.readonly";
const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, GET, OPTIONS",
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...CORS, "Content-Type": "application/json" } });

const b64url = (bytes: Uint8Array) =>
  btoa(String.fromCharCode(...bytes)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
const deB64url = (s: string) => atob(s.replace(/-/g, "+").replace(/_/g, "/"));

async function firmar(texto: string, clave: string) {
  const k = await crypto.subtle.importKey("raw", new TextEncoder().encode(clave), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  return b64url(new Uint8Array(await crypto.subtle.sign("HMAC", k, new TextEncoder().encode(texto))));
}

function iguales(a: string, b: string) {
  if (a.length !== b.length) return false;
  let d = 0;
  for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return d === 0;
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  const url = new URL(req.url);
  const supabaseUrl = Deno.env.get("SUPABASE_URL")!;
  const servicio = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
  const clientId = Deno.env.get("GOOGLE_CLIENT_ID") ?? "";
  const clientSecret = Deno.env.get("GOOGLE_CLIENT_SECRET") ?? "";
  const app = (Deno.env.get("APP_URL") ?? "https://selecta-eventos.netlify.app").replace(/\/$/, "");
  const redirectUri = `${supabaseUrl}/functions/v1/gmail-oauth`;
  const admin = createClient(supabaseUrl, servicio, { auth: { persistSession: false } });
  const volver = (ok: boolean, motivo?: string) =>
    Response.redirect(`${app}/compras?tab=facturas&gmail=${ok ? "ok" : "error"}${motivo ? `&motivo=${encodeURIComponent(motivo)}` : ""}`, 302);

  if (!clientId || !clientSecret) {
    return req.method === "GET" ? volver(false, "Falta configurar el cliente de Google") : json({ error: "Falta configurar el cliente de Google (GOOGLE_CLIENT_ID / GOOGLE_CLIENT_SECRET)" }, 500);
  }

  // 1) La app pide la URL de autorización.
  if (req.method === "POST") {
    const jwt = (req.headers.get("Authorization") ?? "").replace(/^Bearer\s+/i, "");
    const { data: u } = await admin.auth.getUser(jwt);
    if (!u?.user) return json({ error: "Sesión inválida" }, 401);
    const { data: roles } = await admin.from("user_roles").select("role").eq("user_id", u.user.id);
    if (!(roles ?? []).some((r) => ["admin", "finanzas"].includes(String(r.role)))) {
      return json({ error: "Solo admin o finanzas pueden conectar el correo" }, 403);
    }
    const carga = b64url(new TextEncoder().encode(JSON.stringify({ u: u.user.id, exp: Date.now() + 15 * 60_000 })));
    const state = `${carga}.${await firmar(carga, servicio)}`;
    const q = new URLSearchParams({
      client_id: clientId,
      redirect_uri: redirectUri,
      response_type: "code",
      scope: SCOPE,
      access_type: "offline",
      prompt: "consent",
      include_granted_scopes: "true",
      state,
    });
    return json({ url: `https://accounts.google.com/o/oauth2/v2/auth?${q}` });
  }

  // 2) Google vuelve con el código.
  if (req.method !== "GET") return json({ error: "Method not allowed" }, 405);
  if (url.searchParams.get("error")) return volver(false, "Se canceló la autorización en Google");
  const code = url.searchParams.get("code") ?? "";
  const [carga, firma] = (url.searchParams.get("state") ?? "").split(".");
  if (!code || !carga || !firma || !iguales(firma, await firmar(carga, servicio))) return volver(false, "Enlace inválido");
  let userId: string;
  try {
    const s = JSON.parse(deB64url(carga));
    if (!s.exp || s.exp < Date.now()) return volver(false, "El enlace venció; vuelve a intentarlo");
    userId = String(s.u);
  } catch {
    return volver(false, "Enlace inválido");
  }

  const tok = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ code, client_id: clientId, client_secret: clientSecret, redirect_uri: redirectUri, grant_type: "authorization_code" }),
  });
  const t = await tok.json().catch(() => ({}));
  if (!tok.ok || !t.refresh_token) {
    console.error("[gmail-oauth] token", tok.status, t?.error);
    return volver(false, "Google no entregó la llave de acceso");
  }
  const scopes = String(t.scope ?? "");
  if (!scopes.includes("gmail.readonly")) return volver(false, "Falta marcar el permiso de leer el correo");

  const perfil = await fetch("https://gmail.googleapis.com/gmail/v1/users/me/profile", {
    headers: { Authorization: `Bearer ${t.access_token}` },
  });
  const p = await perfil.json().catch(() => ({}));
  const { error } = await admin.rpc("fn_gmail_guardar_conexion", { p_correo: p.emailAddress ?? null, p_refresh: t.refresh_token, p_user: userId });
  if (error) {
    console.error("[gmail-oauth] guardar", error);
    return volver(false, "No se pudo guardar la conexión");
  }
  await admin.rpc("fn_disparar_sync_gmail");
  return volver(true);
});

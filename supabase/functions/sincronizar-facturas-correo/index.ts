/**
 * Facturas electrónicas que llegan por correo (F1.5.2).
 *
 * Hermana de sincronizar-soportes-pago: mismo buzón de AgentMail, mismo
 * patrón (cron cada 10 min, solo con la service role key, idempotente por
 * message_id). Toma solo los correos con adjunto XML o ZIP (la factura DIAN),
 * parsea el UBL 2.1 y llama a fn_ingresar_factura_correo, que crea la factura
 * en la cartera o la deja "por revisar".
 *
 * Variables: AGENTMAIL_API_KEY (o el Vault vía fn_agentmail_key),
 *            AGENTMAIL_INBOX_ID (default selecta@agentmail.to).
 */

import { createClient } from "https://esm.sh/@supabase/supabase-js@2.45.0";
import { unzipSync, strFromU8 } from "https://esm.sh/fflate@0.8.2";
import { parsearFacturaDian } from "../_shared/facturaDian.ts";

const API = "https://api.agentmail.to/v0";
const INBOX_DEFAULT = "selecta@agentmail.to";
const SOLAPE_MS = 60 * 60 * 1000;
const ARRANQUE_DIAS = 30;
const MAX_BYTES = 10 * 1024 * 1024;

interface AdjuntoMeta {
  attachment_id?: string;
  filename?: string;
  content_type?: string;
  content_disposition?: string;
}
interface MensajeLista {
  message_id: string;
  timestamp?: string;
  subject?: string;
  from?: string | string[];
  attachments?: AdjuntoMeta[];
}

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

const extension = (n?: string) => String(n ?? "").split(".").pop()?.toLowerCase() ?? "";
export const esAdjuntoFactura = (a: AdjuntoMeta) =>
  a.content_disposition !== "inline" && ["xml", "zip"].includes(extension(a.filename));

function igualesEnTiempoConstante(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let dif = 0;
  for (let i = 0; i < a.length; i++) dif |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return dif === 0;
}

async function bajar(apiKey: string, inboxId: string, messageId: string, attachmentId: string) {
  const meta = await fetch(
    `${API}/inboxes/${encodeURIComponent(inboxId)}/messages/${messageId}/attachments/${attachmentId}`,
    { headers: { Authorization: `Bearer ${apiKey}` } }
  );
  if (!meta.ok) return null;
  const info = await meta.json();
  if (!info?.download_url) return null;
  const r = await fetch(info.download_url);
  if (!r.ok) return null;
  const bytes = new Uint8Array(await r.arrayBuffer());
  if (bytes.byteLength > MAX_BYTES) return null;
  return { bytes, filename: String(info.filename ?? `${attachmentId}.bin`) };
}

/** El XML de la factura: el adjunto mismo o el .xml dentro del ZIP. */
function xmlDe(bytes: Uint8Array, filename: string): { xml: string; nombre: string } | null {
  if (extension(filename) === "xml") return { xml: new TextDecoder().decode(bytes), nombre: filename };
  try {
    const archivos = unzipSync(bytes);
    const nombre = Object.keys(archivos).find((n) => extension(n) === "xml");
    return nombre ? { xml: strFromU8(archivos[nombre]), nombre } : null;
  } catch {
    return null;
  }
}

Deno.serve(async (req) => {
  if (req.method !== "POST" && req.method !== "GET") return json({ error: "Method not allowed" }, 405);
  const servicio = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";
  const token = (req.headers.get("Authorization") ?? "").replace(/^Bearer\s+/i, "");
  if (!servicio || !igualesEnTiempoConstante(token, servicio)) {
    return json({ error: "Solo el cron puede disparar la sincronización" }, 403);
  }
  const inboxId = Deno.env.get("AGENTMAIL_INBOX_ID") ?? INBOX_DEFAULT;
  const admin = createClient(Deno.env.get("SUPABASE_URL")!, servicio, { auth: { persistSession: false } });

  let apiKey = Deno.env.get("AGENTMAIL_API_KEY") ?? null;
  if (!apiKey) {
    const { data } = await admin.rpc("fn_agentmail_key");
    apiKey = data ? String(data) : null;
  }
  if (!apiKey) return json({ error: "Falta la API key de AgentMail (ni env ni Vault)" }, 500);

  const { data: ultimo } = await admin
    .from("facturas_correo")
    .select("recibido_at")
    .order("recibido_at", { ascending: false })
    .limit(1)
    .maybeSingle();
  const desde = ultimo?.recibido_at
    ? new Date(new Date(ultimo.recibido_at).getTime() - SOLAPE_MS)
    : new Date(Date.now() - ARRANQUE_DIAS * 86_400_000);

  const mensajes: MensajeLista[] = [];
  let pageToken: string | null = null;
  let vueltas = 0;
  do {
    const q = new URLSearchParams({
      limit: "100",
      ascending: "true",
      after: desde.toISOString(),
      include_spam: "true",
      include_blocked: "true",
      include_unauthenticated: "true",
    });
    if (pageToken) q.set("page_token", pageToken);
    const r = await fetch(`${API}/inboxes/${encodeURIComponent(inboxId)}/messages?${q}`, {
      headers: { Authorization: `Bearer ${apiKey}` },
    });
    if (!r.ok) return json({ error: "AgentMail rechazó el listado", status: r.status, detalle: await r.text() }, 502);
    const body = await r.json();
    mensajes.push(...((body?.messages ?? []) as MensajeLista[]));
    pageToken = body?.next_page_token ?? null;
    vueltas += 1;
  } while (pageToken && vueltas < 10);

  const conFactura = mensajes.filter((m) => (m.attachments ?? []).some(esAdjuntoFactura));
  if (conFactura.length === 0) return json({ ok: true, desde: desde.toISOString(), revisados: mensajes.length, facturas: 0 });

  const { data: existentes } = await admin
    .from("facturas_correo")
    .select("message_id")
    .in("message_id", conFactura.map((m) => m.message_id));
  const yaEstan = new Set((existentes ?? []).map((e) => e.message_id));

  const resultados: Record<string, number> = {};
  const fallidos: string[] = [];
  for (const m of conFactura) {
    if (yaEstan.has(m.message_id)) continue;
    const adj = (m.attachments ?? []).find(esAdjuntoFactura)!;
    try {
      const bajado = adj.attachment_id ? await bajar(apiKey, inboxId, m.message_id, adj.attachment_id) : null;
      const contenido = bajado ? xmlDe(bajado.bytes, bajado.filename) : null;
      let xmlPath: string | null = null;
      const datos = contenido ? parsearFacturaDian(contenido.xml) : null;
      if (contenido) {
        const ruta = `facturas/${new Date().toISOString().slice(0, 10)}/${crypto.randomUUID()}-${contenido.nombre.replace(/[^\w.-]/g, "_")}`;
        const { error } = await admin.storage
          .from("soportes-pago")
          .upload(ruta, new TextEncoder().encode(contenido.xml), { contentType: "application/xml" });
        if (!error) xmlPath = ruta;
      }
      const { data: estado, error } = await admin.rpc("fn_ingresar_factura_correo", {
        p_message_id: m.message_id,
        p_datos: datos
          ? {
              tipo: datos.tipo,
              numero: datos.numero,
              cufe: datos.cufe,
              fecha: datos.fecha,
              vencimiento: datos.vencimiento,
              emisor_nit: datos.emisorNit,
              emisor_nombre: datos.emisorNombre,
              cliente_nit: datos.clienteNit,
              cliente_nombre: datos.clienteNombre,
              base: datos.base,
              impuestos: datos.impuestos,
              total: datos.total,
              moneda: datos.moneda,
            }
          : { tipo: "desconocido" },
        p_remitente: Array.isArray(m.from) ? m.from[0] : m.from ?? null,
        p_asunto: m.subject ?? null,
        p_recibido_at: m.timestamp ?? new Date().toISOString(),
        p_archivo: contenido?.nombre ?? adj.filename ?? null,
        p_xml_path: xmlPath,
      });
      if (error) throw error;
      resultados[String(estado)] = (resultados[String(estado)] ?? 0) + 1;
    } catch (e) {
      console.error("[facturas] falló", m.message_id, e);
      fallidos.push(m.message_id);
    }
  }
  return json({ ok: true, desde: desde.toISOString(), revisados: mensajes.length, con_factura: conFactura.length, resultados, fallidos });
});

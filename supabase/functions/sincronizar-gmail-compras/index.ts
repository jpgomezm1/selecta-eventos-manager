/**
 * Facturas de compra desde el Gmail de compras (solo lectura).
 *
 * Cron cada 10 min (fn_disparar_sync_gmail, solo con la service role key). La primera vez
 * recorre los últimos HISTORIA_DIAS días por lotes; después, desde la última sincronización.
 * Por cada correo con ZIP/XML: saca la factura DIAN (y el PDF), los guarda en el bucket
 * facturas-compra y llama a fn_ingresar_factura_compra (proveedor, productos, precios,
 * cuenta por pagar). Idempotente por message_id (tabla gmail_mensajes).
 */

import { createClient } from "https://esm.sh/@supabase/supabase-js@2.45.0";
import { unzipSync, strFromU8 } from "https://esm.sh/fflate@0.8.2";
import { parsearFacturaDian } from "../_shared/facturaDian.ts";

const GMAIL = "https://gmail.googleapis.com/gmail/v1/users/me";
const HISTORIA_DIAS = 100;
const SOLAPE_DIAS = 3;
const MAX_BYTES = 15 * 1024 * 1024;
const PRESUPUESTO_MS = 110_000;
/** Correos en paralelo: más rápido sin pasar la cuota por usuario de Gmail. */
const CONCURRENCIA = 4;

/** Gmail frenó (cuota) o falló de su lado: se reintenta en la siguiente tanda, no queda como error. */
class Transitorio extends Error {}

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
const extension = (n?: string) => String(n ?? "").split(".").pop()?.toLowerCase() ?? "";

function iguales(a: string, b: string) {
  if (a.length !== b.length) return false;
  let d = 0;
  for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return d === 0;
}

function deB64url(s: string): Uint8Array {
  const bin = atob(s.replace(/-/g, "+").replace(/_/g, "/"));
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

interface Parte {
  filename?: string;
  mimeType?: string;
  body?: { attachmentId?: string; data?: string; size?: number };
  parts?: Parte[];
}
interface Archivo {
  nombre: string;
  bytes: Uint8Array;
}

function adjuntos(p: Parte | undefined, out: Parte[] = []): Parte[] {
  if (!p) return out;
  if (p.filename && ["zip", "xml", "pdf"].includes(extension(p.filename))) out.push(p);
  for (const h of p.parts ?? []) adjuntos(h, out);
  return out;
}

Deno.serve(async (req) => {
  const inicio = Date.now();
  const servicio = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";
  const token = (req.headers.get("Authorization") ?? "").replace(/^Bearer\s+/i, "");
  if (!servicio || !iguales(token, servicio)) return json({ error: "Solo el cron puede disparar la sincronización" }, 403);
  const admin = createClient(Deno.env.get("SUPABASE_URL")!, servicio, { auth: { persistSession: false } });
  const marcar = (ok: boolean, error: string | null, completo: boolean | null = null) =>
    admin.rpc("fn_gmail_marcar_sync", { p_ok: ok, p_error: error, p_historial_completo: completo });

  const { data: refresh } = await admin.rpc("fn_gmail_token");
  if (!refresh) return json({ ok: true, conectado: false });

  // Llave de acceso de corta vida.
  const tr = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      client_id: Deno.env.get("GOOGLE_CLIENT_ID") ?? "",
      client_secret: Deno.env.get("GOOGLE_CLIENT_SECRET") ?? "",
      refresh_token: String(refresh),
      grant_type: "refresh_token",
    }),
  });
  const t = await tr.json().catch(() => ({}));
  if (!tr.ok || !t.access_token) {
    await marcar(false, t?.error === "invalid_grant" ? "Google retiró el acceso: hay que volver a conectar el Gmail" : `Google rechazó la llave (${tr.status})`);
    return json({ error: "token", detalle: t?.error }, 502);
  }
  const H = { Authorization: `Bearer ${t.access_token}` };
  const gmail = async (ruta: string) => {
    for (let intento = 0; ; intento++) {
      const r = await fetch(`${GMAIL}${ruta}`, { headers: H });
      if (r.ok) return r.json();
      const transitorio = r.status === 403 || r.status === 429 || r.status >= 500;
      if (!transitorio) throw new Error(`Gmail ${r.status} en ${ruta.split("?")[0]}`);
      if (intento >= 4) throw new Transitorio(`Gmail ${r.status}`);
      await new Promise((ok) => setTimeout(ok, 1000 * 2 ** intento + Math.random() * 500));
    }
  };

  const { data: con } = await admin.from("gmail_conexion").select("historial_completo, ultimo_ok_at").eq("id", 1).maybeSingle();
  const historial = !!con?.historial_completo;
  const desde = historial && con?.ultimo_ok_at
    ? new Date(new Date(con.ultimo_ok_at).getTime() - SOLAPE_DIAS * 86_400_000)
    : new Date(Date.now() - HISTORIA_DIAS * 86_400_000);
  const f = desde.toISOString().slice(0, 10).replace(/-/g, "/");
  const q = `has:attachment {filename:zip filename:xml} after:${f}`;

  // Lista de correos candidatos (más viejos primero para que el historial avance en orden).
  const ids: string[] = [];
  let page: string | undefined;
  try {
    do {
      const r = await gmail(`/messages?${new URLSearchParams({ q, maxResults: "500", includeSpamTrash: "false", ...(page ? { pageToken: page } : {}) })}`);
      ids.push(...((r.messages ?? []) as { id: string }[]).map((m) => m.id));
      page = r.nextPageToken;
    } while (page && ids.length < 5000);
  } catch (e) {
    await marcar(false, String((e as Error).message));
    return json({ error: String(e) }, 502);
  }
  ids.reverse();

  const vistos = new Set<string>();
  for (let i = 0; i < ids.length; i += 200) {
    const { data } = await admin.from("gmail_mensajes").select("message_id").in("message_id", ids.slice(i, i + 200));
    for (const d of data ?? []) vistos.add(String(d.message_id).split("#")[0]);
  }
  const pendientes = ids.filter((id) => !vistos.has(id));

  const resultados: Record<string, number> = {};
  let procesados = 0;
  let omitidos = 0;
  const procesar = async (id: string) => {
    let remitente: string | null = null;
    let asunto: string | null = null;
    let recibido = new Date().toISOString();
    try {
      const m = await gmail(`/messages/${id}?format=full`);
      const hs = (m.payload?.headers ?? []) as { name: string; value: string }[];
      remitente = hs.find((h) => h.name.toLowerCase() === "from")?.value ?? null;
      asunto = hs.find((h) => h.name.toLowerCase() === "subject")?.value ?? null;
      if (m.internalDate) recibido = new Date(Number(m.internalDate)).toISOString();

      // Bajar adjuntos y abrir los ZIP.
      const archivos: Archivo[] = [];
      for (const a of adjuntos(m.payload)) {
        if ((a.body?.size ?? 0) > MAX_BYTES) continue;
        let bytes: Uint8Array | null = null;
        if (a.body?.data) bytes = deB64url(a.body.data);
        else if (a.body?.attachmentId) {
          const at = await gmail(`/messages/${id}/attachments/${a.body.attachmentId}`);
          bytes = at.data ? deB64url(at.data) : null;
        }
        if (!bytes) continue;
        if (extension(a.filename) === "zip") {
          try {
            const dentro = unzipSync(bytes);
            for (const [n, b] of Object.entries(dentro)) if (["xml", "pdf"].includes(extension(n))) archivos.push({ nombre: n.split("/").pop()!, bytes: b });
          } catch { /* ZIP dañado: se ignora */ }
        } else archivos.push({ nombre: a.filename!, bytes });
      }

      const facturas = archivos
        .filter((a) => extension(a.nombre) === "xml")
        .map((a) => ({ a, d: parsearFacturaDian(strFromU8(a.bytes)) }))
        .filter((x) => x.d.tipo !== "desconocido");
      const pdf = archivos.find((a) => extension(a.nombre) === "pdf");
      const mes = recibido.slice(0, 7);

      if (facturas.length === 0) {
        const { data: est } = await admin.rpc("fn_ingresar_factura_compra", {
          p_message_id: id, p_datos: { tipo: "desconocido" }, p_remitente: remitente, p_asunto: asunto,
          p_recibido_at: recibido, p_xml_path: null, p_pdf_path: null,
        });
        resultados[String(est)] = (resultados[String(est)] ?? 0) + 1;
      }
      for (const [n, { a, d }] of facturas.entries()) {
        const clave = n === 0 ? id : `${id}#${n + 1}`;
        const base = `gmail/${mes}/${clave.replace("#", "_")}`;
        const up = async (ruta: string, bytes: Uint8Array, tipo: string) => {
          const { error } = await admin.storage.from("facturas-compra").upload(ruta, bytes, { contentType: tipo, upsert: true });
          return error ? null : ruta;
        };
        const xmlPath = await up(`${base}.xml`, a.bytes, "application/xml");
        const pdfPath = pdf && n === 0 ? await up(`${base}.pdf`, pdf.bytes, "application/pdf") : null;
        const { data: est, error } = await admin.rpc("fn_ingresar_factura_compra", {
          p_message_id: clave,
          p_datos: {
            tipo: d.tipo, numero: d.numero, cufe: d.cufe, fecha: d.fecha, vencimiento: d.vencimiento, forma_pago: d.formaPago,
            emisor_nit: d.emisorNit, emisor_nombre: d.emisorNombre, cliente_nit: d.clienteNit, cliente_nombre: d.clienteNombre,
            base: d.base, impuestos: d.impuestos, total: d.total, moneda: d.moneda,
            lineas: d.lineas.map((l) => ({
              linea: l.linea, codigo: l.codigo, descripcion: l.descripcion, cantidad: l.cantidad, unidad: l.unidad,
              precio_unitario: l.precioUnitario, subtotal: l.subtotal, iva_pct: l.ivaPct, impuestos: l.impuestos,
            })),
          },
          p_remitente: remitente, p_asunto: asunto, p_recibido_at: recibido, p_xml_path: xmlPath, p_pdf_path: pdfPath,
        });
        if (error) throw error;
        resultados[String(est)] = (resultados[String(est)] ?? 0) + 1;
      }
    } catch (e) {
      if (e instanceof Transitorio) {
        omitidos += 1;
        return;
      }
      console.error("[gmail-compras] falló", id, e);
      await admin.rpc("fn_gmail_marcar_error", {
        p_message_id: id, p_recibido_at: recibido, p_remitente: remitente, p_asunto: asunto,
        p_motivo: String((e as { message?: string })?.message ?? e),
      });
      resultados.error = (resultados.error ?? 0) + 1;
    }
    procesados += 1;
  };

  // Cola con CONCURRENCIA trabajadores; cada uno toma el siguiente correo hasta agotar el tiempo.
  let siguiente = 0;
  await Promise.all(
    Array.from({ length: CONCURRENCIA }, async () => {
      while (siguiente < pendientes.length && Date.now() - inicio < PRESUPUESTO_MS) {
        await procesar(pendientes[siguiente++]);
      }
    })
  );

  const completo = procesados >= pendientes.length;
  await marcar(true, null, completo ? true : null);
  return json({ ok: true, desde: f, candidatos: ids.length, pendientes: pendientes.length, procesados, omitidos, resultados, completo });
});

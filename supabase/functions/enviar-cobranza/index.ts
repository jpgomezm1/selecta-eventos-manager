/**
 * Envía los correos de cobranza aprobados (F1.6.1).
 *
 * Solo toma los que están en estado "aprobado": los aprobó una persona en la
 * bandeja (modo borrador, F1.6.2) o el generador los dejó aprobados porque
 * cobranza_automatica = 1. Sale desde el buzón de AgentMail de Selecta, así las
 * respuestas del cliente vuelven al mismo buzón (y a la bandeja de soportes).
 * Lo llama el cron con la service role key.
 */

import { createClient } from "https://esm.sh/@supabase/supabase-js@2.45.0";

const API = "https://api.agentmail.to/v0";
const INBOX_DEFAULT = "selecta@agentmail.to";
const LOTE = 25;

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

function igualesEnTiempoConstante(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let dif = 0;
  for (let i = 0; i < a.length; i++) dif |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return dif === 0;
}

/** Versión HTML del correo con la firma del manual de marca 2026 (logo + "Todo en buenas manos"). */
function htmlMarca(cuerpo: string): string {
  const esc = (t: string) => t.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
  const parrafos = esc(cuerpo ?? "").split(/\n{2,}/).map((p) => `<p style="margin:0 0 14px">${p.replace(/\n/g, "<br>")}</p>`).join("");
  return `<div style="font-family:'Elms Sans',Arial,Helvetica,sans-serif;font-size:14px;line-height:1.55;color:#3d0c28;max-width:600px">
${parrafos}
<table role="presentation" style="margin-top:22px;border-collapse:collapse"><tr>
<td style="padding-right:14px;border-right:1px solid #5e5715;vertical-align:middle">
<img src="https://selecta-eventos.netlify.app/marca/logo-magenta.png" alt="Selecta" width="120" style="display:block;height:auto;border:0" />
<div style="font-size:11px;font-style:italic;color:#5e5715;margin-top:4px">Todo en buenas manos</div></td>
<td style="padding-left:14px;font-size:12px;color:#3d0c28;vertical-align:middle">Selecta · Finanzas<br>Medellín, Colombia</td>
</tr></table>
<div style="margin-top:10px;border-top:3px dotted #5e5715;width:320px"></div>
</div>`;
}

Deno.serve(async (req) => {
  if (req.method !== "POST") return json({ error: "Method not allowed" }, 405);
  const servicio = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";
  const token = (req.headers.get("Authorization") ?? "").replace(/^Bearer\s+/i, "");
  if (!servicio || !igualesEnTiempoConstante(token, servicio)) {
    return json({ error: "Solo el cron puede disparar el envío" }, 403);
  }
  const inboxId = Deno.env.get("AGENTMAIL_INBOX_ID") ?? INBOX_DEFAULT;
  const admin = createClient(Deno.env.get("SUPABASE_URL")!, servicio, { auth: { persistSession: false } });

  let apiKey = Deno.env.get("AGENTMAIL_API_KEY") ?? null;
  if (!apiKey) {
    const { data } = await admin.rpc("fn_agentmail_key");
    apiKey = data ? String(data) : null;
  }
  if (!apiKey) return json({ error: "Falta la API key de AgentMail (ni env ni Vault)" }, 500);

  const { data: pendientes, error } = await admin
    .from("cobranza_correos")
    .select("id, para, cc, asunto, cuerpo")
    .eq("estado", "aprobado")
    .order("created_at")
    .limit(LOTE);
  if (error) return json({ error: error.message }, 500);

  let enviados = 0;
  const errores: string[] = [];
  for (const c of pendientes ?? []) {
    try {
      const r = await fetch(`${API}/inboxes/${encodeURIComponent(inboxId)}/messages/send`, {
        method: "POST",
        headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json" },
        body: JSON.stringify({
          to: [c.para],
          cc: (c.cc ?? []).filter((x: string) => x && x !== c.para),
          subject: c.asunto,
          text: c.cuerpo,
          html: htmlMarca(c.cuerpo),
          labels: ["cobranza"],
        }),
      });
      const body = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(`AgentMail ${r.status}: ${JSON.stringify(body).slice(0, 300)}`);
      await admin.rpc("fn_marcar_envio_cobranza", {
        p_id: c.id,
        p_ok: true,
        p_message_id: body.message_id ?? null,
        p_thread_id: body.thread_id ?? null,
        p_error: null,
      });
      enviados += 1;
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      await admin.rpc("fn_marcar_envio_cobranza", { p_id: c.id, p_ok: false, p_message_id: null, p_thread_id: null, p_error: msg });
      errores.push(c.id);
    }
  }
  return json({ ok: true, enviados, errores });
});

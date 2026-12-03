/**
 * F3.4.4 · Reporte semanal a gerencia (lunes 7 a. m.).
 *
 * Lo dispara el cron (fn_disparar_reporte_gerencia) con la service role key. Refresca los indicadores, toma
 * la semana que acaba de terminar y la envía desde el buzón de AgentMail de Selecta a los correos del
 * parámetro `reporte_gerencia_destinatarios`. Sin destinatarios no envía nada.
 */

import { createClient } from "https://esm.sh/@supabase/supabase-js@2.45.0";

const API = "https://api.agentmail.to/v0";
const INBOX_DEFAULT = "selecta@agentmail.to";
const MAX_DESTINATARIOS = 10;

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

function igualesEnTiempoConstante(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let dif = 0;
  for (let i = 0; i < a.length; i++) dif |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return dif === 0;
}

// deno-lint-ignore no-explicit-any
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type J = any;
const n = (v: unknown) => Number(v) || 0;
const cop = (v: unknown) => "$ " + Math.round(n(v)).toLocaleString("es-CO");
const pct = (v: unknown) => (v == null ? "—" : `${String(v).replace(".", ",")} %`);
const fecha = (iso: string) => {
  const [y, m, d] = iso.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d, 12)).toLocaleDateString("es-CO", { day: "numeric", month: "long", timeZone: "UTC" });
};
const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);

function armar(s: J) {
  const v = s.ventas_confirmadas ?? {};
  const m = s.margen_cerrados ?? {};
  const c = s.cartera_vencida ?? {};
  const u = s.uso_camiones ?? {};
  const me = s.menaje_perdido ?? {};
  const ef = s.eficiencia ?? {};
  const aprob: J[] = s.aprobaciones ?? [];
  const alertas: string[] = s.alertas ?? [];
  const numeros: [string, string, string][] = [
    ["Ventas confirmadas", cop(v.monto), `${n(v.cotizaciones)} cotización(es) aceptada(s)`],
    ["Margen real de eventos cerrados", pct(m.pct), `${n(m.eventos)} evento(s) de las últimas 4 semanas · ${cop(m.margen)}`],
    ["Cartera vencida", cop(c.monto), `${n(c.facturas)} factura(s) · ${cop(c.mas_de_30)} con más de 30 días`],
    ["Uso de camiones", pct(u.pct), `${n(u.rutas)} ruta(s) propias · ${n(u.apoyos)} de apoyo`],
    ["Menaje perdido", cop(me.perdido_valor), `${n(me.perdidos)} unidad(es) perdidas · ${n(me.rotos)} rotas (${cop(me.roto_valor)})`],
  ];
  const ent = ef.entregas ?? {};
  const he = ef.horas_extra ?? {};
  const crt = ef.costo_real_vs_teorico ?? {};
  const eficiencia = [
    `Costo real de alimentos vs. receta: ${n(crt.eventos) ? `${cop(crt.real)} vs. ${cop(crt.teorico)} (${n(crt.eventos)} eventos con compras)` : "sin compras registradas"}`,
    `Compras de urgencia: ${n(ef.compras_urgencia?.cantidad)} por ${cop(ef.compras_urgencia?.monto)}`,
    `Envíos urgentes: ${n(ef.envios_urgentes?.cantidad)} (${n(ef.envios_urgentes?.error_despacho)} por error de despacho)`,
    `Horas extra: cobradas ${cop(he.cobradas)} · pagadas ${cop(he.pagadas)}`,
    `Cambios tardíos: ${n(ef.cambios_tardios?.cantidad)} en ${n(ef.cambios_tardios?.eventos)} evento(s)`,
    `Entregas a tiempo: ${n(ent.total) ? `${n(ent.a_tiempo)} de ${n(ent.total)}` : "sin entregas marcadas"}`,
    `Vehículos de apoyo: ${n(ef.apoyo?.rutas)} de ${n(ef.apoyo?.de)} rutas · ${cop(ef.apoyo?.costo)}`,
  ];
  const titulo = `Selecta · semana del ${fecha(s.semana)} al ${fecha(s.hasta)}`;

  const texto = [
    titulo,
    "",
    ...numeros.map(([k, val, det]) => `${k}: ${val} (${det})`),
    "",
    alertas.length ? "Alertas:" : "Sin alertas.",
    ...alertas.map((a) => `- ${a}`),
    "",
    `Aprobaciones pendientes: ${aprob.length}`,
    ...aprob.slice(0, 10).map((a) => `- ${a.tipo} · ${a.dias} día(s) · ${a.motivo}`),
    "",
    "Eficiencia (últimas 4 semanas):",
    ...eficiencia.map((e) => `- ${e}`),
  ].join("\n");

  // Marca Selecta 2026: beige de fondo, texto magenta, acentos oliva. Elms Sans si el cliente de
  // correo la tiene; si no, Arial. El logo sale de la app publicada (los correos no cargan rutas relativas).
  const MAGENTA = "#3d0c28", OLIVA = "#5e5715", BEIGE = "#fcf6e6", GRIS = "#705c66", BORDE = "#e6dbc4";
  const LOGO = "https://selecta-eventos.netlify.app/marca/logo-beige.png";
  const fila = ([k, val, det]: [string, string, string]) =>
    `<tr><td style="padding:10px 0;border-bottom:1px solid ${BORDE}"><div style="font-size:12px;color:${GRIS}">${esc(k)}</div>` +
    `<div style="font-size:22px;font-weight:600;color:${MAGENTA}">${esc(val)}</div><div style="font-size:12px;color:${GRIS}">${esc(det)}</div></td></tr>`;
  const h2 = `font-size:15px;margin:20px 0 6px;color:${OLIVA}`;
  const html = `<div style="background:${BEIGE};padding:0 0 24px">
<div style="font-family:'Elms Sans',Arial,Helvetica,sans-serif;max-width:560px;margin:0 auto;color:${MAGENTA}">
<div style="background:${OLIVA};padding:18px 24px;border-radius:0 0 16px 16px"><img src="${LOGO}" alt="Selecta" width="140" style="display:block;height:auto;border:0" /></div>
<div style="padding:20px 24px 0">
<h1 style="font-size:20px;margin:0 0 4px;color:${MAGENTA}">${esc(titulo)}</h1>
<p style="font-size:13px;color:${GRIS};margin:0 0 12px">Los cinco números de la semana, las alertas y las aprobaciones pendientes.</p>
<table style="width:100%;border-collapse:collapse">${numeros.map(fila).join("")}</table>
<h2 style="${h2}">${alertas.length ? "Alertas" : "Sin alertas"}</h2>
<ul style="font-size:13px;padding-left:18px;margin:0">${alertas.map((a) => `<li>${esc(a)}</li>`).join("")}</ul>
<h2 style="${h2}">Aprobaciones pendientes (${aprob.length})</h2>
<ul style="font-size:13px;padding-left:18px;margin:0">${aprob.slice(0, 10).map((a) => `<li>${esc(String(a.tipo))} · ${n(a.dias)} día(s) · ${esc(String(a.motivo ?? ""))}</li>`).join("")}</ul>
<h2 style="${h2}">Eficiencia · últimas 4 semanas</h2>
<ul style="font-size:13px;padding-left:18px;margin:0">${eficiencia.map((e) => `<li>${esc(e)}</li>`).join("")}</ul>
<p style="font-size:11px;color:${GRIS};margin-top:20px">Detalle en la app: Finanzas → Tablero de gerencia.</p>
<p style="font-size:11px;font-style:italic;color:${GRIS};margin-top:4px">Todo en buenas manos</p>
</div></div></div>`;
  return { asunto: titulo, texto, html };
}

Deno.serve(async (req) => {
  if (req.method !== "POST") return json({ error: "Method not allowed" }, 405);
  const servicio = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";
  const token = (req.headers.get("Authorization") ?? "").replace(/^Bearer\s+/i, "");
  if (!servicio || !igualesEnTiempoConstante(token, servicio)) return json({ error: "Solo el cron puede disparar el reporte" }, 403);

  const admin = createClient(Deno.env.get("SUPABASE_URL")!, servicio, { auth: { persistSession: false } });
  const inboxId = Deno.env.get("AGENTMAIL_INBOX_ID") ?? INBOX_DEFAULT;
  let apiKey = Deno.env.get("AGENTMAIL_API_KEY") ?? null;
  if (!apiKey) {
    const { data } = await admin.rpc("fn_agentmail_key");
    apiKey = data ? String(data) : null;
  }
  if (!apiKey) return json({ error: "Falta la API key de AgentMail (ni env ni Vault)" }, 500);

  const { data, error } = await admin.rpc("fn_reporte_gerencia_datos");
  if (error) return json({ error: error.message }, 500);
  const semana = data?.semana;
  const para = String(data?.destinatarios ?? "")
    .split(/[,;\s]+/)
    .map((x) => x.trim().toLowerCase())
    .filter((x) => /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(x))
    .slice(0, MAX_DESTINATARIOS);
  if (!semana) return json({ ok: false, motivo: "Sin indicadores de la semana" });
  if (para.length === 0) return json({ ok: true, enviados: 0, motivo: "Sin destinatarios" });

  const { asunto, texto, html } = armar(semana);
  const r = await fetch(`${API}/inboxes/${encodeURIComponent(inboxId)}/messages/send`, {
    method: "POST",
    headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json" },
    body: JSON.stringify({ to: para, subject: asunto, text: texto, html, labels: ["reporte-gerencia"] }),
  });
  const body = await r.json().catch(() => ({}));
  if (!r.ok) return json({ error: `AgentMail ${r.status}: ${JSON.stringify(body).slice(0, 300)}` }, 502);
  await admin.rpc("fn_marcar_reporte_gerencia");
  return json({ ok: true, enviados: para.length, message_id: body.message_id ?? null });
});

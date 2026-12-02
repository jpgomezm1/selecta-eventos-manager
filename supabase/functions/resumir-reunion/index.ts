import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

/**
 * Resumen de una reunión con el cliente (cliente_reuniones). El prompt es fijo en el servidor: el navegador
 * solo manda el id de la reunión. Solo admin y comercial. Cuenta en el tope diario de IA (fn_registrar_uso_api).
 */
const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};
const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, "Content-Type": "application/json" } });

const MODELOS = ["claude-haiku-5-5", "claude-haiku-4-5-20251001"];
const MAX_CARACTERES = 120_000;

const SISTEMA = `Eres asistente comercial de Selecta, una empresa de catering y eventos en Medellín, Colombia.
Te paso el transcript o las notas de una reunión con un cliente. Responde SOLO un objeto JSON válido, en español,
sin texto antes ni después, con esta forma:
{
  "resumen": "3 a 5 frases con lo esencial de la reunión",
  "pedido": {
    "tipo_evento": "boda | corporativo | social | cóctel | otro | null",
    "fecha": "texto tal como lo dijeron o null",
    "invitados": "número o rango, o null",
    "lugar": "texto o null",
    "presupuesto": "texto o null",
    "horario": "texto o null",
    "menu": ["preferencias de comida mencionadas"],
    "restricciones": ["alergias, dietas, cosas que no quieren"],
    "servicios": ["meseros, barra, menaje, decoración, transporte… que pidieron"]
  },
  "pendientes": ["lo que quedó por confirmar o por enviar, con quién"],
  "sugerencias": ["2 a 5 recomendaciones concretas para el comercial: qué proponer, qué preguntar, riesgos"]
}
Usa null o [] cuando algo no se mencionó. No inventes datos que no estén en el texto.`;

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  const apiKey = Deno.env.get("ANTHROPIC_API_KEY");
  const url = Deno.env.get("SUPABASE_URL");
  const anon = Deno.env.get("SUPABASE_ANON_KEY");
  const service = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!apiKey || !url || !anon || !service) return json(500, { error: "Falta configuración del servidor." });

  const auth = req.headers.get("Authorization");
  if (!auth?.startsWith("Bearer ")) return json(401, { error: "Sin sesión." });
  const usuario = createClient(url, anon, { global: { headers: { Authorization: auth } } });
  const { data: { user } } = await usuario.auth.getUser();
  if (!user) return json(401, { error: "Sesión vencida." });

  const admin = createClient(url, service);
  const { data: roles } = await admin.from("user_roles").select("role").eq("user_id", user.id).in("role", ["admin", "comercial"]);
  if (!roles?.length) return json(403, { error: "Solo administración y comercial pueden resumir reuniones." });

  let reunionId = "";
  try {
    reunionId = String((await req.json())?.reunion_id ?? "");
  } catch {
    return json(400, { error: "Cuerpo inválido." });
  }
  const { data: reunion } = await admin.from("cliente_reuniones").select("id, titulo, texto, fecha").eq("id", reunionId).maybeSingle();
  if (!reunion) return json(404, { error: "La reunión no existe." });

  const { data: uso } = await admin.rpc("fn_registrar_uso_api", { p_api: "anthropic" });
  if (uso && uso.permitido === false) {
    return json(429, { error: `Se alcanzó el tope diario de uso de IA (${uso.tope} llamadas). Se habilita mañana o al subir el tope en Parámetros.` });
  }

  const texto = reunion.texto.length > MAX_CARACTERES ? reunion.texto.slice(0, MAX_CARACTERES) + "\n[…texto recortado…]" : reunion.texto;
  let ultimoError = "";
  for (const modelo of MODELOS) {
    const r = await fetch("https://api.anthropic.com/v1/messages", {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-api-key": apiKey, "anthropic-version": "2023-06-01" },
      body: JSON.stringify({
        model: modelo,
        max_tokens: 1500,
        system: SISTEMA,
        messages: [{ role: "user", content: `Reunión: ${reunion.titulo} (${reunion.fecha})\n\n${texto}` }],
      }),
    });
    if (r.status === 404 || r.status === 400) {
      ultimoError = `${modelo}: ${(await r.text()).slice(0, 200)}`;
      continue;
    }
    if (!r.ok) {
      ultimoError = `Anthropic ${r.status}`;
      break;
    }
    const data = await r.json();
    const crudo: string = data?.content?.[0]?.text ?? "";
    const inicio = crudo.indexOf("{");
    const fin = crudo.lastIndexOf("}");
    try {
      const resumen = JSON.parse(crudo.slice(inicio, fin + 1));
      await admin.from("cliente_reuniones").update({ resumen, resumen_error: null, resumido_at: new Date().toISOString() }).eq("id", reunion.id);
      return json(200, { resumen });
    } catch {
      ultimoError = "La IA no devolvió un resumen legible.";
      break;
    }
  }
  await admin.from("cliente_reuniones").update({ resumen_error: ultimoError.slice(0, 300) }).eq("id", reunion.id);
  return json(502, { error: "No se pudo resumir la reunión. Intenta de nuevo." });
});

// Geocodifica los lugares del catálogo que no tienen coordenadas (backlog F0.6.4).
//
// Uso (local, nunca en el navegador):
//   GOOGLE_MAPS_API_KEY=... SUPABASE_URL=... SUPABASE_SERVICE_ROLE_KEY=... node scripts/geocodificar-lugares.mjs [--aplicar]
//
// Sin --aplicar solo muestra lo que haría. Guarda únicamente las coincidencias
// únicas y exactas; las ambiguas (varios resultados o coincidencia parcial) se
// listan para revisión manual y no se tocan.
import { createClient } from "@supabase/supabase-js";

const { GOOGLE_MAPS_API_KEY: key, SUPABASE_URL: url, SUPABASE_SERVICE_ROLE_KEY: service } = process.env;
if (!key || !url || !service) {
  console.error("Faltan GOOGLE_MAPS_API_KEY, SUPABASE_URL o SUPABASE_SERVICE_ROLE_KEY.");
  process.exit(1);
}
const aplicar = process.argv.includes("--aplicar");
const db = createClient(url, service);

const { data: lugares, error } = await db
  .from("lugares_catalogo")
  .select("id, nombre, direccion, ciudad")
  .is("lat", null);
if (error) throw error;

const ambiguos = [];
let guardados = 0;
for (const l of lugares) {
  const consulta = [l.nombre, l.direccion, l.ciudad ?? "Antioquia", "Colombia"].filter(Boolean).join(", ");
  const r = await fetch(
    `https://maps.googleapis.com/maps/api/geocode/json?region=co&language=es&address=${encodeURIComponent(consulta)}&key=${key}`
  ).then((x) => x.json());
  const res = r.results ?? [];
  if (res.length !== 1 || res[0].partial_match) {
    ambiguos.push({ lugar: l.nombre, consulta, resultados: res.slice(0, 3).map((x) => x.formatted_address) });
    continue;
  }
  const { lat, lng } = res[0].geometry.location;
  console.log(`✓ ${l.nombre} → ${res[0].formatted_address} (${lat}, ${lng})`);
  if (aplicar) {
    const { error: e } = await db
      .from("lugares_catalogo")
      .update({ lat, lng, place_id: res[0].place_id, direccion_normalizada: res[0].formatted_address })
      .eq("id", l.id);
    if (e) console.error(`  ✗ no se guardó: ${e.message}`);
    else guardados++;
  }
}

console.log(`\n${lugares.length} sin coordenadas · ${aplicar ? `${guardados} guardados` : "modo prueba (usa --aplicar)"}`);
if (ambiguos.length) {
  console.log(`\nRevisar a mano (${ambiguos.length}):`);
  for (const a of ambiguos) console.log(`- ${a.lugar}: ${a.resultados.length ? a.resultados.join(" | ") : "sin resultados"}`);
}

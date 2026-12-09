/** Mensajes y enlaces del link personal de turno (F2.1.3–F2.1.4). Lógica pura. */
import { format, parseISO } from "date-fns";
import { es } from "date-fns/locale";

/**
 * Número para wa.me: solo dígitos y con indicativo. Un celular colombiano de 10
 * dígitos (empieza por 3) recibe el 57. Devuelve null si no parece un número.
 */
export function telefonoWhatsApp(tel: string | null | undefined): string | null {
  const d = (tel ?? "").replace(/\D/g, "");
  if (d.length === 10 && d.startsWith("3")) return `57${d}`;
  if (d.length === 12 && d.startsWith("573")) return d;
  if (d.length >= 11 && d.length <= 15) return d;
  return null;
}

/** Enlace de WhatsApp con el texto. Sin número abre WhatsApp para elegir el contacto. */
export function enlaceWhatsApp(tel: string | null | undefined, texto: string): string {
  const n = telefonoWhatsApp(tel);
  return `https://wa.me/${n ?? ""}?text=${encodeURIComponent(texto)}`;
}

export interface DatosMensajeTurno {
  nombre: string;
  evento: string;
  fecha: string; // yyyy-MM-dd
  horaInicio: string | null; // HH:mm[:ss]
  horaFin: string | null;
  cargo: string;
  url: string;
}

const hora = (t: string | null) => (t ? t.slice(0, 5) : null);

export function mensajeTurno(d: DatosMensajeTurno): string {
  const primerNombre = d.nombre.trim().split(/\s+/)[0] ?? d.nombre;
  const dia = format(parseISO(d.fecha), "EEEE d 'de' MMMM", { locale: es });
  const franja = hora(d.horaInicio) ? ` de ${hora(d.horaInicio)}${hora(d.horaFin) ? ` a ${hora(d.horaFin)}` : ""}` : "";
  return [
    `Hola ${primerNombre}, te programamos en Selecta:`,
    `*${d.evento}* · ${dia}${franja} · ${d.cargo}.`,
    `Aquí ves la dirección y el mapa, y confirmas que vas: ${d.url}`,
  ].join("\n");
}

/** 16 → "16 m" · 1112 → "1,1 km" */
export function textoDistancia(m: number | null | undefined): string {
  if (m == null) return "distancia desconocida";
  return m < 1000 ? `${Math.round(m)} m` : `${(m / 1000).toFixed(1).replace(".", ",")} km`;
}

/** "16:00:00" → "4:00 p. m." */
export function horaTurno(t: string | null): string | null {
  if (!t) return null;
  const [h, m] = t.split(":").map(Number);
  if (Number.isNaN(h)) return t;
  const d = new Date(Date.UTC(2000, 0, 1, h, m || 0));
  return d.toLocaleTimeString("es-CO", { hour: "numeric", minute: "2-digit", timeZone: "UTC" });
}

/**
 * Recorrido #62 · dirección sin repetir partes: "Aranjuez, Medellín, Aranjuez, Medellín, Antioquia, Colombia" + ciudad
 * "Medellín" → "Aranjuez, Medellín, Antioquia". Quita "Colombia" y suma la ciudad solo si no está.
 */
export function direccionLimpia(direccion: string | null | undefined, ciudad?: string | null): string {
  const norm = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().trim();
  const partes: string[] = [];
  for (const p of [...(direccion ?? "").split(","), ciudad ?? ""]) {
    const x = p.trim();
    if (!x || norm(x) === "colombia") continue;
    if (partes.some((y) => norm(y) === norm(x))) continue;
    partes.push(x);
  }
  return partes.join(", ");
}

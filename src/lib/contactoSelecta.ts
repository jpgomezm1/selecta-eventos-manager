/**
 * Contacto de Selecta para el cliente que abre una propuesta.
 *
 * Antes el botón de WhatsApp de la propuesta abría un chat con el teléfono del
 * propio cliente y sin indicativo (diagnóstico 1, hallazgo #6). El número de
 * Selecta se configura con VITE_SELECTA_WHATSAPP (pasará a la tabla de
 * parámetros, F0.4); mientras no exista, el cliente responde por el correo
 * oficial del portafolio.
 */
export const CORREO_SELECTA = "info@selectaeventos.com";

export function whatsappSelecta(): string | null {
  const raw = (import.meta.env?.VITE_SELECTA_WHATSAPP as string | undefined) ?? "";
  return normalizarWhatsapp(raw);
}

/** Deja solo dígitos y agrega el indicativo 57 a un celular colombiano de 10 dígitos. */
export function normalizarWhatsapp(numero: string | null | undefined): string | null {
  const d = (numero ?? "").replace(/\D/g, "");
  if (!d) return null;
  if (d.length === 10 && d.startsWith("3")) return `57${d}`;
  if (d.length === 12 && d.startsWith("57")) return d;
  return d.length >= 10 ? d : null;
}

export function enlaceContacto(mensaje: string): { url: string; tipo: "whatsapp" | "correo"; etiqueta: string } {
  const wa = whatsappSelecta();
  if (wa) {
    return { url: `https://wa.me/${wa}?text=${encodeURIComponent(mensaje)}`, tipo: "whatsapp", etiqueta: `+${wa}` };
  }
  return {
    url: `mailto:${CORREO_SELECTA}?subject=${encodeURIComponent("Propuesta Selecta")}&body=${encodeURIComponent(mensaje)}`,
    tipo: "correo",
    etiqueta: CORREO_SELECTA,
  };
}

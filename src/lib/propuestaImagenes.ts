/**
 * Banco de imágenes de la propuesta pública: un solo registro por plantilla y
 * sección. Las imágenes propias van en `public/propuestas/<plantilla>/` con
 * estos nombres; mientras no existan se usan las fotos actuales de Selecta de
 * respaldo y, si tampoco cargan, la diagramación queda con un degradado
 * (ver `FotoPropuesta`). Para cambiar una foto basta reemplazar el archivo.
 * Las fotos son generadas con IA según el manual de marca 2026 (2026-12-03 y 2026-12-04).
 *
 * Banco de fotos: `public/propuestas/<plantilla>/opciones/<n>.jpg` (15 por plantilla de
 * eventos y 10 de To Go). El comercial puede elegir la portada y la foto de sección de
 * cada cotización (cotizaciones.imagen_portada / imagen_seccion); sin elegir, se usa la
 * de la plantilla.
 */
import type { Plantilla } from "./propuestaPlantillas";

export type SeccionImagen = "portada" | "seccion";

export interface ImagenPropuesta {
  /** Ruta propia, servida desde public/. */
  src: string;
  /** Foto actual de Selecta mientras llega la propia. */
  respaldo: string;
  /** Texto alternativo (vacío si es decorativa). */
  alt: string;
}

const RESPALDO_PORTADA = "https://storage.googleapis.com/cluvi/Selecta-Eventos/image1_selecta.png";
const RESPALDO_SECCION = "https://storage.googleapis.com/cluvi/Selecta-Eventos/image2_selecta.png";

export function rutaImagenPropuesta(plantilla: Plantilla, seccion: SeccionImagen): string {
  return `/propuestas/${plantilla}/${seccion}.jpg`;
}

function imagenes(plantilla: Plantilla, altPortada: string, altSeccion: string): Record<SeccionImagen, ImagenPropuesta> {
  return {
    portada: { src: rutaImagenPropuesta(plantilla, "portada"), respaldo: RESPALDO_PORTADA, alt: altPortada },
    seccion: { src: rutaImagenPropuesta(plantilla, "seccion"), respaldo: RESPALDO_SECCION, alt: altSeccion },
  };
}

export const IMAGENES_PROPUESTA: Record<Plantilla, Record<SeccionImagen, ImagenPropuesta>> = {
  togo: imagenes("togo", "Caja de Selecta To Go lista para entregar", "Productos empacados de Selecta To Go"),
  boda: imagenes("boda", "Mesa de boda servida", "Detalle de la mesa y la vajilla"),
  corporativo: imagenes("corporativo", "Montaje de un evento corporativo", "Estación de servicio para un evento de empresa"),
  social: imagenes("social", "Celebración con invitados", "Ambiente de una celebración"),
  coctel: imagenes("coctel", "Barra de cóctel", "Pasabocas servidos"),
};

/** Cuántas fotos hay en el banco de cada plantilla (opciones/1.jpg … n.jpg). */
export const FOTOS_POR_PLANTILLA: Record<Plantilla, number> = {
  boda: 15,
  corporativo: 15,
  social: 15,
  coctel: 15,
  togo: 10,
};

export interface FotoBanco {
  src: string;
  /** Miniatura de 360 px para elegir (opciones/mini/<n>.jpg). */
  mini: string;
  plantilla: Plantilla;
}

/** Todas las fotos del banco, agrupadas por plantilla. */
export function bancoDeFotos(): Record<Plantilla, FotoBanco[]> {
  const out = {} as Record<Plantilla, FotoBanco[]>;
  (Object.keys(FOTOS_POR_PLANTILLA) as Plantilla[]).forEach((plantilla) => {
    out[plantilla] = Array.from({ length: FOTOS_POR_PLANTILLA[plantilla] }, (_, i) => ({
      src: `/propuestas/${plantilla}/opciones/${i + 1}.jpg`,
      mini: `/propuestas/${plantilla}/opciones/mini/${i + 1}.jpg`,
      plantilla,
    }));
  });
  return out;
}

/** Una foto elegida es válida solo si es del banco propio (nunca una URL externa). */
export function esFotoDelBanco(v: unknown): v is string {
  return typeof v === "string" && /^\/propuestas\/[a-z]+\/(opciones\/\d+|portada|seccion)\.jpg$/.test(v);
}

/**
 * Fuentes en orden de preferencia: la elegida para la cotización (si hay), la de la
 * plantilla y luego el respaldo.
 */
export function fuentesImagen(plantilla: Plantilla, seccion: SeccionImagen, elegida?: string | null): string[] {
  const img = IMAGENES_PROPUESTA[plantilla][seccion];
  const base = [img.src, img.respaldo];
  return esFotoDelBanco(elegida) && elegida !== img.src ? [elegida, ...base] : base;
}

/** La foto elegida de la cotización para esa sección. */
export function fotoElegida(
  cotizacion: { imagen_portada?: string | null; imagen_seccion?: string | null },
  seccion: SeccionImagen
): string | null {
  return (seccion === "portada" ? cotizacion.imagen_portada : cotizacion.imagen_seccion) ?? null;
}

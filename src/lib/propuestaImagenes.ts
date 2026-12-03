/**
 * Banco de imágenes de la propuesta pública: un solo registro por plantilla y
 * sección. Las imágenes propias van en `public/propuestas/<plantilla>/` con
 * estos nombres; mientras no existan se usan las fotos actuales de Selecta de
 * respaldo y, si tampoco cargan, la diagramación queda con un degradado
 * (ver `FotoPropuesta`). Para cambiar una foto basta reemplazar el archivo.
 * Las fotos actuales (2026-12-03) son generadas con IA según el manual de marca 2026; hay
 * 5 opciones por plantilla en `public/propuestas/<plantilla>/opciones/` para intercambiar.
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
  boda: imagenes("boda", "Mesa de boda servida", "Detalle de la mesa y la vajilla"),
  corporativo: imagenes("corporativo", "Montaje de un evento corporativo", "Estación de servicio para un evento de empresa"),
  social: imagenes("social", "Celebración con invitados", "Ambiente de una celebración"),
  coctel: imagenes("coctel", "Barra de cóctel", "Pasabocas servidos"),
};

/** Fuentes en orden de preferencia: la propia y luego el respaldo. */
export function fuentesImagen(plantilla: Plantilla, seccion: SeccionImagen): string[] {
  const img = IMAGENES_PROPUESTA[plantilla][seccion];
  return [img.src, img.respaldo];
}

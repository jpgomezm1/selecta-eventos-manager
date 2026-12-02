/** Fotos tomadas en el celular: se achican antes de subir (la señal en un evento suele ser mala). */

export const LADO_MAXIMO = 1600;
const PESO_ALTO = 3_500_000;

/** Tamaño final: el lado mayor queda en `max` como mucho, sin agrandar fotos pequeñas. */
export function dimensionesObjetivo(ancho: number, alto: number, max = LADO_MAXIMO): { ancho: number; alto: number } {
  const f = Math.min(1, max / Math.max(ancho, alto, 1));
  return { ancho: Math.round(ancho * f), alto: Math.round(alto * f) };
}

/** Calidad JPEG según el peso que dio la primera pasada. */
export const calidadSegunPeso = (bytes: number) => (bytes > PESO_ALTO ? 0.6 : 0.8);

/** Achica una foto a JPEG. Si el navegador no puede (o no es imagen), devuelve el archivo tal cual. */
export async function comprimirFoto(archivo: File): Promise<Blob> {
  if (!archivo.type.startsWith("image/") || typeof createImageBitmap === "undefined") return archivo;
  try {
    const bmp = await createImageBitmap(archivo);
    const { ancho, alto } = dimensionesObjetivo(bmp.width, bmp.height);
    const lienzo = document.createElement("canvas");
    lienzo.width = ancho;
    lienzo.height = alto;
    lienzo.getContext("2d")?.drawImage(bmp, 0, 0, ancho, alto);
    const aJpeg = (q: number) => new Promise<Blob | null>((r) => lienzo.toBlob(r, "image/jpeg", q));
    const primera = await aJpeg(0.8);
    if (!primera) return archivo;
    const final = calidadSegunPeso(primera.size) < 0.8 ? (await aJpeg(0.6)) ?? primera : primera;
    return final.size < archivo.size ? final : archivo;
  } catch {
    return archivo;
  }
}

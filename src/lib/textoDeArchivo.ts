/**
 * Texto de un archivo de transcript: .txt, .md, .vtt, .srt (texto plano) y .docx (Word). Para .docx se lee el
 * zip a mano con DecompressionStream (nativo del navegador), sin dependencias nuevas.
 */

/** Quita marcas de tiempo y números de bloque de subtítulos (.vtt/.srt) para dejar solo lo hablado. */
export function limpiarSubtitulos(texto: string): string {
  return texto
    .split(/\r?\n/)
    .filter((l) => l.trim() !== "WEBVTT" && !/^\d+$/.test(l.trim()) && !/-->/.test(l))
    .join("\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

/** Texto plano de document.xml de Word: un salto por párrafo, tabulaciones y saltos de línea respetados. */
export function textoDeDocumentXml(xml: string): string {
  return xml
    .replace(/<w:tab\/>/g, "\t")
    .replace(/<w:br[^>]*\/>/g, "\n")
    .replace(/<\/w:p>/g, "\n")
    .replace(/<[^>]+>/g, "")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&amp;/g, "&")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

async function inflar(datos: Uint8Array): Promise<Uint8Array> {
  const flujo = new Blob([datos]).stream().pipeThrough(new DecompressionStream("deflate-raw"));
  return new Uint8Array(await new Response(flujo).arrayBuffer());
}

/** Busca un archivo dentro de un zip (directorio central) y devuelve su contenido descomprimido. */
export async function leerDeZip(zip: Uint8Array, nombre: string): Promise<Uint8Array | null> {
  const v = new DataView(zip.buffer, zip.byteOffset, zip.byteLength);
  // Fin del directorio central: firma 0x06054b50, buscada desde el final.
  let fin = -1;
  for (let i = zip.length - 22; i >= Math.max(0, zip.length - 65557); i--) {
    if (v.getUint32(i, true) === 0x06054b50) {
      fin = i;
      break;
    }
  }
  if (fin < 0) return null;
  const total = v.getUint16(fin + 10, true);
  let p = v.getUint32(fin + 16, true);
  const dec = new TextDecoder();
  for (let n = 0; n < total; n++) {
    if (v.getUint32(p, true) !== 0x02014b50) return null;
    const metodo = v.getUint16(p + 10, true);
    const comprimido = v.getUint32(p + 20, true);
    const largoNombre = v.getUint16(p + 28, true);
    const largoExtra = v.getUint16(p + 30, true);
    const largoComentario = v.getUint16(p + 32, true);
    const local = v.getUint32(p + 42, true);
    const este = dec.decode(zip.subarray(p + 46, p + 46 + largoNombre));
    if (este === nombre) {
      const inicio = local + 30 + v.getUint16(local + 26, true) + v.getUint16(local + 28, true);
      const datos = zip.subarray(inicio, inicio + comprimido);
      if (metodo === 0) return datos;
      if (metodo === 8) return inflar(datos);
      return null;
    }
    p += 46 + largoNombre + largoExtra + largoComentario;
  }
  return null;
}

export async function textoDeArchivo(archivo: File): Promise<string> {
  const nombre = archivo.name.toLowerCase();
  if (nombre.endsWith(".docx")) {
    const doc = await leerDeZip(new Uint8Array(await archivo.arrayBuffer()), "word/document.xml");
    if (!doc) throw new Error("No se pudo leer el archivo de Word.");
    return textoDeDocumentXml(new TextDecoder().decode(doc));
  }
  if (nombre.endsWith(".doc") || nombre.endsWith(".pdf")) {
    throw new Error("Ese formato no se puede leer aquí: guárdalo como .docx o .txt, o pega el texto.");
  }
  const texto = await archivo.text();
  return nombre.endsWith(".vtt") || nombre.endsWith(".srt") ? limpiarSubtitulos(texto) : texto.trim();
}

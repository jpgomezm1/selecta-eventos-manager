import { describe, expect, it } from "vitest";
import { deflateRawSync } from "node:zlib";
import { leerDeZip, limpiarSubtitulos, textoDeDocumentXml } from "./textoDeArchivo";

/** Zip mínimo de un archivo comprimido con deflate (como lo guarda Word). */
function zipDe(nombre: string, contenido: string): Uint8Array {
  const n = new TextEncoder().encode(nombre);
  const datos = new Uint8Array(deflateRawSync(Buffer.from(contenido)));
  const local = new Uint8Array(30 + n.length + datos.length);
  const lv = new DataView(local.buffer);
  lv.setUint32(0, 0x04034b50, true);
  lv.setUint16(8, 8, true);
  lv.setUint32(18, datos.length, true);
  lv.setUint16(26, n.length, true);
  local.set(n, 30);
  local.set(datos, 30 + n.length);
  const central = new Uint8Array(46 + n.length);
  const cv = new DataView(central.buffer);
  cv.setUint32(0, 0x02014b50, true);
  cv.setUint16(10, 8, true);
  cv.setUint32(20, datos.length, true);
  cv.setUint16(28, n.length, true);
  cv.setUint32(42, 0, true);
  central.set(n, 46);
  const fin = new Uint8Array(22);
  const fv = new DataView(fin.buffer);
  fv.setUint32(0, 0x06054b50, true);
  fv.setUint16(10, 1, true);
  fv.setUint32(12, central.length, true);
  fv.setUint32(16, local.length, true);
  const zip = new Uint8Array(local.length + central.length + fin.length);
  zip.set(local, 0);
  zip.set(central, local.length);
  zip.set(fin, local.length + central.length);
  return zip;
}

describe("texto de los archivos de transcript", () => {
  it("lee el texto de un .docx (zip con document.xml)", async () => {
    const xml = '<w:document><w:body><w:p><w:r><w:t>Hola Laura</w:t></w:r></w:p><w:p><w:r><w:t>Son 120 invitados &amp; barra</w:t></w:r></w:p></w:body></w:document>';
    const doc = await leerDeZip(zipDe("word/document.xml", xml), "word/document.xml");
    expect(doc).not.toBeNull();
    expect(textoDeDocumentXml(new TextDecoder().decode(doc!))).toBe("Hola Laura\nSon 120 invitados & barra");
  });

  it("quita tiempos y números de los subtítulos", () => {
    const vtt = "WEBVTT\n\n1\n00:00:01.000 --> 00:00:04.000\nQueremos salmón\n\n2\n00:00:05.000 --> 00:00:07.000\nY sin gluten";
    expect(limpiarSubtitulos(vtt)).toBe("Queremos salmón\n\nY sin gluten");
  });
});

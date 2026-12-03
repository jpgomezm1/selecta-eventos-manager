import type { jsPDF } from "jspdf";

/**
 * Tipografía de marca (Elms Sans, OFL) dentro de los PDF de jsPDF. jsPDF solo trae Helvetica/Times,
 * así que se registran los TTF servidos desde /fonts. Si no cargan (sin red, pruebas), se queda en
 * Helvetica y el PDF sale igual.
 */
const FAMILIA = "ElmsSans";
const ARCHIVOS: Record<"normal" | "bold" | "italic" | "bolditalic", string> = {
  normal: "ElmsSans-Regular.ttf",
  bold: "ElmsSans-Bold.ttf",
  italic: "ElmsSans-Italic.ttf",
  bolditalic: "ElmsSans-Italic.ttf",
};

let cache: Promise<Record<string, string> | null> | null = null;

function aBase64(buf: ArrayBuffer): string {
  const bytes = new Uint8Array(buf);
  let bin = "";
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(bin);
}

async function cargar(): Promise<Record<string, string> | null> {
  if (typeof fetch === "undefined" || typeof btoa === "undefined") return null;
  const unicos = [...new Set(Object.values(ARCHIVOS))];
  const datos = await Promise.all(
    unicos.map(async (f) => {
      const r = await fetch(`/fonts/${f}`);
      if (!r.ok) throw new Error(f);
      return [f, aBase64(await r.arrayBuffer())] as const;
    })
  );
  return Object.fromEntries(datos);
}

/** Registra Elms Sans en el PDF y devuelve el nombre de familia a usar en `setFont` ("helvetica" si falla). */
export async function usarFuenteMarca(pdf: jsPDF): Promise<string> {
  try {
    cache ??= cargar().catch(() => null);
    const datos = await cache;
    if (!datos) {
      cache = null;
      return "helvetica";
    }
    for (const [estilo, archivo] of Object.entries(ARCHIVOS)) {
      pdf.addFileToVFS(archivo, datos[archivo]);
      pdf.addFont(archivo, FAMILIA, estilo);
    }
    pdf.setFont(FAMILIA, "normal");
    return FAMILIA;
  } catch {
    return "helvetica";
  }
}

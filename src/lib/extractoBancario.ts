/**
 * Lectura del extracto bancario para la conciliación.
 *
 * Bancolombia (descarga "CSV" de movimientos de la sucursal virtual empresas), sin encabezado y
 * separado por coma y espacio:
 *   cuenta, oficina, (vacío), fecha AAAAMMDD, (vacío), valor con signo, código de transacción, descripción, 0
 * La descripción viene recortada a ~30 caracteres y sin referencia: el cruce es por valor, fecha y nombre.
 */

export interface MovimientoExtracto {
  fecha: string; // yyyy-MM-dd
  valor: number; // + entra, − sale
  codigo: string | null;
  descripcion: string;
  oficina: string | null;
}

export interface ExtractoLeido {
  banco: "Bancolombia";
  cuenta: string | null;
  movimientos: MovimientoExtracto[];
  /** Filas que no se pudieron leer (número de línea, desde 1). */
  descartadas: number[];
}

const FECHA = /^(\d{4})(\d{2})(\d{2})$/;

/** Separa una línea CSV respetando comillas (por si el banco llega a citar la descripción). */
function campos(linea: string): string[] {
  const out: string[] = [];
  let actual = "";
  let comillas = false;
  for (let i = 0; i < linea.length; i++) {
    const ch = linea[i];
    if (ch === '"') {
      if (comillas && linea[i + 1] === '"') {
        actual += '"';
        i++;
      } else comillas = !comillas;
    } else if (ch === "," && !comillas) {
      out.push(actual.trim());
      actual = "";
    } else actual += ch;
  }
  out.push(actual.trim());
  return out;
}

export function leerExtractoBancolombia(texto: string): ExtractoLeido {
  const movimientos: MovimientoExtracto[] = [];
  const descartadas: number[] = [];
  let cuenta: string | null = null;
  const lineas = texto.replace(/^\uFEFF/, "").split(/\r?\n/);
  lineas.forEach((linea, i) => {
    if (!linea.trim()) return;
    const c = campos(linea);
    const f = FECHA.exec(c[3] ?? "");
    const valor = Number((c[5] ?? "").replace(/\s/g, ""));
    if (c.length < 8 || !f || !Number.isFinite(valor) || (c[5] ?? "") === "") {
      descartadas.push(i + 1);
      return;
    }
    cuenta = cuenta ?? (c[0] || null);
    movimientos.push({
      fecha: `${f[1]}-${f[2]}-${f[3]}`,
      valor,
      codigo: c[6] || null,
      descripcion: (c[7] ?? "").replace(/\s+/g, " ").trim(),
      oficina: c[1] || null,
    });
  });
  return { banco: "Bancolombia", cuenta, movimientos, descartadas };
}

/** Rango de fechas del extracto (para cargar las sugerencias del mismo período). */
export function rangoExtracto(movs: MovimientoExtracto[]): [string, string] | null {
  if (movs.length === 0) return null;
  const fechas = movs.map((m) => m.fecha).sort();
  return [fechas[0], fechas[fechas.length - 1]];
}

/** Cuenta normalizada para comparar con la registrada (solo dígitos). */
export const soloDigitos = (s: string | null | undefined) => (s ?? "").replace(/\D/g, "");

/** Texto del archivo que baja el banco: el CSV suelto o el .zip que lo trae (Bancolombia entrega zip). */
export async function textoDelArchivo(archivo: File): Promise<string> {
  const bytes = new Uint8Array(await archivo.arrayBuffer());
  const esZip = bytes[0] === 0x50 && bytes[1] === 0x4b;
  let csv = bytes;
  if (esZip) {
    const { unzipSync } = await import("fflate");
    const dentro = Object.entries(unzipSync(bytes)).filter(([n]) => /\.(csv|txt)$/i.test(n));
    if (dentro.length === 0) throw new Error("El .zip no trae un archivo CSV.");
    csv = dentro[0][1];
  }
  // El banco exporta en Windows-1252 (tildes y Ñ); si llegara en UTF-8 válido, se respeta.
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(csv);
  } catch {
    return new TextDecoder("windows-1252").decode(csv);
  }
}

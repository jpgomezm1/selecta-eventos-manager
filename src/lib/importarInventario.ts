/**
 * Importador del inventario de bodega (F1.3.2): convierte las filas leídas del
 * Excel (encabezado → valor) en filas para fn_importar_inventario. Es tolerante
 * con los encabezados (tildes, mayúsculas, sinónimos) y con los números escritos
 * con coma decimal, y devuelve los errores por fila en vez de fallar entero.
 */
import { TIPOS_BODEGA, type TipoBodega } from "@/types/menaje";

export interface FilaInventario {
  nombre: string;
  tipo_bodega: TipoBodega;
  categoria: string;
  unidad: string;
  stock_total: number;
  precio_alquiler: number | null;
  costo_reposicion: number | null;
  embalaje_nombre: string | null;
  unidades_por_embalaje: number | null;
  volumen_embalaje_m3: number | null;
  peso_embalaje_kg: number | null;
  ubicacion_bodega: string | null;
  dias_lavado: number | null;
}

/** Encabezados de la plantilla, en orden. */
export const COLUMNAS_PLANTILLA = [
  "Nombre",
  "Tipo",
  "Subcategoría",
  "Unidad",
  "Cantidad total",
  "Precio alquiler",
  "Costo reposición",
  "Embalaje",
  "Unidades por embalaje",
  "Volumen embalaje m3",
  "Peso embalaje kg",
  "Ubicación",
  "Días de lavado",
] as const;

export const EJEMPLO_PLANTILLA: Record<(typeof COLUMNAS_PLANTILLA)[number], string | number> = {
  Nombre: "Copa de vino tinto",
  Tipo: "Menaje",
  Subcategoría: "Cristalería",
  Unidad: "unidad",
  "Cantidad total": 480,
  "Precio alquiler": 1800,
  "Costo reposición": 9500,
  Embalaje: "canasta",
  "Unidades por embalaje": 25,
  "Volumen embalaje m3": 0.06,
  "Peso embalaje kg": 9,
  Ubicación: "Estante B3",
  "Días de lavado": "",
};

export function normalizar(s: unknown): string {
  return String(s ?? "")
    .trim()
    .toLowerCase()
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/\s+/g, " ");
}

const CAMPOS: Record<keyof FilaInventario, string[]> = {
  nombre: ["nombre", "elemento", "articulo", "item"],
  tipo_bodega: ["tipo"],
  categoria: ["subcategoria", "categoria"],
  unidad: ["unidad"],
  stock_total: ["cantidad total", "cantidad", "stock", "stock total", "existencias"],
  precio_alquiler: ["precio alquiler", "alquiler", "precio"],
  costo_reposicion: ["costo reposicion", "reposicion", "costo de reposicion"],
  embalaje_nombre: ["embalaje"],
  unidades_por_embalaje: ["unidades por embalaje", "unidades x embalaje"],
  volumen_embalaje_m3: ["volumen embalaje m3", "volumen m3", "volumen"],
  peso_embalaje_kg: ["peso embalaje kg", "peso kg", "peso"],
  ubicacion_bodega: ["ubicacion", "ubicacion bodega"],
  dias_lavado: ["dias de lavado", "dias lavado", "lavado"],
};

function valor(fila: Record<string, unknown>, campo: keyof FilaInventario): unknown {
  const claves = Object.keys(fila);
  for (const sin of CAMPOS[campo]) {
    const k = claves.find((c) => normalizar(c) === sin);
    if (k !== undefined) return fila[k];
  }
  return undefined;
}

/** Número tolerante: "1.800" → 1800, "0,06" → 0.06, "$ 9.500" → 9500. Vacío → null. */
export function numero(v: unknown): number | null {
  if (v === null || v === undefined || v === "") return null;
  if (typeof v === "number") return Number.isFinite(v) ? v : NaN;
  let s = String(v).replace(/[$\s]/g, "");
  if (s === "") return null;
  if (s.includes(",")) s = s.replace(/\./g, "").replace(",", ".");
  else if (/^\d{1,3}(\.\d{3})+$/.test(s)) s = s.replace(/\./g, "");
  const n = Number(s);
  return Number.isFinite(n) ? n : NaN;
}

function tipo(v: unknown): TipoBodega | null {
  const n = normalizar(v);
  if (!n) return "menaje";
  const t = TIPOS_BODEGA.find((x) => normalizar(x.label) === n || x.value === n.replace(/ /g, "_"));
  return t?.value ?? null;
}

const texto = (v: unknown) => {
  const s = String(v ?? "").trim();
  return s === "" ? null : s;
};

export function leerFilasInventario(filas: Array<Record<string, unknown>>): {
  validas: FilaInventario[];
  errores: Array<{ fila: number; mensaje: string }>;
} {
  const validas: FilaInventario[] = [];
  const errores: Array<{ fila: number; mensaje: string }> = [];
  const vistos = new Set<string>();

  filas.forEach((f, i) => {
    const n = i + 2; // fila 1 = encabezados
    const nombre = texto(valor(f, "nombre"));
    const resto = Object.values(f).some((v) => String(v ?? "").trim() !== "");
    if (!nombre) {
      if (resto) errores.push({ fila: n, mensaje: "Falta el nombre" });
      return;
    }
    if (vistos.has(normalizar(nombre))) {
      errores.push({ fila: n, mensaje: `"${nombre}" está repetido en el archivo` });
      return;
    }
    const t = tipo(valor(f, "tipo_bodega"));
    if (!t) {
      errores.push({ fila: n, mensaje: `Tipo desconocido: usa ${TIPOS_BODEGA.map((x) => x.label).join(", ")}` });
      return;
    }
    const nums = {
      stock_total: numero(valor(f, "stock_total")),
      precio_alquiler: numero(valor(f, "precio_alquiler")),
      costo_reposicion: numero(valor(f, "costo_reposicion")),
      unidades_por_embalaje: numero(valor(f, "unidades_por_embalaje")),
      volumen_embalaje_m3: numero(valor(f, "volumen_embalaje_m3")),
      peso_embalaje_kg: numero(valor(f, "peso_embalaje_kg")),
      dias_lavado: numero(valor(f, "dias_lavado")),
    };
    const malo = Object.entries(nums).find(([, v]) => v !== null && (Number.isNaN(v) || v < 0));
    if (malo) {
      errores.push({ fila: n, mensaje: `"${nombre}": el valor de ${malo[0].replace(/_/g, " ")} no es un número válido` });
      return;
    }
    if (nums.stock_total === null || !Number.isInteger(nums.stock_total)) {
      errores.push({ fila: n, mensaje: `"${nombre}": la cantidad total tiene que ser un número entero` });
      return;
    }
    if (nums.unidades_por_embalaje !== null && (!Number.isInteger(nums.unidades_por_embalaje) || nums.unidades_por_embalaje === 0)) {
      errores.push({ fila: n, mensaje: `"${nombre}": las unidades por embalaje tienen que ser un entero mayor que cero` });
      return;
    }
    vistos.add(normalizar(nombre));
    validas.push({
      nombre,
      tipo_bodega: t,
      categoria: texto(valor(f, "categoria")) ?? TIPOS_BODEGA.find((x) => x.value === t)!.label,
      unidad: texto(valor(f, "unidad")) ?? "unidad",
      stock_total: nums.stock_total,
      precio_alquiler: nums.precio_alquiler,
      costo_reposicion: nums.costo_reposicion,
      embalaje_nombre: texto(valor(f, "embalaje_nombre")),
      unidades_por_embalaje: nums.unidades_por_embalaje,
      volumen_embalaje_m3: nums.volumen_embalaje_m3,
      peso_embalaje_kg: nums.peso_embalaje_kg,
      ubicacion_bodega: texto(valor(f, "ubicacion_bodega")),
      dias_lavado: nums.dias_lavado === null ? null : Math.round(nums.dias_lavado),
    });
  });
  return { validas, errores };
}

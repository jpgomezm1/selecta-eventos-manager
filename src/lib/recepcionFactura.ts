/**
 * Cruce de la factura leída con IA contra el pedido que se está recibiendo.
 * La recepción arranca vacía: nada entra como "llegó" hasta que lo diga la factura o la
 * persona. Cada renglón queda marcado para que bodega solo valide.
 */
import { factorUnidad } from "./pedidoCompra";

export type EstadoRenglon =
  /** Llegó lo que faltaba (±2 %). */
  | "coincide"
  /** Viene en la factura, pero con otra cantidad. */
  | "distinta"
  /** Viene en la factura con una unidad que no se puede convertir: hay que revisarla. */
  | "unidad"
  /** No viene en la factura. */
  | "no_viene"
  /** Sin leer factura todavía. */
  | "sin_leer";

export interface ItemFactura {
  nombre_factura: string;
  cantidad: number;
  unidad: string;
  costo_total: number;
  ingrediente_id: string | null;
}

export interface RenglonPedido {
  ingrediente_id: string;
  unidad: string | null;
  /** Lo que falta por llegar, en la unidad del insumo. */
  pendiente: number;
}

export interface CruceRenglon {
  estado: EstadoRenglon;
  /** Cantidad en la unidad del insumo (null si no se pudo convertir o no viene). */
  cantidad: number | null;
  costo: number | null;
  /** Cómo lo escribió el proveedor, para mostrarlo al validar. */
  comoViene: string | null;
}

export interface CruceFactura {
  renglones: Map<string, CruceRenglon>;
  /** Lo que trae la factura y no está en el pedido. */
  extras: ItemFactura[];
}

const TOLERANCIA = 0.02;

export function cruzarFactura(pedido: RenglonPedido[], items: ItemFactura[]): CruceFactura {
  const delPedido = new Set(pedido.map((p) => p.ingrediente_id));
  const extras = items.filter((i) => !i.ingrediente_id || !delPedido.has(i.ingrediente_id));
  const renglones = new Map<string, CruceRenglon>();

  for (const p of pedido) {
    const suyos = items.filter((i) => i.ingrediente_id === p.ingrediente_id);
    if (suyos.length === 0) {
      renglones.set(p.ingrediente_id, { estado: "no_viene", cantidad: null, costo: null, comoViene: null });
      continue;
    }
    let cantidad: number | null = 0;
    for (const s of suyos) {
      const f = factorUnidad(s.unidad, p.unidad);
      if (f == null || cantidad == null) cantidad = null;
      else cantidad += s.cantidad * f;
    }
    const costo = suyos.reduce((a, s) => a + (Number(s.costo_total) || 0), 0);
    const comoViene = suyos.map((s) => `${s.nombre_factura}: ${s.cantidad} ${s.unidad}`).join(" + ");
    if (cantidad == null) {
      renglones.set(p.ingrediente_id, { estado: "unidad", cantidad: null, costo, comoViene });
      continue;
    }
    const cant = Math.round(cantidad * 1000) / 1000;
    const coincide = p.pendiente > 0 && Math.abs(cant - p.pendiente) <= p.pendiente * TOLERANCIA;
    renglones.set(p.ingrediente_id, { estado: coincide ? "coincide" : "distinta", cantidad: cant, costo, comoViene });
  }
  return { renglones, extras };
}

/** Texto para las notas de la recepción con lo que vino de más. */
export function notaExtras(extras: ItemFactura[]): string | null {
  if (extras.length === 0) return null;
  return "En la factura y no en el pedido: " + extras.map((e) => `${e.nombre_factura} (${e.cantidad} ${e.unidad})`).join("; ") + ".";
}

/** Unidad UBL de la factura electrónica en palabras. */
const UNIDAD_UBL: Record<string, string> = {
  KGM: "kg", "58": "kg", KG: "kg", GRM: "g", LBR: "lb", LTR: "L", LT: "L", MLT: "ml", NIU: "und", "94": "und", EA: "und", H87: "und", UN: "und", C62: "und",
};
export const unidadUbl = (u: string | null) => (u ? UNIDAD_UBL[u.toUpperCase()] ?? u : "und");

/** Línea de una factura que llegó al Gmail de compras (fn_facturas_correo_pedido). */
export interface LineaCorreo {
  ingrediente_id: string | null;
  descripcion: string | null;
  cantidad_factura: number | null;
  unidad_factura: string | null;
  /** Ya en la unidad del insumo (cantidad × factor aprendido); null si no está asociada. */
  cantidad: number | null;
  costo_total: number;
}

/**
 * Convierte las líneas de la factura del correo al formato del cruce. Las asociadas ya vienen
 * en la unidad del insumo, así que entran con la unidad del renglón del pedido.
 */
export function itemsDesdeCorreo(lineas: LineaCorreo[], unidadDe: (ingredienteId: string) => string | null | undefined): ItemFactura[] {
  return lineas.map((l) => {
    const comoViene = `${l.descripcion ?? "Sin descripción"}`;
    const unidadPedido = l.ingrediente_id ? unidadDe(l.ingrediente_id) : undefined;
    if (l.ingrediente_id && l.cantidad != null && unidadPedido !== undefined) {
      return {
        nombre_factura: `${comoViene} (${Number(l.cantidad_factura ?? 0)} ${unidadUbl(l.unidad_factura)})`,
        cantidad: Number(l.cantidad),
        unidad: unidadPedido ?? "und",
        costo_total: Number(l.costo_total) || 0,
        ingrediente_id: l.ingrediente_id,
      };
    }
    return {
      nombre_factura: comoViene,
      cantidad: Number(l.cantidad_factura ?? 0),
      unidad: unidadUbl(l.unidad_factura),
      costo_total: Number(l.costo_total) || 0,
      ingrediente_id: l.ingrediente_id,
    };
  });
}

/**
 * Recorrido #36 · el número que trae el documento del proveedor ("FE 1234", "fe-0001234") contra el de la
 * factura electrónica del correo. Iguales sin espacios, guiones ni ceros a la izquierda del consecutivo.
 */
export function mismoNumeroDocumento(a: string | null | undefined, b: string | null | undefined): boolean {
  const norm = (s: string) => {
    const t = s.toUpperCase().replace(/[^A-Z0-9]/g, "");
    const m = t.match(/^([A-Z]*)0*(\d+)$/);
    return m ? { pref: m[1], num: m[2] } : { pref: "", num: t };
  };
  if (!a?.trim() || !b?.trim()) return false;
  const x = norm(a);
  const y = norm(b);
  return x.num === y.num && (x.pref === y.pref || !x.pref || !y.pref);
}

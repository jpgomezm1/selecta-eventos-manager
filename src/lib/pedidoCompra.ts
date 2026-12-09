/** Pedido por proveedor (F2.2.5): texto listo para WhatsApp o correo. Lógica pura. */
import { format, parseISO } from "date-fns";
import { es } from "date-fns/locale";
import { formatCantidad } from "./formato";

export interface ItemPedidoTexto {
  insumo: string;
  unidad: string | null;
  paquetes: number | null;
  presentacion_cantidad: number | null;
  presentacion_unidad: string | null;
  cantidad_pedida: number;
}

export interface PedidoTexto {
  numero: string;
  proveedor: string;
  contacto: string | null;
  fecha_requerida: string | null;
  items: ItemPedidoTexto[];
  notas?: string | null;
}

const num = (n: number) => (Number.isInteger(n) ? String(n) : n.toFixed(2).replace(/\.?0+$/, "").replace(".", ","));

/** "3 × Margarina (250 gr)" o "1,5 kg de Tomate" cuando se compra a granel. */
export function lineaPedido(i: ItemPedidoTexto): string {
  if (i.paquetes != null && i.presentacion_cantidad != null) {
    return `${num(i.paquetes)} × ${i.insumo} (${num(i.presentacion_cantidad)} ${i.presentacion_unidad ?? ""})`.replace(/\s+\)/, ")");
  }
  const u = i.unidad ?? "";
  // A granel en gramos o mililitros: se expresa en kilos o litros cuando pasa de 1.000.
  // Recorrido #29 · redondeado hacia arriba a la décima: 2.533,33 ml se piden como 2,6 lt.
  const decima = (n: number) => Math.ceil(n / 100 - 1e-9) / 10;
  if ((u === "gr" || u === "g") && i.cantidad_pedida >= 1000) return `${num(decima(i.cantidad_pedida))} kg de ${i.insumo}`;
  if (u === "ml" && i.cantidad_pedida >= 1000) return `${num(decima(i.cantidad_pedida))} lt de ${i.insumo}`;
  return `${formatCantidad(i.cantidad_pedida, u)} ${u} de ${i.insumo}`.replace(/\s+/g, " ");
}

export function textoPedido(p: PedidoTexto): string {
  const saludo = p.contacto ? `Hola ${p.contacto.trim().split(/\s+/)[0]}` : "Hola";
  const para = p.fecha_requerida ? ` para el ${format(parseISO(p.fecha_requerida), "EEEE d 'de' MMMM", { locale: es })}` : "";
  return [
    `${saludo}, de Selecta. Este es nuestro pedido ${p.numero}${para}:`,
    "",
    ...p.items.map((i) => `• ${lineaPedido(i)}`),
    ...(p.notas ? ["", p.notas] : []),
    "",
    "¿Nos confirmas disponibilidad y el valor, por favor? Gracias.",
  ].join("\n");
}

export function enlaceCorreo(correo: string, p: PedidoTexto): string {
  return `mailto:${correo}?subject=${encodeURIComponent(`Pedido ${p.numero} · Selecta`)}&body=${encodeURIComponent(textoPedido(p))}`;
}

/** Factor para pasar una cantidad de `desde` a `hacia` (kg↔gr, lt↔ml); 1 si son iguales; null si no se puede. */
export function factorUnidad(desde: string | null | undefined, hacia: string | null | undefined): number | null {
  const a = (desde ?? "").toLowerCase().trim();
  const b = (hacia ?? "").toLowerCase().trim();
  if (a === b) return 1;
  const peso: Record<string, number> = { g: 1, gr: 1, grs: 1, kg: 1000, lb: 453.6 };
  const vol: Record<string, number> = { ml: 1, lt: 1000, l: 1000 };
  if (a in peso && b in peso) return peso[a] / peso[b];
  if (a in vol && b in vol) return vol[a] / vol[b];
  return null;
}

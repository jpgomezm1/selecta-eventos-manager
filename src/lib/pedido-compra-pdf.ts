import jsPDF from "jspdf";
import type { PedidoCompra } from "@/integrations/supabase/apiCompras";
import { formatCantidad, formatCOP, formatFecha } from "@/lib/formato";
import { usarFuenteMarca } from "@/lib/pdfMarca";

/**
 * Orden de compra en PDF de un pedido por proveedor (módulo de Compras). Consolida los insumos de
 * varios eventos; se descarga o se comparte junto con el mensaje de WhatsApp o correo.
 * Mismo estilo que los demás PDF de Selecta (jsPDF dibujado a mano, logo opcional).
 */
const OLIVA: [number, number, number] = [61, 12, 40];
const GRIS: [number, number, number] = [112, 92, 102];
const BORDE: [number, number, number] = [230, 219, 196];
const FILA: [number, number, number] = [248, 240, 220];

async function logo(): Promise<string | null> {
  try {
    const r = await fetch("/marca/logo-beige.png");
    if (!r.ok) return null;
    const b = await r.blob();
    return await new Promise((ok) => {
      const fr = new FileReader();
      fr.onload = () => ok(fr.result as string);
      fr.readAsDataURL(b);
    });
  } catch {
    return null;
  }
}

/** Cantidad a pedir como se le dice al proveedor: "3 bultos de 25 kg (75 kg)" o "12 kg". */
export function cantidadPedido(i: PedidoCompra["items"][number]): string {
  const unidad = i.unidad ?? "";
  if (i.paquetes && i.presentacion_cantidad) {
    const pres = `${i.presentacion_cantidad.toLocaleString("es-CO")} ${i.presentacion_unidad ?? unidad}`.trim();
    return `${i.paquetes} × ${pres} (${formatCantidad(i.cantidad_pedida, unidad)} ${unidad})`.trim();
  }
  return `${formatCantidad(i.cantidad_pedida, unidad)} ${unidad}`.trim();
}

export async function generarPedidoCompraPDF(p: PedidoCompra, empresa = "Selecta Eventos"): Promise<void> {
  const pdf = new jsPDF("p", "mm", "a4");
  await usarFuenteMarca(pdf);
  const W = pdf.internal.pageSize.getWidth();
  const H = pdf.internal.pageSize.getHeight();
  const img = await logo();

  pdf.setFillColor(...OLIVA);
  pdf.rect(0, 0, W, 34, "F");
  if (img) {
    try {
      pdf.addImage(img, "PNG", 15, 13.3, 34, 7.3, undefined, "FAST");
    } catch {
      /* logo ilegible */
    }
  }
  pdf.setTextColor(255, 255, 255);
  pdf.setFontSize(15);
  pdf.text("Orden de compra", img ? 56 : 15, 17);
  pdf.setFontSize(10);
  pdf.text(`${p.numero} · ${formatFecha(p.created_at)}`, img ? 56 : 15, 24);

  let y = 46;
  pdf.setTextColor(...GRIS);
  pdf.setFontSize(8);
  pdf.text("PROVEEDOR", 15, y);
  pdf.text("ENTREGA", W / 2 + 5, y);
  y += 5;
  pdf.setTextColor(...OLIVA);
  pdf.setFontSize(11);
  pdf.text(p.proveedor, 15, y);
  pdf.text(p.fecha_requerida ? `Antes del ${formatFecha(p.fecha_requerida)}` : "A convenir", W / 2 + 5, y);
  y += 5;
  pdf.setFontSize(9);
  pdf.setTextColor(...GRIS);
  const datos = [p.nit && `NIT ${p.nit}`, p.contacto, p.telefono, p.correo].filter(Boolean).join(" · ");
  if (datos) pdf.text(datos, 15, y, { maxWidth: W / 2 - 20 });
  pdf.text(`Comprador: ${empresa}`, W / 2 + 5, y);
  y += 10;

  // Tabla
  const col = { insumo: 15, cant: 100, precio: 150, total: W - 15 };
  pdf.setDrawColor(...BORDE);
  pdf.line(15, y, W - 15, y);
  y += 5;
  pdf.setFontSize(8);
  pdf.setTextColor(...GRIS);
  pdf.text("INSUMO", col.insumo, y);
  pdf.text("CANTIDAD", col.cant, y);
  pdf.text("PRECIO EST.", col.precio, y, { align: "right" });
  pdf.text("TOTAL EST.", col.total, y, { align: "right" });
  y += 3;
  pdf.line(15, y, W - 15, y);
  y += 2;

  pdf.setFontSize(9);
  p.items.forEach((i, idx) => {
    if (y > H - 40) {
      pdf.addPage();
      y = 20;
    }
    const nombre = pdf.splitTextToSize(i.insumo, col.cant - col.insumo - 4) as string[];
    const alto = Math.max(7, nombre.length * 4.5 + 2.5);
    if (idx % 2 === 1) {
      pdf.setFillColor(...FILA);
      pdf.rect(15, y, W - 30, alto, "F");
    }
    pdf.setTextColor(...OLIVA);
    pdf.text(nombre, col.insumo + 1, y + 5);
    pdf.text(cantidadPedido(i), col.cant, y + 5, { maxWidth: col.precio - col.cant - 18 });
    pdf.setTextColor(...GRIS);
    pdf.text(i.precio_presentacion ? formatCOP(i.precio_presentacion) : "—", col.precio, y + 5, { align: "right" });
    pdf.setTextColor(...OLIVA);
    pdf.text(i.costo_estimado ? formatCOP(i.costo_estimado) : "—", col.total, y + 5, { align: "right" });
    y += alto;
  });
  pdf.line(15, y, W - 15, y);
  y += 7;
  pdf.setFontSize(11);
  pdf.text("Total estimado", col.precio - 30, y);
  pdf.text(formatCOP(p.total), col.total, y, { align: "right" });
  y += 10;

  if (p.notas) {
    pdf.setFontSize(8);
    pdf.setTextColor(...GRIS);
    pdf.text("NOTAS", 15, y);
    y += 5;
    pdf.setFontSize(9);
    pdf.setTextColor(...OLIVA);
    const notas = pdf.splitTextToSize(p.notas, W - 30) as string[];
    pdf.text(notas, 15, y);
    y += notas.length * 4.5 + 4;
  }

  pdf.setFontSize(8);
  pdf.setTextColor(...GRIS);
  pdf.text(
    "Los precios son estimados según la última compra. Por favor confirme disponibilidad, precio y fecha de entrega, y envíe la factura a nombre de " +
      empresa +
      ".",
    15,
    H - 18,
    { maxWidth: W - 30 }
  );

  pdf.save(`Orden-de-compra-${p.numero}-${p.proveedor.replace(/[^\w\-áéíóúñÁÉÍÓÚÑ ]/g, "").trim().replace(/\s+/g, "-")}.pdf`);
}

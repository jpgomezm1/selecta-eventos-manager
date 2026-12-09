import jsPDF from "jspdf";
import { formatFecha } from "@/lib/formato";
import { usarFuenteMarca } from "@/lib/pdfMarca";

export interface RemisionPDFData {
  numero: string;
  emitida: string;
  evento: { nombre: string; fecha: string; salida: string };
  entrega: string;
  recibe: { nombre: string | null; documento: string | null; placa: string | null };
  items: Array<{ nombre: string; unidad: string; pedida: number; cantidad: number; nota: string | null }>;
  /** Recorrido #69 · la remisión ya no lleva firmas; las antiguas sí. */
  firmaEntrega: string | null;
  firmaRecibe: string | null;
  observaciones: string | null;
}

/** Remisión de salida de bodega (F1.3.6). Mismo patrón que orden-menaje-pdf. */
export async function generarRemisionPDF(d: RemisionPDFData): Promise<void> {
  const pdf = new jsPDF("p", "mm", "a4");
  const FUENTE = await usarFuenteMarca(pdf);
  const W = pdf.internal.pageSize.getWidth();
  const H = pdf.internal.pageSize.getHeight();
  const olive: [number, number, number] = [61, 12, 40];
  const primary: [number, number, number] = [94, 87, 21];
  const paper: [number, number, number] = [252, 246, 230];
  const gris: [number, number, number] = [112, 92, 102];
  const borde: [number, number, number] = [230, 219, 196];

  let logo = "";
  try {
    const r = await fetch("/marca/logo-beige.png");
    if (r.ok) {
      const b = await r.blob();
      logo = await new Promise((res) => {
        const fr = new FileReader();
        fr.onload = () => res(fr.result as string);
        fr.readAsDataURL(b);
      });
    }
  } catch {
    /* sin logo */
  }

  const encabezado = () => {
    pdf.setFillColor(...olive);
    pdf.rect(0, 0, W, 38, "F");
    if (logo) {
      pdf.addImage(logo, "PNG", 17, 14.6, 32, 6.8, undefined, "FAST");
    }
    pdf.setFont(FUENTE, "bold");
    pdf.setFontSize(20);
    pdf.setTextColor(...paper);
    pdf.text("Remisión de salida", logo ? 58 : 15, 21);
    pdf.setFont(FUENTE, "bold");
    pdf.setFontSize(12);
    const n = d.numero;
    pdf.text(n, W - 15 - pdf.getTextWidth(n), 21);
    pdf.setFont(FUENTE, "normal");
    pdf.setFontSize(8.5);
    const em = `Emitida ${new Date(d.emitida).toLocaleString("es-CO", { dateStyle: "medium", timeStyle: "short" })}`;
    pdf.text(em, W - 15 - pdf.getTextWidth(em), 29);
  };

  encabezado();
  let y = 48;
  pdf.setTextColor(...olive);
  pdf.setFont(FUENTE, "bold");
  pdf.setFontSize(12);
  pdf.text(d.evento.nombre, 15, y);
  y += 6;
  pdf.setFont(FUENTE, "normal");
  pdf.setFontSize(9);
  pdf.setTextColor(...gris);
  pdf.text(
    `Evento ${formatFecha(d.evento.fecha)}   |   Salida ${formatFecha(d.evento.salida)}   |   Entrega: ${d.entrega}   |   Recibe: ${d.recibe.nombre} (CC ${d.recibe.documento})${d.recibe.placa ? `   |   Placa ${d.recibe.placa}` : ""}`,
    15,
    y,
    { maxWidth: W - 30 }
  );
  y += 10;

  // Tabla
  const cols = { item: 18, unidad: 112, pedida: 140, sale: 168 };
  const fila = 8;
  const cabecera = () => {
    pdf.setFillColor(...primary);
    pdf.roundedRect(15, y, W - 30, 9, 2, 2, "F");
    pdf.setFont(FUENTE, "bold");
    pdf.setFontSize(9);
    pdf.setTextColor(255, 255, 255);
    pdf.text("Ítem", cols.item, y + 6);
    pdf.text("Unidad", cols.unidad, y + 6);
    pdf.text("Pedido", cols.pedida, y + 6);
    pdf.text("Sale", cols.sale, y + 6);
    y += 9;
  };
  cabecera();
  pdf.setFont(FUENTE, "normal");
  d.items.forEach((it, idx) => {
    const alto = it.nota ? fila + 4 : fila;
    if (y + alto > H - 75) {
      pdf.addPage();
      encabezado();
      y = 48;
      cabecera();
      pdf.setFont(FUENTE, "normal");
    }
    if (idx % 2 === 1) {
      pdf.setFillColor(...paper);
      pdf.rect(15, y, W - 30, alto, "F");
    }
    pdf.setFontSize(9);
    pdf.setTextColor(...olive);
    pdf.text(it.nombre, cols.item, y + 5.5, { maxWidth: 90 });
    pdf.setTextColor(...gris);
    pdf.text(it.unidad, cols.unidad, y + 5.5);
    pdf.text(String(it.pedida), cols.pedida, y + 5.5);
    pdf.setFont(FUENTE, "bold");
    pdf.setTextColor(...(it.cantidad < it.pedida ? ([160, 90, 20] as [number, number, number]) : olive));
    pdf.text(String(it.cantidad), cols.sale, y + 5.5);
    pdf.setFont(FUENTE, "normal");
    if (it.nota) {
      pdf.setFontSize(7.5);
      pdf.setTextColor(...gris);
      pdf.text(`Nota: ${it.nota}`, cols.item, y + 10, { maxWidth: W - 40 });
    }
    pdf.setDrawColor(...borde);
    pdf.line(15, y + alto, W - 15, y + alto);
    y += alto;
  });

  if (d.observaciones) {
    y += 6;
    pdf.setFontSize(9);
    pdf.setTextColor(...olive);
    pdf.text(`Observaciones: ${d.observaciones}`, 15, y, { maxWidth: W - 30 });
  }

  // Firmas al pie (solo las remisiones antiguas las tienen)
  const fy = H - 60;
  const fw = (W - 40) / 2;
  [
    { t: "Entrega (bodega)", n: d.entrega, img: d.firmaEntrega, x: 15 },
    { t: "Recibe (conductor)", n: [d.recibe.nombre, d.recibe.documento ? `CC ${d.recibe.documento}` : null].filter(Boolean).join(" · ") || "—", img: d.firmaRecibe, x: 25 + fw },
  ].forEach((f) => {
    if (f.img) {
      pdf.setDrawColor(...borde);
      pdf.roundedRect(f.x, fy, fw, 34, 2, 2, "S");
      try {
        pdf.addImage(f.img, "PNG", f.x + 4, fy + 2, fw - 8, 26, undefined, "FAST");
      } catch {
        /* firma ilegible */
      }
    }
    pdf.setFontSize(8);
    pdf.setTextColor(...gris);
    pdf.text(f.t, f.x, fy + 40);
    pdf.setTextColor(...olive);
    pdf.text(f.n, f.x, fy + 45, { maxWidth: fw });
  });

  pdf.save(`${d.numero}-${d.evento.nombre.replace(/[^\w\-áéíóúñÁÉÍÓÚÑ ]/g, "").trim().replace(/\s+/g, "-")}.pdf`);
}

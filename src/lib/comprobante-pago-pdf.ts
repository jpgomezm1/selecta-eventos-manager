import jsPDF from "jspdf";
import { formatCOP, formatFecha } from "@/lib/formato";
import type { PersonaLiquidacion } from "@/lib/liquidacion";
import { usarFuenteMarca } from "@/lib/pdfMarca";

export interface ComprobantesPDFData {
  desde: string;
  hasta: string;
  fechaPago: string | null;
  metodo: string | null;
  personas: PersonaLiquidacion[];
}

/**
 * Comprobantes de pago de la liquidación quincenal (F2.1.9): una página por
 * persona con sus turnos y la línea de firma. Mismo estilo que la remisión.
 */
export async function generarComprobantesPDF(d: ComprobantesPDFData): Promise<void> {
  const pdf = new jsPDF("p", "mm", "a4");
  const FUENTE = await usarFuenteMarca(pdf);
  const W = pdf.internal.pageSize.getWidth();
  const H = pdf.internal.pageSize.getHeight();
  const olive: [number, number, number] = [61, 12, 40];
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

  d.personas.forEach((p, idx) => {
    if (idx > 0) pdf.addPage();
    pdf.setFillColor(...olive);
    pdf.rect(0, 0, W, 34, "F");
    if (logo) {
      pdf.addImage(logo, "PNG", 17, 13.3, 30, 6.4, undefined, "FAST");
    }
    pdf.setFont(FUENTE, "bold");
    pdf.setFontSize(18);
    pdf.setTextColor(...paper);
    pdf.text("Comprobante de pago", logo ? 56 : 15, 18);
    pdf.setFont(FUENTE, "normal");
    pdf.setFontSize(9);
    pdf.text(`Quincena ${formatFecha(d.desde)} – ${formatFecha(d.hasta)}`, logo ? 56 : 15, 25);
    if (p.numero_comprobante) {
      pdf.setFont(FUENTE, "bold");
      pdf.setFontSize(12);
      pdf.text(p.numero_comprobante, W - 15 - pdf.getTextWidth(p.numero_comprobante), 18);
    }

    let y = 46;
    pdf.setTextColor(...olive);
    pdf.setFont(FUENTE, "bold");
    pdf.setFontSize(12);
    pdf.text(p.nombre, 15, y);
    pdf.setFont(FUENTE, "normal");
    pdf.setFontSize(9);
    pdf.setTextColor(...gris);
    const datos = [p.cedula ? `C.C. ${p.cedula}` : null, d.fechaPago ? `Pagado el ${formatFecha(d.fechaPago)}` : null, d.metodo ? `Método: ${d.metodo}` : null]
      .filter(Boolean)
      .join("   ·   ");
    pdf.text(datos, 15, y + 6);
    y += 16;

    const cols = [15, 40, 108, 128, 150, 172];
    pdf.setFillColor(...paper);
    pdf.rect(15, y - 5, W - 30, 8, "F");
    pdf.setTextColor(...olive);
    pdf.setFont(FUENTE, "bold");
    pdf.setFontSize(8.5);
    ["Fecha", "Evento · cargo", "Horas", "Base", "Extra/recargo", "Total"].forEach((t, i) => pdf.text(t, cols[i], y));
    y += 7;
    pdf.setFont(FUENTE, "normal");
    for (const l of p.lineas) {
      if (y > H - 50) {
        pdf.addPage();
        y = 20;
      }
      const evento = pdf.splitTextToSize(`${l.evento} · ${l.cargo}`, 64) as string[];
      pdf.setTextColor(...olive);
      pdf.text(formatFecha(l.fecha), cols[0], y);
      pdf.text(evento, cols[1], y);
      pdf.text(l.horas != null ? String(l.horas).replace(".", ",") : "—", cols[2], y);
      pdf.text(formatCOP(l.base), cols[3], y);
      pdf.text(formatCOP(l.pago_extra + l.recargos), cols[4], y);
      pdf.text(formatCOP(l.total), cols[5], y);
      let alto = evento.length * 4;
      if (l.ajuste) {
        pdf.setTextColor(...gris);
        pdf.setFontSize(7.5);
        pdf.text(`Ajuste ${formatCOP(l.ajuste)}${l.motivo_ajuste ? ` · ${l.motivo_ajuste}` : ""}`, cols[1], y + alto);
        pdf.setFontSize(8.5);
        alto += 4;
      }
      y += Math.max(alto, 4) + 3;
      pdf.setDrawColor(...borde);
      pdf.line(15, y - 3.5, W - 15, y - 3.5);
    }

    for (const d of p.descuentos ?? []) {
      if (y > H - 50) {
        pdf.addPage();
        y = 20;
      }
      pdf.setTextColor(...olive);
      pdf.text(formatFecha(d.fecha), cols[0], y);
      pdf.text(`Descuento · ${d.concepto}`, cols[1], y);
      pdf.text(`− ${formatCOP(d.monto)}`, cols[5], y);
      y += 7;
      pdf.setDrawColor(...borde);
      pdf.line(15, y - 3.5, W - 15, y - 3.5);
    }

    y += 4;
    pdf.setFont(FUENTE, "bold");
    pdf.setFontSize(12);
    pdf.setTextColor(...olive);
    const total = `Total ${formatCOP(p.total)}`;
    pdf.text(total, W - 15 - pdf.getTextWidth(total), y);

    const yf = Math.max(y + 30, H - 40);
    pdf.setDrawColor(...gris);
    pdf.line(15, yf, 85, yf);
    pdf.line(W - 85, yf, W - 15, yf);
    pdf.setFont(FUENTE, "normal");
    pdf.setFontSize(8);
    pdf.setTextColor(...gris);
    pdf.text("Recibí conforme", 15, yf + 5);
    pdf.text("Selecta", W - 85, yf + 5);
  });

  pdf.save(`comprobantes-${d.desde}-a-${d.hasta}.pdf`);
}

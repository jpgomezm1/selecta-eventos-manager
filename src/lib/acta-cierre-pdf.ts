import jsPDF from "jspdf";
import { formatCOP, formatFecha } from "@/lib/formato";
import type { Acta } from "@/integrations/supabase/apiActa";
import { usarFuenteMarca } from "@/lib/pdfMarca";

const RESULTADO_TEXTO = { bien: "El evento salió bien", con_novedades: "El evento tuvo novedades", con_problemas: "El evento tuvo problemas" } as const;

/** Acta digital de cierre (F1.4.7). Mismo patrón que remision-pdf. */
export async function generarActaPDF(a: Acta): Promise<void> {
  const pdf = new jsPDF("p", "mm", "a4");
  const FUENTE = await usarFuenteMarca(pdf);
  const W = pdf.internal.pageSize.getWidth();
  const H = pdf.internal.pageSize.getHeight();
  const olive: [number, number, number] = [61, 12, 40];
  const primary: [number, number, number] = [94, 87, 21];
  const paper: [number, number, number] = [252, 246, 230];
  const gris: [number, number, number] = [112, 92, 102];
  const borde: [number, number, number] = [230, 219, 196];
  const r = a.resumen;

  let logo = "";
  try {
    const res = await fetch("/marca/logo-beige.png");
    if (res.ok) {
      const b = await res.blob();
      logo = await new Promise((ok) => {
        const fr = new FileReader();
        fr.onload = () => ok(fr.result as string);
        fr.readAsDataURL(b);
      });
    }
  } catch {
    /* sin logo */
  }

  const encabezado = () => {
    pdf.setFillColor(...olive);
    pdf.rect(0, 0, W, 34, "F");
    if (logo) {
      pdf.addImage(logo, "PNG", 17, 13.3, 30, 6.4, undefined, "FAST");
    }
    pdf.setFont(FUENTE, "bold");
    pdf.setFontSize(19);
    pdf.setTextColor(...paper);
    pdf.text(a.firma_cliente ? "Acta de cierre del evento" : "Reporte del encargado", logo ? 56 : 15, 19);
    pdf.setFont(FUENTE, "normal");
    pdf.setFontSize(8.5);
    const f = `Firmada ${new Date(a.created_at).toLocaleString("es-CO", { dateStyle: "medium", timeStyle: "short" })}`;
    pdf.text(f, W - 15 - pdf.getTextWidth(f), 27);
  };
  let y = 0;
  const nuevaPagina = () => {
    pdf.addPage();
    encabezado();
    y = 44;
  };
  const asegurar = (alto: number) => {
    if (y + alto > H - 62) nuevaPagina();
  };
  const titulo = (t: string) => {
    asegurar(14);
    pdf.setFillColor(...primary);
    pdf.roundedRect(15, y, W - 30, 8, 2, 2, "F");
    pdf.setFont(FUENTE, "bold");
    pdf.setFontSize(9.5);
    pdf.setTextColor(255, 255, 255);
    pdf.text(t, 18, y + 5.5);
    y += 11;
    pdf.setFont(FUENTE, "normal");
  };
  const fila = (izq: string, der: string, i: number) => {
    asegurar(7);
    if (i % 2 === 1) {
      pdf.setFillColor(...paper);
      pdf.rect(15, y - 4.5, W - 30, 7, "F");
    }
    pdf.setFontSize(9);
    pdf.setTextColor(...olive);
    pdf.text(izq, 18, y, { maxWidth: W - 80 });
    pdf.text(der, W - 18 - pdf.getTextWidth(der), y);
    y += 7;
  };

  encabezado();
  y = 44;
  pdf.setFont(FUENTE, "bold");
  pdf.setFontSize(12);
  pdf.setTextColor(...olive);
  pdf.text(r.evento.nombre, 15, y);
  y += 6;
  pdf.setFont(FUENTE, "normal");
  pdf.setFontSize(9);
  pdf.setTextColor(...gris);
  pdf.text(
    [r.evento.cliente, formatFecha(r.evento.fecha), r.evento.invitados ? `${r.evento.invitados} invitados` : null, r.evento.ubicacion]
      .filter(Boolean)
      .join("   |   "),
    15,
    y,
    { maxWidth: W - 30 }
  );
  y += 10;

  titulo("Consumos adicionales");
  if (r.consumos.length === 0) fila("Sin consumos adicionales", "", 0);
  r.consumos.forEach((c, i) => fila(`${c.cantidad} × ${c.concepto}`, formatCOP(c.subtotal), i));
  pdf.setFont(FUENTE, "bold");
  fila("Total consumos", formatCOP(r.total_consumos), 0);
  pdf.setFont(FUENTE, "normal");
  y += 3;

  titulo("Menaje roto o faltante");
  if (!r.menaje_contado) fila("El menaje no se contó en el sitio", "", 0);
  else if (r.faltantes.length === 0) fila("Todo el menaje volvió completo", "", 0);
  r.faltantes.forEach((f, i) =>
    fila(`${f.nombre}: ${[f.rotos && `${f.rotos} rotos`, f.perdidos && `${f.perdidos} perdidos`].filter(Boolean).join(" y ")}`, f.valor ? formatCOP(f.valor) : "", i)
  );
  y += 3;

  if (r.incidentes.length > 0) {
    titulo("Incidentes");
    r.incidentes.forEach((x, i) => fila(x.descripcion, x.gravedad, i));
    y += 3;
  }

  titulo(a.firma_cliente ? "Observaciones" : "Novedades");
  asegurar(14);
  pdf.setFontSize(9);
  pdf.setTextColor(...olive);
  const resultado = a.resultado ? `${RESULTADO_TEXTO[a.resultado]}. ` : "";
  const obs = pdf.splitTextToSize(`${resultado}${a.observaciones || (a.firma_cliente ? "Sin observaciones." : "Sin novedades.")}`, W - 36) as string[];
  pdf.text(obs, 18, y);
  y += obs.length * 4.5 + 4;
  if (a.comentario_cliente) {
    titulo("Comentario del cliente");
    asegurar(14);
    pdf.setFontSize(9);
    pdf.setTextColor(...olive);
    const com = pdf.splitTextToSize(a.comentario_cliente, W - 36) as string[];
    pdf.text(com, 18, y);
    y += com.length * 4.5 + 4;
  }

  if (!a.firma_cliente) {
    // Reporte del encargado: sin firma del cliente, solo quién lo envió.
    asegurar(12);
    pdf.setFontSize(8);
    pdf.setTextColor(...gris);
    pdf.text(`Reportó: ${a.encargado_nombre}`, 15, y + 4);
    pdf.save(`Reporte-${r.evento.nombre.replace(/[^\w\-áéíóúñÁÉÍÓÚÑ ]/g, "").trim().replace(/\s+/g, "-")}.pdf`);
    return;
  }

  // Firmas al pie (actas viejas firmadas por el cliente)
  const fy = H - 56;
  const fw = (W - 40) / 2;
  pdf.setDrawColor(...borde);
  pdf.roundedRect(15, fy, fw, 32, 2, 2, "S");
  try {
    pdf.addImage(a.firma_cliente, "PNG", 19, fy + 2, fw - 8, 24, undefined, "FAST");
  } catch {
    /* firma ilegible */
  }
  pdf.setFontSize(8);
  pdf.setTextColor(...gris);
  pdf.text("Por el cliente", 15, fy + 38);
  pdf.setTextColor(...olive);
  pdf.text(`${a.cliente_nombre ?? ""}${a.cliente_documento ? ` · CC ${a.cliente_documento}` : ""}`, 15, fy + 43, { maxWidth: fw });
  pdf.roundedRect(25 + fw, fy, fw, 32, 2, 2, "S");
  pdf.setTextColor(...gris);
  pdf.text("Por Selecta (encargado)", 25 + fw, fy + 38);
  pdf.setTextColor(...olive);
  pdf.text(a.encargado_nombre, 25 + fw, fy + 43, { maxWidth: fw });

  pdf.save(`Acta-${r.evento.nombre.replace(/[^\w\-áéíóúñÁÉÍÓÚÑ ]/g, "").trim().replace(/\s+/g, "-")}.pdf`);
}

import { formatCOP } from "./formato";
import { totalTerceros } from "@/lib/terceros";
import { desgloseIva, type ModoIva } from "./impuestos";
import jsPDF from 'jspdf';
import type { Cotizacion } from '@/types/cotizador';
import { formatLocalDate } from '@/lib/dateLocal';
import { nombrePersonal, precioPorPersona, recargoPersonal, textoRecargo, totalPersonal, type RecargoDetalle } from "@/lib/cotizacionPersonal";
import { usarFuenteMarca } from "@/lib/pdfMarca";

interface CotizacionDetalle {
  cotizacion: Cotizacion;
  versiones: Array<{
    id: string;
    nombre_opcion: string;
    is_definitiva: boolean;
    /** Override manual del total. Si está presente, se muestra en lugar del calculado. */
    total_override?: number | null;
    items: {
      platos: Array<{ nombre: string; precio_unitario: number; cantidad: number }>;
      personal: Array<{ rol: string; tarifa_estimada_por_persona: number; cantidad: number; horas?: number | null; recargo?: number | null; recargo_detalle?: RecargoDetalle[] | null }>;
      transportes: Array<{ lugar: string; tarifa_unitaria: number; cantidad: number }>;
      menaje?: Array<{ nombre: string; precio_alquiler: number; cantidad: number }>;
    };
  }>;
}

export async function generateSelectaPremiumPDF(
  data: CotizacionDetalle,
  selectedVersionIds?: string[],
  /** QA2 #25 · vigencia y condiciones comerciales, como en la propuesta del enlace. */
  extras?: { validez?: string | null; condiciones?: string[] }
): Promise<void> {
  const pdf = new jsPDF('p', 'mm', 'a4');
  const FUENTE = await usarFuenteMarca(pdf);
  const pageWidth = pdf.internal.pageSize.getWidth();
  const pageHeight = pdf.internal.pageSize.getHeight();

  // Filtrar versiones seleccionadas
  const versiones = selectedVersionIds
    ? data.versiones.filter(v => selectedVersionIds.includes(v.id))
    : data.versiones;

  // Paleta editorial Selecta (alineada con index.css y CotizacionPublica).
  // `as const` narrows cada tupla para que `pdf.setTextColor(...selectaColors.x)` satisfaga
  // la firma de 3 args (jspdf rechaza `number[]` de longitud arbitraria).
  const selectaColors = {
    primary: [94, 87, 21],         // Oliva de marca #5e5715
    deepOlive: [61, 12, 40],       // Magenta de marca #3d0c28 — encabezado / títulos fuertes
    paper: [252, 246, 230],        // Paper warm — fondo editorial
    neutral: [245, 236, 212],      // Beige cálido para cards / secciones
    white: [255, 255, 255],
    darkText: [61, 12, 40],        // Texto principal — magenta
    lightText: [112, 92, 102],    // Texto secundario warm — muted-foreground
    border: [230, 219, 196],       // Borders warm sutiles
    accent: [94, 87, 21]           // Oliva — destacados
  } as const;

  // Cargar logo
  let logoImg: string = '';
  try {
    const logoUrl = '/marca/logo-beige.png';
    const response = await fetch(logoUrl);
    if (response.ok) {
      const blob = await response.blob();
      logoImg = await new Promise((resolve) => {
        const reader = new FileReader();
        reader.onload = () => resolve(reader.result as string);
        reader.readAsDataURL(blob);
      });
    }
  } catch (error) {
    console.warn('Logo no disponible:', error);
  }

  // Header editorial — fondo deep olive con masthead serif
  const createProfessionalHeader = () => {
    // Fondo principal deep olive
    pdf.setFillColor(...selectaColors.deepOlive);
    pdf.rect(0, 0, pageWidth, 50, 'F');

    // Hairline inferior sutil (en lugar de franja chillona)
    pdf.setDrawColor(...selectaColors.border);
    pdf.setLineWidth(0.4);
    pdf.line(0, 50, pageWidth, 50);

    // Logo con espacio en blanco
    if (logoImg) {
      pdf.addImage(logoImg, 'PNG', 20, 20.8, 40, 8.5, undefined, 'FAST');
    }

    // Título principal con la tipografía de marca
    pdf.setFont(FUENTE, 'bold');
    pdf.setFontSize(26);
    pdf.setTextColor(...selectaColors.paper);
    pdf.text('Propuesta Comercial', logoImg ? 75 : 25, 30);

    // Hairline decorativa bajo el título
    pdf.setDrawColor(...selectaColors.paper);
    pdf.setLineWidth(0.3);
    pdf.line(logoImg ? 75 : 25, 35, 180, 35);
  };

  // Información del cliente con diseño limpio
  const addClientInfo = (yPos: number) => {
    // Fondo sutil para la sección
    pdf.setFillColor(...selectaColors.neutral);
    pdf.roundedRect(15, yPos, pageWidth - 30, 70, 6, 6, 'F');

    // Título de la sección
    pdf.setFont(FUENTE, 'bold');
    pdf.setFontSize(14);
    pdf.setTextColor(...selectaColors.primary);
    pdf.text('INFORMACIÓN DEL EVENTO', 25, yPos + 15);

    // Línea separadora
    pdf.setDrawColor(...selectaColors.border);
    pdf.setLineWidth(0.3);
    pdf.line(25, yPos + 20, pageWidth - 25, yPos + 20);

    yPos += 30;

    // Información en grid ordenado
    const clientInfo = [
      ['Evento:', data.cotizacion.nombre_cotizacion],
      ['Cliente:', data.cotizacion.cliente_nombre || 'Por definir'],
      ['Invitados:', `${data.cotizacion.numero_invitados} personas`],
      ['Fecha:', data.cotizacion.fecha_evento_estimada
        ? formatLocalDate(data.cotizacion.fecha_evento_estimada, 'es-CO', {
            year: 'numeric', month: 'long', day: 'numeric'
          })
        : 'Por definir'],
      ['Ubicación:', data.cotizacion.ubicacion_evento || 'Por definir'],
      ['Comercial:', data.cotizacion.comercial_encargado],
    ];

    clientInfo.forEach((item, index) => {
      const row = Math.floor(index / 2);
      const col = index % 2;
      const x = col === 0 ? 25 : pageWidth / 2 + 10;
      const y = yPos + (row * 10);

      // Label
      pdf.setFont(FUENTE, 'bold');
      pdf.setFontSize(9);
      pdf.setTextColor(...selectaColors.lightText);
      pdf.text(item[0], x, y);

      // Valor
      pdf.setFont(FUENTE, 'normal');
      pdf.setFontSize(10);
      pdf.setTextColor(...selectaColors.darkText);
      const labelWidth = pdf.getTextWidth(item[0]);
      pdf.text(item[1], x + labelWidth + 5, y);
    });

    return yPos + 50;
  };

  // Sección de versión profesional
  const addVersionSection = (version, yPos: number) => {
    const sectionMinHeight = 80;

    // Verificar espacio en página
    if (yPos + sectionMinHeight > pageHeight - 40) {
      pdf.addPage();
      createProfessionalHeader();
      yPos = 70;
    }

    const totalCotizado = calculateVersionTotal(version);
    const cab = data.cotizacion as unknown as { modo_iva?: ModoIva; iva_pct?: number };
    const iva = desgloseIva(totalCotizado, cab.modo_iva, cab.iva_pct ?? 19);
    const total = iva.mostrarMonto ? iva.total : totalCotizado;
    const isRecommended = version.is_definitiva;

    // Card principal
    pdf.setFillColor(...selectaColors.white);
    pdf.roundedRect(15, yPos, pageWidth - 30, 50, 8, 8, 'F');

    // Borde izquierdo de color
    const borderColor: readonly [number, number, number] = isRecommended ? selectaColors.accent : selectaColors.primary;
    pdf.setFillColor(...borderColor);
    pdf.roundedRect(15, yPos, 4, 50, 4, 4, 'F');

    // Badge de recomendación (más sutil)
    if (isRecommended) {
      pdf.setFillColor(...selectaColors.accent);
      pdf.roundedRect(25, yPos + 8, 80, 12, 6, 6, 'F');
      
      pdf.setFont(FUENTE, 'bold');
      pdf.setFontSize(7);
      pdf.setTextColor(...selectaColors.white);
      pdf.text('OPCIÓN RECOMENDADA', 28, yPos + 16);
    }

    // Título de la opción
    pdf.setFont(FUENTE, 'bold');
    pdf.setFontSize(18);
    pdf.setTextColor(...selectaColors.primary);
    pdf.text(version.nombre_opcion, 25, yPos + (isRecommended ? 35 : 25));

    // Total destacado
    const totalText = new Intl.NumberFormat('es-CO', {
      style: 'currency',
      currency: 'COP',
      minimumFractionDigits: 0
    }).format(total);

    pdf.setFont(FUENTE, 'bold');
    pdf.setFontSize(20);
    pdf.setTextColor(...selectaColors.primary);
    const totalWidth = pdf.getTextWidth(totalText);
    pdf.text(totalText, pageWidth - 25 - totalWidth, yPos + 30);

    // Nota de IVA bajo el total (modo de la cotización)
    const notaIva = iva.mostrarMonto
      ? `Subtotal ${formatCOP(iva.base)} + IVA (${cab.iva_pct ?? 19}%) ${formatCOP(iva.iva)}`
      : iva.nota;
    if (notaIva) {
      pdf.setFont(FUENTE, 'normal');
      pdf.setFontSize(8);
      pdf.setTextColor(...selectaColors.lightText);
      pdf.text(notaIva, pageWidth - 25 - pdf.getTextWidth(notaIva), yPos + 38);
    }
    const descuentoEspecial = calculateVersionSuma(version) - totalCotizado;
    if (descuentoEspecial > 0.5) {
      const notaEspecial = `Suma de los servicios ${formatCOP(totalCotizado + descuentoEspecial)} · Precio especial -${formatCOP(descuentoEspecial)}`;
      pdf.setFont(FUENTE, 'normal');
      pdf.setFontSize(8);
      pdf.setTextColor(...selectaColors.lightText);
      pdf.text(notaEspecial, pageWidth - 25 - pdf.getTextWidth(notaEspecial), yPos + 45);
    }

    yPos += 60;

    // Categorías de servicios. Cada entry tiene un `items` con shape distinto
    // (Plato, Personal, Transporte, Menaje), con `getValue` específico por
    // categoría — los any son intencionales acá.
    /* eslint-disable @typescript-eslint/no-explicit-any */
    const categories: Array<{
      title: string;
      items: any[];
      color: readonly [number, number, number];
      getValue: (item: any) => { name: string; price: number; qty: number };
    }> = [
      {
        title: 'EXPERIENCIA GASTRONÓMICA',
        items: version.items.platos,
        color: selectaColors.primary,
        getValue: (item) => ({ name: item.nombre, price: item.precio_unitario, qty: item.cantidad })
      },
      {
        title: 'EQUIPO PROFESIONAL',
        // Decisión de JP (21-dic): el recargo de ley del personal va en una línea aparte.
        items: recargoPersonal(version.items.personal) > 0
          ? [...version.items.personal, { __recargo: true }]
          : version.items.personal,
        color: selectaColors.primary,
        getValue: (item) => item.__recargo
          ? {
              name: `Recargo de ley (${textoRecargo(version.items.personal.map((p) => p.recargo_detalle))})`,
              price: recargoPersonal(version.items.personal),
              qty: 1,
            }
          : ({ name: nombrePersonal(item), price: precioPorPersona(item), qty: item.cantidad })
      },
      {
        title: 'LOGÍSTICA Y TRANSPORTE',
        items: version.items.transportes,
        color: selectaColors.primary,
        getValue: (item) => ({ name: `Transporte a ${item.lugar}`, price: item.tarifa_unitaria, qty: item.cantidad })
      },
      {
        title: 'AJUAR Y MENAJE',
        items: version.items.menaje ?? [],
        color: selectaColors.primary,
        getValue: (item) => ({ name: item.nombre, price: item.precio_alquiler, qty: item.cantidad })
      }
    ];
    /* eslint-enable @typescript-eslint/no-explicit-any */

    categories.forEach((category) => {
      if (category.items.length > 0) {
        // Verificar espacio
        if (yPos + 30 + (category.items.length * 7) > pageHeight - 40) {
          pdf.addPage();
          createProfessionalHeader();
          yPos = 70;
        }

        // Header de categoría
        pdf.setFillColor(...category.color);
        pdf.roundedRect(20, yPos, pageWidth - 40, 16, 8, 8, 'F');

        pdf.setFont(FUENTE, 'bold');
        pdf.setFontSize(10);
        pdf.setTextColor(...selectaColors.white);
        pdf.text(category.title, 30, yPos + 10);

        yPos += 20;

        // Lista de servicios
        category.items.forEach((item, index: number) => {
          const itemData = category.getValue(item);
          const subtotal = itemData.price * itemData.qty;
          const itemY = yPos + (index * 7);

          // Punto indicador
          pdf.setFillColor(...category.color);
          pdf.circle(25, itemY - 1, 1, 'F');

          // Nombre del servicio
          pdf.setFont(FUENTE, 'normal');
          pdf.setFontSize(9);
          pdf.setTextColor(...selectaColors.darkText);
          pdf.text(itemData.name, 30, itemY);

          // Cantidad
          pdf.setFont(FUENTE, 'normal');
          pdf.setFontSize(8);
          pdf.setTextColor(...selectaColors.lightText);
          pdf.text(`x${itemData.qty}`, 130, itemY);

          // Precio
          const priceText = subtotal > 0
            ? new Intl.NumberFormat('es-CO', { style: 'currency', currency: 'COP', minimumFractionDigits: 0 }).format(subtotal)
            : 'Incluido';

          pdf.setFont(FUENTE, 'bold');
          pdf.setFontSize(9);
          pdf.setTextColor(...selectaColors.primary);
          const priceWidth = pdf.getTextWidth(priceText);
          pdf.text(priceText, pageWidth - 30 - priceWidth, itemY);
        });

        yPos += (category.items.length * 7) + 15;
      }
    });

    // Separador entre versiones
    if (versiones.length > 1) {
      pdf.setDrawColor(...selectaColors.border);
      pdf.setLineWidth(0.5);
      pdf.line(50, yPos, pageWidth - 50, yPos);
      yPos += 10;
    }

    return yPos;
  };

  // Función auxiliar para calcular totales. Si la versión tiene total_override
  // asignado por admin, ese es el monto que se muestra al cliente; sino se usa
  // la suma natural de los items.
  const calculateVersionTotal = (version) => {
    if (version.total_override != null) return Number(version.total_override);
    return calculateVersionSuma(version);
  };
  // Suma de los renglones, sin precio especial (QA2 #11: el PDF muestra la diferencia)
  const calculateVersionSuma = (version) => {
    return (
      version.items.platos.reduce((sum: number, p) => sum + (p.precio_unitario * p.cantidad), 0) +
      totalPersonal(version.items.personal) +
      version.items.transportes.reduce((sum: number, t) => sum + (t.tarifa_unitaria * t.cantidad), 0) +
      (version.items.menaje ?? []).reduce((sum: number, m) => sum + (m.precio_alquiler * m.cantidad), 0) +
      totalTerceros(version.items)
    );
  };

  // Resumen ejecutivo limpio
  const addExecutiveSummary = () => {
    if (versiones.length <= 1) return;

    pdf.addPage();
    createProfessionalHeader();

    let yPos = 80;

    // Título del resumen
    pdf.setFont(FUENTE, 'bold');
    pdf.setFontSize(18);
    pdf.setTextColor(...selectaColors.primary);
    pdf.text('RESUMEN EJECUTIVO', 20, yPos);

    yPos += 20;

    // Fondo del resumen
    pdf.setFillColor(...selectaColors.neutral);
    pdf.roundedRect(20, yPos, pageWidth - 40, 80, 8, 8, 'F');

    yPos += 20;

    // Información del resumen
    pdf.setFont(FUENTE, 'normal');
    pdf.setFontSize(11);
    pdf.setTextColor(...selectaColors.darkText);

    pdf.text(`Opciones presentadas: ${versiones.length}`, 30, yPos);
    yPos += 12;

    const totales = versiones.map(v => calculateVersionTotal(v));
    const minTotal = Math.min(...totales);
    const maxTotal = Math.max(...totales);

    pdf.text('Rango de inversión:', 30, yPos);
    yPos += 8;

    pdf.setFont(FUENTE, 'bold');
    pdf.setFontSize(14);
    pdf.setTextColor(...selectaColors.primary);

    const rangeText = `${new Intl.NumberFormat('es-CO', {
      style: 'currency',
      currency: 'COP',
      minimumFractionDigits: 0
    }).format(minTotal)} - ${new Intl.NumberFormat('es-CO', {
      style: 'currency',
      currency: 'COP',
      minimumFractionDigits: 0
    }).format(maxTotal)}`;

    pdf.text(rangeText, 30, yPos);
    yPos += 20;

    // Recomendación
    const definitiva = versiones.find(v => v.is_definitiva);
    if (definitiva) {
      pdf.setFont(FUENTE, 'bold');
      pdf.setFontSize(10);
      pdf.setTextColor(...selectaColors.accent);
      pdf.text(`Opción recomendada: ${definitiva.nombre_opcion}`, 30, yPos);
    }
  };

  // Footer profesional
  const addProfessionalFooter = () => {
    const footerY = pageHeight - 20;

    // Línea superior
    pdf.setDrawColor(...selectaColors.border);
    pdf.setLineWidth(0.3);
    pdf.line(20, footerY - 5, pageWidth - 20, footerY - 5);

    // Información del footer
    pdf.setFont(FUENTE, 'normal');
    pdf.setFontSize(8);
    pdf.setTextColor(...selectaColors.lightText);

    // Fecha
    const date = new Date().toLocaleDateString('es-CO', {
      year: 'numeric',
      month: 'long',
      day: 'numeric'
    });
    pdf.text(`Generado el ${date}`, 20, footerY);

    // Marca centrada
    pdf.setFont(FUENTE, 'bold');
    pdf.setFontSize(9);
    pdf.setTextColor(...selectaColors.primary);
    const brandText = 'SELECTA EVENTOS';
    const brandWidth = pdf.getTextWidth(brandText);
    pdf.text(brandText, (pageWidth - brandWidth) / 2, footerY);

    // Número de página
    pdf.setFont(FUENTE, 'normal');
    pdf.setFontSize(8);
    pdf.setTextColor(...selectaColors.lightText);
    const pageText = `Página ${pdf.getNumberOfPages()}`;
    const pageTextWidth = pdf.getTextWidth(pageText);
    pdf.text(pageText, pageWidth - 20 - pageTextWidth, footerY);
  };

  // GENERACIÓN DEL PDF

  // Primera página
  createProfessionalHeader();
  let currentY = addClientInfo(65);

  // Agregar versiones
  versiones.forEach((version) => {
    currentY = addVersionSection(version, currentY + 15);
  });

  // Agregar resumen ejecutivo si hay múltiples opciones
  addExecutiveSummary();

  // QA2 #25 · vigencia y condiciones al final.
  const condiciones = extras?.condiciones ?? [];
  if (extras?.validez || condiciones.length > 0) {
    const ancho = pageWidth - 40;
    const lineas = condiciones.map((t) => pdf.splitTextToSize(`• ${t}`, ancho) as string[]);
    const alto = 20 + (extras?.validez ? 8 : 0) + lineas.reduce((a, l) => a + l.length * 5 + 2, 0);
    // Con varias opciones la última página es el resumen ejecutivo (termina hacia 180 mm).
    let y = (versiones.length > 1 ? 180 : currentY) + 15;
    if (y + alto > pageHeight - 30) {
      pdf.addPage();
      createProfessionalHeader();
      y = 80;
    }
    pdf.setFont(FUENTE, 'bold');
    pdf.setFontSize(12);
    pdf.setTextColor(...selectaColors.primary);
    pdf.text('CONDICIONES', 20, y);
    y += 8;
    pdf.setFont(FUENTE, 'normal');
    pdf.setFontSize(9.5);
    pdf.setTextColor(...selectaColors.darkText);
    if (extras?.validez) {
      pdf.text(`Propuesta válida hasta el ${extras.validez}.`, 20, y);
      y += 8;
    }
    for (const l of lineas) {
      if (y + l.length * 5 > pageHeight - 30) {
        pdf.addPage();
        createProfessionalHeader();
        y = 80;
      }
      pdf.text(l, 20, y);
      y += l.length * 5 + 2;
    }
  }

  // Agregar footer a todas las páginas
  const totalPages = pdf.getNumberOfPages();
  for (let i = 1; i <= totalPages; i++) {
    pdf.setPage(i);
    addProfessionalFooter();
  }

  // Descargar con nombre descriptivo
  const clientName = data.cotizacion.cliente_nombre?.replace(/[^a-zA-Z0-9]/g, '') || 'Cliente';
  const eventName = data.cotizacion.nombre_cotizacion.replace(/[^a-zA-Z0-9]/g, '_');
  const selectedText = selectedVersionIds ? `_${versiones.length}opciones` : '_completa';
  const timestamp = new Date().toISOString().split('T')[0];
  
  const fileName = `SelectaEventos_${clientName}_${eventName}${selectedText}_${timestamp}.pdf`;

  pdf.save(fileName);
}
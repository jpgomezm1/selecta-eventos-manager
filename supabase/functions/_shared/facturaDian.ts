/**
 * Lector de facturas electrónicas DIAN (UBL 2.1) — F1.5.2.
 *
 * Sin dependencias para poder usarlo en la edge function (Deno) y probarlo en
 * Vitest. Lo que llega por correo suele ser un AttachedDocument (el
 * "contenedor") con la factura embebida en cbc:Description como CDATA o como
 * XML escapado; también puede llegar la Invoice directa.
 */

export interface FacturaDian {
  tipo: "factura" | "nota_credito" | "desconocido";
  numero: string | null;
  cufe: string | null;
  fecha: string | null;
  vencimiento: string | null;
  emisorNit: string | null;
  emisorNombre: string | null;
  clienteNit: string | null;
  clienteNombre: string | null;
  base: number | null;
  impuestos: number | null;
  total: number | null;
  moneda: string | null;
  /** "contado" (PaymentMeans/ID 1) o "credito" (2); null si no viene. */
  formaPago: "contado" | "credito" | null;
  lineas: LineaDian[];
}

export interface LineaDian {
  linea: number;
  codigo: string | null;
  descripcion: string | null;
  cantidad: number | null;
  /** Código de unidad UBL (KGM, GRM, LTR, NIU, 94…). */
  unidad: string | null;
  precioUnitario: number | null;
  /** Antes de impuestos. */
  subtotal: number | null;
  ivaPct: number | null;
  impuestos: number | null;
}

const desescapar = (s: string) =>
  s.replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, "&");

/** Contenido del primer elemento con ese nombre local (con o sin prefijo). */
export function bloque(xml: string, nombre: string): string | null {
  const abre = new RegExp(`<([A-Za-z0-9_-]+:)?${nombre}(\\s[^>]*)?>`, "m");
  const m = abre.exec(xml);
  if (!m) return null;
  const prefijo = m[1] ?? "";
  const inicio = m.index + m[0].length;
  if (m[0].endsWith("/>")) return "";
  const cierre = xml.indexOf(`</${prefijo}${nombre}>`, inicio);
  if (cierre < 0) return null;
  return xml.slice(inicio, cierre);
}

/** Texto de una ruta de elementos anidados: ruta(xml, "AccountingSupplierParty", "Party", "PartyTaxScheme", "CompanyID"). */
export function ruta(xml: string | null, ...nombres: string[]): string | null {
  let actual: string | null = xml;
  for (const n of nombres) {
    if (actual == null) return null;
    actual = bloque(actual, n);
  }
  if (actual == null) return null;
  const sinCdata = actual.replace(/^\s*<!\[CDATA\[([\s\S]*?)\]\]>\s*$/, "$1");
  const t = desescapar(sinCdata).trim();
  return t === "" ? null : t;
}

/** La Invoice (o CreditNote) que viene dentro de un AttachedDocument, o el XML tal cual. */
export function extraerDocumento(xml: string): string {
  const raiz = xml.replace(/^\uFEFF/, "");
  if (/<([A-Za-z0-9_-]+:)?(Invoice|CreditNote)[\s>]/.test(raiz) && !/<([A-Za-z0-9_-]+:)?AttachedDocument[\s>]/.test(raiz)) {
    return raiz;
  }
  // En el contenedor, la factura va en Attachment/ExternalReference/Description. Si viene en
  // CDATA se toma hasta el cierre del CDATA: la factura tiene sus propios <cbc:Description>
  // (los productos) y cortar en el primer </cbc:Description> la dejaba sin líneas.
  const ext = raiz.search(/<([A-Za-z0-9_-]+:)?ExternalReference[\s>]/);
  if (ext >= 0) {
    const ini = raiz.indexOf("<![CDATA[", ext);
    const fin = ini >= 0 ? raiz.indexOf("]]>", ini) : -1;
    if (fin > ini) {
      const interno = raiz.slice(ini + 9, fin);
      if (/<([A-Za-z0-9_-]+:)?(Invoice|CreditNote)[\s>]/.test(interno)) return interno;
    }
  }
  const desc = bloque(bloque(bloque(raiz, "Attachment") ?? "", "ExternalReference") ?? "", "Description");
  if (desc) {
    const cdata = /<!\[CDATA\[([\s\S]*?)\]\]>/.exec(desc);
    const interno = cdata ? cdata[1] : desescapar(desc);
    if (/<([A-Za-z0-9_-]+:)?(Invoice|CreditNote)[\s>]/.test(interno)) return interno;
  }
  return raiz;
}

const numero = (s: string | null): number | null => {
  if (s == null) return null;
  const n = Number(s.replace(/,/g, ""));
  return Number.isFinite(n) ? n : null;
};

/** NIT sin dígito de verificación, solo dígitos. */
export function normalizarNit(s: string | null | undefined): string | null {
  if (!s) return null;
  const limpio = s.split("-")[0].replace(/\D/g, "");
  return limpio || null;
}

function parte(doc: string, rol: "AccountingSupplierParty" | "AccountingCustomerParty") {
  const p = bloque(doc, rol);
  if (!p) return { nit: null, nombre: null };
  const nit =
    ruta(p, "Party", "PartyTaxScheme", "CompanyID") ??
    ruta(p, "Party", "PartyLegalEntity", "CompanyID") ??
    ruta(p, "Party", "PartyIdentification", "ID");
  const nombre =
    ruta(p, "Party", "PartyTaxScheme", "RegistrationName") ??
    ruta(p, "Party", "PartyLegalEntity", "RegistrationName") ??
    ruta(p, "Party", "PartyName", "Name");
  return { nit: normalizarNit(nit), nombre };
}

export function parsearFacturaDian(xml: string): FacturaDian {
  const doc = extraerDocumento(xml);
  const tipo = /<([A-Za-z0-9_-]+:)?Invoice[\s>]/.test(doc)
    ? "factura"
    : /<([A-Za-z0-9_-]+:)?CreditNote[\s>]/.test(doc)
      ? "nota_credito"
      : "desconocido";

  // Encabezado: los primeros ID/IssueDate del documento son los de la factura
  // (las líneas vienen después). Se recorta antes de las partes para no tomar
  // el ID de un tercero.
  const corte = doc.search(/<([A-Za-z0-9_-]+:)?AccountingSupplierParty[\s>]/);
  const encabezado = corte > 0 ? doc.slice(0, corte) : doc;

  const emisor = parte(doc, "AccountingSupplierParty");
  const cliente = parte(doc, "AccountingCustomerParty");
  const totales = bloque(doc, tipo === "nota_credito" ? "LegalMonetaryTotal" : "LegalMonetaryTotal");
  const exclusivo = numero(ruta(totales, "TaxExclusiveAmount"));
  const inclusivo = numero(ruta(totales, "TaxInclusiveAmount"));
  const base = exclusivo ?? numero(ruta(totales, "LineExtensionAmount"));

  // Impuestos: diferencia de totales si están; si no, la suma de los TaxTotal
  // del encabezado (no los de cada línea).
  let impuestos: number | null = exclusivo != null && inclusivo != null ? Math.round((inclusivo - exclusivo) * 100) / 100 : null;
  if (impuestos == null) {
    const sinLineas = doc.split(/<([A-Za-z0-9_-]+:)?(InvoiceLine|CreditNoteLine)[\s>]/)[0];
    const re = /<([A-Za-z0-9_-]+:)?TaxTotal[\s>][\s\S]*?<([A-Za-z0-9_-]+:)?TaxAmount[^>]*>([^<]+)</g;
    let suma = 0;
    let hay = false;
    for (let m = re.exec(sinLineas); m; m = re.exec(sinLineas)) {
      const v = numero(m[3]);
      if (v != null) {
        suma += v;
        hay = true;
      }
    }
    impuestos = hay ? suma : null;
  }

  const medio = ruta(doc, "PaymentMeans", "ID");
  return {
    tipo,
    formaPago: medio === "1" ? "contado" : medio === "2" ? "credito" : null,
    lineas: lineasDe(doc),
    numero: ruta(encabezado, "ID"),
    cufe: ruta(encabezado, "UUID"),
    fecha: ruta(encabezado, "IssueDate"),
    vencimiento: ruta(encabezado, "DueDate") ?? ruta(doc, "PaymentMeans", "PaymentDueDate"),
    emisorNit: emisor.nit,
    emisorNombre: emisor.nombre,
    clienteNit: cliente.nit,
    clienteNombre: cliente.nombre,
    base,
    impuestos,
    total: numero(ruta(totales, "PayableAmount")) ?? inclusivo,
    moneda: ruta(encabezado, "DocumentCurrencyCode"),
  };
}

/** Las líneas de la factura (InvoiceLine o CreditNoteLine) con lo necesario para costear. */
export function lineasDe(doc: string): LineaDian[] {
  const re = /<([A-Za-z0-9_-]+:)?(InvoiceLine|CreditNoteLine)(\s[^>]*)?>/g;
  const out: LineaDian[] = [];
  for (let m = re.exec(doc); m; m = re.exec(doc)) {
    const cierre = doc.indexOf(`</${m[1] ?? ""}${m[2]}>`, m.index);
    if (cierre < 0) break;
    const l = doc.slice(m.index + m[0].length, cierre);
    re.lastIndex = cierre;
    const qty = /<([A-Za-z0-9_-]+:)?(InvoicedQuantity|CreditedQuantity)([^>]*)>([^<]*)</.exec(l);
    const unidad = qty ? (/unitCode="([^"]+)"/.exec(qty[3])?.[1] ?? null) : null;
    const item = bloque(l, "Item");
    // Impuesto de la línea: el primer TaxTotal (fuera de Item).
    const tax = bloque(l, "TaxTotal");
    out.push({
      linea: out.length + 1,
      codigo:
        ruta(item, "SellersItemIdentification", "ID") ??
        ruta(item, "StandardItemIdentification", "ID") ??
        ruta(item, "BuyersItemIdentification", "ID"),
      descripcion: ruta(item, "Description") ?? ruta(item, "Name"),
      cantidad: numero(qty ? qty[4].trim() : null),
      unidad,
      precioUnitario: numero(ruta(bloque(l, "Price"), "PriceAmount")),
      subtotal: numero(ruta(l, "LineExtensionAmount")),
      ivaPct: numero(ruta(tax, "TaxSubtotal", "TaxCategory", "Percent") ?? ruta(tax, "TaxSubtotal", "Percent")),
      impuestos: numero(ruta(tax, "TaxAmount")),
    });
  }
  return out;
}

/** Días de crédito entre emisión y vencimiento (0 si no hay vencimiento). */
export function diasCredito(fecha: string | null, vencimiento: string | null): number {
  if (!fecha || !vencimiento) return 0;
  const d = (Date.parse(vencimiento + "T00:00:00Z") - Date.parse(fecha + "T00:00:00Z")) / 86_400_000;
  return Number.isFinite(d) && d > 0 ? Math.round(d) : 0;
}

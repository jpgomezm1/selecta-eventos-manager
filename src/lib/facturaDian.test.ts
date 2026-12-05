import { describe, expect, it } from "vitest";
import { diasCredito, normalizarNit, parsearFacturaDian } from "../../supabase/functions/_shared/facturaDian";

const INVOICE = `<?xml version="1.0" encoding="UTF-8"?>
<Invoice xmlns="urn:oasis:names:specification:ubl:schema:xsd:Invoice-2" xmlns:cac="urn:oasis:names:specification:ubl:schema:xsd:CommonAggregateComponents-2" xmlns:cbc="urn:oasis:names:specification:ubl:schema:xsd:CommonBasicComponents-2">
  <cbc:UBLVersionID>UBL 2.1</cbc:UBLVersionID>
  <cbc:ID>SEL1234</cbc:ID>
  <cbc:UUID schemeName="CUFE-SHA384">abc123cufe</cbc:UUID>
  <cbc:IssueDate>2026-11-20</cbc:IssueDate>
  <cbc:DueDate>2026-12-20</cbc:DueDate>
  <cbc:DocumentCurrencyCode>COP</cbc:DocumentCurrencyCode>
  <cac:AccountingSupplierParty>
    <cac:Party>
      <cac:PartyTaxScheme>
        <cbc:RegistrationName>SELECTA EVENTOS S.A.S.</cbc:RegistrationName>
        <cbc:CompanyID schemeID="7" schemeName="31">901234567</cbc:CompanyID>
      </cac:PartyTaxScheme>
    </cac:Party>
  </cac:AccountingSupplierParty>
  <cac:AccountingCustomerParty>
    <cac:Party>
      <cac:PartyTaxScheme>
        <cbc:RegistrationName>Constructora &amp; Asociados</cbc:RegistrationName>
        <cbc:CompanyID schemeID="3" schemeName="31">800111222-3</cbc:CompanyID>
      </cac:PartyTaxScheme>
    </cac:Party>
  </cac:AccountingCustomerParty>
  <cac:TaxTotal><cbc:TaxAmount currencyID="COP">950000.00</cbc:TaxAmount></cac:TaxTotal>
  <cac:LegalMonetaryTotal>
    <cbc:LineExtensionAmount currencyID="COP">5000000.00</cbc:LineExtensionAmount>
    <cbc:TaxExclusiveAmount currencyID="COP">5000000.00</cbc:TaxExclusiveAmount>
    <cbc:TaxInclusiveAmount currencyID="COP">5950000.00</cbc:TaxInclusiveAmount>
    <cbc:PayableAmount currencyID="COP">5950000.00</cbc:PayableAmount>
  </cac:LegalMonetaryTotal>
  <cac:InvoiceLine>
    <cbc:ID>1</cbc:ID>
    <cac:TaxTotal><cbc:TaxAmount currencyID="COP">950000.00</cbc:TaxAmount></cac:TaxTotal>
  </cac:InvoiceLine>
</Invoice>`;

const CONTENEDOR = `<?xml version="1.0" encoding="UTF-8"?>
<AttachedDocument xmlns="urn:oasis:names:specification:ubl:schema:xsd:AttachedDocument-2" xmlns:cac="urn:oasis:names:specification:ubl:schema:xsd:CommonAggregateComponents-2" xmlns:cbc="urn:oasis:names:specification:ubl:schema:xsd:CommonBasicComponents-2">
  <cbc:ID>AD-77</cbc:ID>
  <cac:SenderParty><cac:PartyTaxScheme><cbc:CompanyID>999</cbc:CompanyID></cac:PartyTaxScheme></cac:SenderParty>
  <cac:Attachment>
    <cac:ExternalReference>
      <cbc:MimeCode>text/xml</cbc:MimeCode>
      <cbc:Description><![CDATA[${INVOICE}]]></cbc:Description>
    </cac:ExternalReference>
  </cac:Attachment>
</AttachedDocument>`;

describe("lector de facturas electrónicas DIAN (F1.5.2)", () => {
  it("lee una Invoice directa", () => {
    const f = parsearFacturaDian(INVOICE);
    expect(f).toMatchObject({
      tipo: "factura",
      numero: "SEL1234",
      cufe: "abc123cufe",
      fecha: "2026-11-20",
      vencimiento: "2026-12-20",
      emisorNit: "901234567",
      emisorNombre: "SELECTA EVENTOS S.A.S.",
      clienteNit: "800111222",
      clienteNombre: "Constructora & Asociados",
      base: 5000000,
      impuestos: 950000,
      total: 5950000,
      moneda: "COP",
    });
  });

  it("saca la factura del AttachedDocument (contenedor con CDATA)", () => {
    const f = parsearFacturaDian(CONTENEDOR);
    expect(f.numero).toBe("SEL1234");
    expect(f.emisorNit).toBe("901234567");
    expect(f.total).toBe(5950000);
  });

  it("también con la factura escapada en vez de CDATA", () => {
    const escapada = INVOICE.replace(/&amp;/g, "&amp;amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
    const xml = CONTENEDOR.replace(/<!\[CDATA\[[\s\S]*\]\]>/, escapada);
    const f = parsearFacturaDian(xml);
    expect(f.numero).toBe("SEL1234");
    expect(f.clienteNombre).toBe("Constructora & Asociados");
  });

  it("sin totales de impuesto suma los TaxTotal del encabezado, no los de las líneas", () => {
    const sin = INVOICE.replace(/<cbc:TaxExclusiveAmount[^\n]*\n/, "").replace(/<cbc:TaxInclusiveAmount[^\n]*\n/, "");
    expect(parsearFacturaDian(sin).impuestos).toBe(950000);
  });

  it("reconoce notas crédito y normaliza NIT y días de crédito", () => {
    expect(parsearFacturaDian(INVOICE.replace(/Invoice/g, "CreditNote")).tipo).toBe("nota_credito");
    expect(normalizarNit("900.123.456-7")).toBe("900123456");
    expect(diasCredito("2026-11-20", "2026-12-20")).toBe(30);
    expect(diasCredito("2026-11-20", null)).toBe(0);
  });
});

const COMPRA = `<Invoice xmlns:cac="c" xmlns:cbc="b">
  <cbc:ID>FE-881</cbc:ID>
  <cbc:IssueDate>2026-11-02</cbc:IssueDate>
  <cac:AccountingSupplierParty><cac:Party><cac:PartyTaxScheme><cbc:RegistrationName>Lácteos del Valle</cbc:RegistrationName><cbc:CompanyID>890900111-1</cbc:CompanyID></cac:PartyTaxScheme></cac:Party></cac:AccountingSupplierParty>
  <cac:AccountingCustomerParty><cac:Party><cac:PartyTaxScheme><cbc:RegistrationName>SELECTA</cbc:RegistrationName><cbc:CompanyID>901234567</cbc:CompanyID></cac:PartyTaxScheme></cac:Party></cac:AccountingCustomerParty>
  <cac:PaymentMeans><cbc:ID>2</cbc:ID><cbc:PaymentMeansCode>ZZZ</cbc:PaymentMeansCode><cbc:PaymentDueDate>2026-12-02</cbc:PaymentDueDate></cac:PaymentMeans>
  <cac:LegalMonetaryTotal><cbc:TaxExclusiveAmount>100000</cbc:TaxExclusiveAmount><cbc:TaxInclusiveAmount>119000</cbc:TaxInclusiveAmount><cbc:PayableAmount>119000</cbc:PayableAmount></cac:LegalMonetaryTotal>
  <cac:InvoiceLine>
    <cbc:ID>1</cbc:ID>
    <cbc:InvoicedQuantity unitCode="KGM">2.5</cbc:InvoicedQuantity>
    <cbc:LineExtensionAmount currencyID="COP">60000.00</cbc:LineExtensionAmount>
    <cac:TaxTotal><cbc:TaxAmount currencyID="COP">11400.00</cbc:TaxAmount><cac:TaxSubtotal><cbc:TaxAmount>11400.00</cbc:TaxAmount><cac:TaxCategory><cbc:Percent>19.00</cbc:Percent></cac:TaxCategory></cac:TaxSubtotal></cac:TaxTotal>
    <cac:Item><cbc:Description>QUESO MOZZARELLA BLOQUE</cbc:Description><cac:SellersItemIdentification><cbc:ID>QM-01</cbc:ID></cac:SellersItemIdentification></cac:Item>
    <cac:Price><cbc:PriceAmount currencyID="COP">24000.00</cbc:PriceAmount><cbc:BaseQuantity unitCode="KGM">1</cbc:BaseQuantity></cac:Price>
  </cac:InvoiceLine>
  <cac:InvoiceLine>
    <cbc:ID>2</cbc:ID>
    <cbc:InvoicedQuantity unitCode="94">10</cbc:InvoicedQuantity>
    <cbc:LineExtensionAmount>40000</cbc:LineExtensionAmount>
    <cac:Item><cbc:Description>CREMA DE LECHE 1L</cbc:Description></cac:Item>
    <cac:Price><cbc:PriceAmount>4000</cbc:PriceAmount></cac:Price>
  </cac:InvoiceLine>
</Invoice>`;

describe("líneas y forma de pago de una factura de compra", () => {
  it("saca cada producto con cantidad, unidad, precio e IVA", () => {
    const f = parsearFacturaDian(COMPRA);
    expect(f.formaPago).toBe("credito");
    expect(f.vencimiento).toBe("2026-12-02");
    expect(f.emisorNit).toBe("890900111");
    expect(f.lineas).toEqual([
      { linea: 1, codigo: "QM-01", descripcion: "QUESO MOZZARELLA BLOQUE", cantidad: 2.5, unidad: "KGM", precioUnitario: 24000, subtotal: 60000, ivaPct: 19, impuestos: 11400 },
      { linea: 2, codigo: null, descripcion: "CREMA DE LECHE 1L", cantidad: 10, unidad: "94", precioUnitario: 4000, subtotal: 40000, ivaPct: null, impuestos: null },
    ]);
  });
});

describe("contenedor DIAN con productos (formato real de proveedores)", () => {
  it("no corta la factura en el primer <cbc:Description> de un producto", () => {
    const contenedor = `<?xml version="1.0"?><AttachedDocument xmlns:cac="c" xmlns:cbc="b"><cbc:ID>1</cbc:ID>
      <cac:Attachment><cac:ExternalReference><cbc:MimeCode>text/xml</cbc:MimeCode><cbc:EncodingCode>UTF-8</cbc:EncodingCode>
      <cbc:Description><![CDATA[${COMPRA}]]></cbc:Description></cac:ExternalReference></cac:Attachment></AttachedDocument>`;
    const f = parsearFacturaDian(contenedor);
    expect(f.numero).toBe("FE-881");
    expect(f.lineas.map((l) => l.descripcion)).toEqual(["QUESO MOZZARELLA BLOQUE", "CREMA DE LECHE 1L"]);
  });
});

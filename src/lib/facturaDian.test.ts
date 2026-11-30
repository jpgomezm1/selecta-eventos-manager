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

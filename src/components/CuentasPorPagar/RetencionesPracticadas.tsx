import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Download } from "lucide-react";
import * as XLSX from "xlsx";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { EstadoError } from "@/components/EstadoError";
import { retencionesPracticadas } from "@/integrations/supabase/apiCuentasPorPagar";
import { formatCOP, formatFecha } from "@/lib/formato";
import { LABEL_RETENCION, TIPOS_RETENCION } from "@/lib/pagoProveedor";

const mesActual = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
};
const rangoMes = (mes: string): [string, string] => {
  const [y, m] = mes.split("-").map(Number);
  const fin = new Date(y, m, 0).getDate();
  return [`${mes}-01`, `${mes}-${String(fin).padStart(2, "0")}`];
};

/**
 * Retenciones que practicó Selecta a sus proveedores (B2), por mes: lo que hay que declarar y pagar a
 * la DIAN y al municipio, y la base de los certificados a cada proveedor.
 */
export default function RetencionesPracticadas() {
  const [mes, setMes] = useState(mesActual());
  const rango = rangoMes(mes);
  const { data = [], isLoading, error, refetch } = useQuery({
    queryKey: ["retenciones-practicadas", mes],
    queryFn: () => retencionesPracticadas(rango[0], rango[1]),
  });
  const totales = useMemo(
    () => Object.fromEntries(TIPOS_RETENCION.map((t) => [t, data.filter((r) => r.tipo === t).reduce((a, r) => a + r.valor, 0)])),
    [data]
  );

  const exportar = () => {
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(
      wb,
      XLSX.utils.json_to_sheet(
        data.map((r) => ({
          Fecha: r.fecha,
          Empresa: r.empresa ?? "",
          Proveedor: r.proveedor,
          NIT: r.nit ?? "",
          Factura: r.numero_factura ?? "",
          Impuesto: LABEL_RETENCION[r.tipo],
          Base: r.base == null ? "" : Math.round(r.base),
          "Tarifa %": r.tarifa ?? "",
          Valor: Math.round(r.valor),
        }))
      ),
      "Retenciones practicadas"
    );
    XLSX.writeFile(wb, `retenciones-practicadas-${mes}.xlsx`);
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <Label htmlFor="rp-mes" className="text-xs text-muted-foreground">Mes</Label>
          <Input id="rp-mes" type="month" value={mes} onChange={(e) => setMes(e.target.value)} className="w-44" />
        </div>
        <p className="text-sm tabular-nums">
          {TIPOS_RETENCION.map((t, i) => (
            <span key={t}>
              {i > 0 && " · "}
              {LABEL_RETENCION[t]} <strong>{formatCOP(totales[t])}</strong>
            </span>
          ))}
        </p>
        <Button size="sm" variant="outline" disabled={data.length === 0} onClick={exportar}>
          <Download className="mr-1.5 h-4 w-4" /> Excel
        </Button>
      </div>
      {error ? (
        <EstadoError titulo="No se pudieron cargar las retenciones" error={error} onRetry={() => refetch()} />
      ) : isLoading ? (
        <p className="py-6 text-center text-sm text-muted-foreground">Cargando…</p>
      ) : data.length === 0 ? (
        <p className="border-y border-border py-10 text-center text-sm text-muted-foreground">
          No se practicaron retenciones en {formatFecha(rango[0])} – {formatFecha(rango[1])}.
        </p>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-border text-left text-[12px] text-muted-foreground">
                <th className="h-9 px-2 font-medium">Fecha</th>
                <th className="h-9 px-2 font-medium">Proveedor</th>
                <th className="h-9 px-2 font-medium">Impuesto</th>
                <th className="h-9 px-2 text-right font-medium">Base</th>
                <th className="h-9 px-2 text-right font-medium">Tarifa</th>
                <th className="h-9 px-2 text-right font-medium">Valor</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border border-b border-border">
              {data.map((r) => (
                <tr key={r.id}>
                  <td className="px-2 py-2 tabular-nums">{formatFecha(r.fecha)}</td>
                  <td className="px-2 py-2">
                    {r.proveedor}
                    <span className="block text-[12px] text-muted-foreground">
                      {[r.nit && `NIT ${r.nit}`, r.numero_factura && `Factura ${r.numero_factura}`].filter(Boolean).join(" · ")}
                    </span>
                  </td>
                  <td className="px-2 py-2">{LABEL_RETENCION[r.tipo]}</td>
                  <td className="px-2 py-2 text-right tabular-nums">{r.base == null ? "—" : formatCOP(r.base)}</td>
                  <td className="px-2 py-2 text-right tabular-nums">{r.tarifa == null ? "—" : `${r.tarifa.toLocaleString("es-CO")} %`}</td>
                  <td className="px-2 py-2 text-right font-medium tabular-nums">{formatCOP(r.valor)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

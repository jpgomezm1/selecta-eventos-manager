import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { ChevronDown, Download } from "lucide-react";
import * as XLSX from "xlsx";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { EstadoError } from "@/components/EstadoError";
import { rpc } from "@/integrations/supabase/rpc";
import { useParametro } from "@/hooks/useParametro";
import { contar, formatCOP, formatFecha } from "@/lib/formato";
import { cn } from "@/lib/utils";

interface Linea {
  comercial_id: string | null;
  comercial_nombre: string | null;
  factura_id: string;
  numero: string;
  cliente_nombre: string;
  evento_nombre: string | null;
  abono_fecha: string;
  abono_tipo: string;
  cobrado: number;
  base: number;
  pct: number;
  comision: number;
}

const mesActual = () => new Date().toISOString().slice(0, 7);

/**
 * Comisiones (F1.6.5): liquidación mensual por comercial sobre lo cobrado
 * (abonos del mes en facturas de sus eventos). % y base en Parámetros. El
 * comercial ve lo suyo; finanzas y administración, todo, con export a Excel.
 */
export function ComisionesPanel() {
  const [mes, setMes] = useState(mesActual());
  const [abierto, setAbierto] = useState<string | null>(null);
  const pct = Number(useParametro("comision_pct", 3));
  const sinIva = Number(useParametro("comision_base_sin_iva", 1)) === 1;
  const { data = [], isLoading, error, refetch } = useQuery({
    queryKey: ["comisiones", mes],
    queryFn: async () =>
      ((await rpc<Linea[]>("fn_comisiones_detalle", { p_mes: `${mes}-01` })) ?? []).map((l) => ({
        ...l,
        cobrado: Number(l.cobrado),
        base: Number(l.base),
        pct: Number(l.pct),
        comision: Number(l.comision),
      })),
  });

  const grupos = useMemo(() => {
    const m = new Map<string, { nombre: string; lineas: Linea[]; cobrado: number; base: number; comision: number }>();
    for (const l of data) {
      const k = l.comercial_id ?? "__sin__";
      const g = m.get(k) ?? { nombre: l.comercial_nombre ?? (l.comercial_id ? "Comercial sin perfil" : "Sin comercial (no comisiona)"), lineas: [], cobrado: 0, base: 0, comision: 0 };
      g.lineas.push(l);
      g.cobrado += l.cobrado;
      g.base += l.base;
      g.comision += l.comision;
      m.set(k, g);
    }
    return [...m.entries()].sort((a, b) => b[1].comision - a[1].comision);
  }, [data]);

  const total = grupos.reduce((s, [, g]) => s + g.comision, 0);

  const exportar = () => {
    const wb = XLSX.utils.book_new();
    const resumen = grupos.map(([, g]) => ({
      Comercial: g.nombre,
      "Abonos": g.lineas.length,
      "Cobrado": Math.round(g.cobrado),
      [sinIva ? "Base sin IVA" : "Base"]: Math.round(g.base),
      "Comisión": Math.round(g.comision),
    }));
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(resumen), "Resumen");
    const detalle = data.map((l) => ({
      Comercial: l.comercial_nombre ?? "Sin comercial",
      Factura: l.numero,
      Cliente: l.cliente_nombre,
      Evento: l.evento_nombre ?? "",
      "Fecha del abono": l.abono_fecha,
      Tipo: l.abono_tipo,
      Cobrado: Math.round(l.cobrado),
      Base: Math.round(l.base),
      "%": l.pct,
      Comisión: Math.round(l.comision),
    }));
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(detalle), "Detalle");
    XLSX.writeFile(wb, `comisiones-${mes}.xlsx`);
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-3">
          <div className="flex items-center gap-2">
            <Label htmlFor="comisiones-mes" className="text-[13px] font-normal text-muted-foreground">Mes</Label>
            <Input id="comisiones-mes" type="month" className="h-9 w-44" value={mes} onChange={(e) => setMes(e.target.value || mesActual())} />
          </div>
          <p className="text-[12px] text-muted-foreground">
          {pct}% sobre lo cobrado {sinIva ? "sin IVA" : "con IVA"} · se cambia en Parámetros
          </p>
        </div>
        <Button variant="ghost" size="sm" disabled={data.length === 0} onClick={exportar}>
          <Download className="mr-2 h-4 w-4" />Exportar Excel
        </Button>
      </div>

      {error ? (
        <EstadoError titulo="No se pudieron calcular las comisiones" error={error} onRetry={() => refetch()} />
      ) : isLoading ? (
        <p className="py-10 text-center text-sm text-muted-foreground">Calculando…</p>
      ) : grupos.length === 0 ? (
        <p className="border-y border-border py-10 text-center text-sm text-muted-foreground">No hay abonos registrados en ese mes.</p>
      ) : (
        <div className="divide-y divide-border border-y border-border">
          {grupos.map(([k, g]) => (
            <div key={k}>
              <button
                type="button"
                className="flex w-full flex-wrap items-center gap-x-3 gap-y-1 px-2 py-2.5 text-left hover:bg-muted/40"
                aria-expanded={abierto === k}
                onClick={() => setAbierto(abierto === k ? null : k)}
              >
                <ChevronDown className={cn("h-4 w-4 text-muted-foreground transition-transform", abierto === k && "rotate-180")} />
                <span className="min-w-0 flex-1 text-[14px] font-medium">{g.nombre}</span>
                <span className="order-last w-full pl-7 text-[12px] tabular-nums text-muted-foreground sm:order-none sm:w-auto sm:pl-0">{contar(g.lineas.length, "abono")} · cobrado {formatCOP(g.cobrado)} · base {formatCOP(g.base)}</span>
                <span className="text-right font-semibold tabular-nums sm:w-32">{formatCOP(g.comision)}</span>
              </button>
              {abierto === k && (
                <div className="overflow-x-auto pb-3 pl-9 pr-2">
                  <table className="w-full text-xs">
                    <thead>
                      <tr className="text-left text-muted-foreground">
                        <th className="py-1 font-medium">Factura</th>
                        <th className="py-1 font-medium">Cliente · evento</th>
                        <th className="py-1 font-medium">Abono</th>
                        <th className="py-1 text-right font-medium">Cobrado</th>
                        <th className="py-1 text-right font-medium">Base</th>
                        <th className="py-1 text-right font-medium">Comisión</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-border">
                      {g.lineas.map((l, i) => (
                        <tr key={i}>
                          <td className="py-1">{l.numero}</td>
                          <td className="py-1">{l.cliente_nombre}{l.evento_nombre ? ` · ${l.evento_nombre}` : ""}</td>
                          <td className="py-1">{formatFecha(l.abono_fecha)}{l.abono_tipo !== "pago" ? ` · ${l.abono_tipo}` : ""}</td>
                          <td className="py-1 text-right tabular-nums">{formatCOP(l.cobrado)}</td>
                          <td className="py-1 text-right tabular-nums">{formatCOP(l.base)}</td>
                          <td className="py-1 text-right tabular-nums">{formatCOP(l.comision)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          ))}
          <div className="flex items-center justify-between px-2 py-3">
            <span className="text-[13px] font-medium text-muted-foreground">Total comisiones del mes</span>
            <span className="font-serif text-lg tabular-nums">{formatCOP(total)}</span>
          </div>
        </div>
      )}
    </div>
  );
}

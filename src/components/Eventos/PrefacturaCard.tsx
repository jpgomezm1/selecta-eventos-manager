import { CheckCircle, Clock } from "lucide-react";
import type { Prefactura } from "@/integrations/supabase/apiFacturacionEvento";
import { formatCOP } from "@/lib/formato";

/** F1.5.1 · prefactura del evento: IVA según el modo de la cotización, anticipos y saldo. */
export function PrefacturaCard({ p }: { p: Prefactura }) {
  const etiquetaIva =
    p.modo_iva === "incluido" ? `IVA ${p.iva_pct}% (incluido en el total)` : p.modo_iva === "no_aplica" ? "IVA (no aplica)" : `IVA ${p.iva_pct}%`;
  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
        <h3 className="text-[14px] font-semibold text-foreground">Prefactura</h3>
        {p.lista ? (
          <span className="inline-flex items-center gap-1.5 text-[12.5px] text-primary">
            <CheckCircle className="h-3.5 w-3.5" />
            Lista para facturar
          </span>
        ) : (
          <span className="inline-flex items-center gap-1.5 text-[12.5px] text-muted-foreground">
            <Clock className="h-3.5 w-3.5" />
            Preliminar: se cierra cuando el evento quede cerrado
          </span>
        )}
      </div>
      <dl className="grid grid-cols-[1fr_auto] gap-x-6 gap-y-1.5 text-[13px] tabular-nums">
        <dt className="text-muted-foreground">Subtotal</dt>
        <dd className="text-right">{formatCOP(p.subtotal)}</dd>
        <dt className="text-muted-foreground">{etiquetaIva}</dt>
        <dd className="text-right">{p.modo_iva === "no_aplica" ? "—" : formatCOP(p.iva)}</dd>
        <dt className="font-medium">Total</dt>
        <dd className="text-right font-medium">{formatCOP(p.total)}</dd>
        <dt className="text-muted-foreground">Anticipos abonados</dt>
        <dd className="text-right">− {formatCOP(p.anticipos)}</dd>
        <dt className="border-t border-border pt-1.5 font-semibold">Saldo a cobrar</dt>
        <dd className="border-t border-border pt-1.5 text-right font-semibold text-foreground">{formatCOP(p.saldo)}</dd>
      </dl>
    </div>
  );
}

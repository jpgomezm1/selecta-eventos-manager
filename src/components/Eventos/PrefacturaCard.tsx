import { CheckCircle, Clock } from "lucide-react";
import { Card } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import type { Prefactura } from "@/integrations/supabase/apiFacturacionEvento";
import { formatCOP } from "@/lib/formato";

/** F1.5.1 · prefactura del evento: IVA según el modo de la cotización, anticipos y saldo. */
export function PrefacturaCard({ p }: { p: Prefactura }) {
  const etiquetaIva =
    p.modo_iva === "incluido" ? `IVA ${p.iva_pct}% (incluido en el total)` : p.modo_iva === "no_aplica" ? "IVA (no aplica)" : `IVA ${p.iva_pct}%`;
  return (
    <Card className="space-y-3 p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="kicker text-muted-foreground">Prefactura</p>
        {p.lista ? (
          <Badge variant="outline" className="border-primary/40 font-normal text-primary">
            <CheckCircle className="mr-1 h-3.5 w-3.5" />
            Lista para facturar
          </Badge>
        ) : (
          <Badge variant="outline" className="font-normal text-muted-foreground">
            <Clock className="mr-1 h-3.5 w-3.5" />
            Preliminar: se cierra cuando el evento quede cerrado
          </Badge>
        )}
      </div>
      <dl className="grid grid-cols-[1fr_auto] gap-x-6 gap-y-1.5 text-sm tabular-nums">
        <dt className="text-muted-foreground">Subtotal</dt>
        <dd className="text-right">{formatCOP(p.subtotal)}</dd>
        <dt className="text-muted-foreground">{etiquetaIva}</dt>
        <dd className="text-right">{p.modo_iva === "no_aplica" ? "—" : formatCOP(p.iva)}</dd>
        <dt className="font-medium">Total</dt>
        <dd className="text-right font-medium">{formatCOP(p.total)}</dd>
        <dt className="text-muted-foreground">Anticipos abonados</dt>
        <dd className="text-right">− {formatCOP(p.anticipos)}</dd>
        <dt className="border-t border-border pt-1.5 font-semibold">Saldo a cobrar</dt>
        <dd className="border-t border-border pt-1.5 text-right font-semibold text-primary">{formatCOP(p.saldo)}</dd>
      </dl>
    </Card>
  );
}

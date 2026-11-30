import { Card } from "@/components/ui/card";
import type { FacturaCartera } from "@/types/cartera";
import { formatCOP } from "@/lib/formato";
import { cn } from "@/lib/utils";

export const SIN_COMERCIAL = "__sin__";

/** F1.5.6 · cartera agrupada por el comercial del evento facturado. */
export function CarteraPorComercial({
  facturas,
  seleccionado,
  onSeleccionar,
}: {
  facturas: FacturaCartera[];
  seleccionado: string | null;
  onSeleccionar: (id: string | null) => void;
}) {
  const vivas = facturas.filter((f) => !f.anulada && f.saldo > 0.5);
  const grupos = new Map<string, { nombre: string; facturas: number; saldo: number; vencido: number; retenido: number }>();
  for (const f of vivas) {
    const id = f.comercial_id ?? SIN_COMERCIAL;
    const g = grupos.get(id) ?? { nombre: f.comercial_nombre ?? (f.comercial_id ? "Comercial sin perfil" : "Sin comercial (factura sin evento)"), facturas: 0, saldo: 0, vencido: 0, retenido: 0 };
    g.facturas += 1;
    g.saldo += f.saldo;
    if (f.dias_mora > 0) g.vencido += f.saldo;
    g.retenido += f.retenido ?? 0;
    grupos.set(id, g);
  }
  const filas = [...grupos.entries()].sort((a, b) => b[1].saldo - a[1].saldo);
  if (filas.length === 0) return null;

  return (
    <Card className="overflow-hidden">
      <div className="flex items-center justify-between border-b border-border px-4 py-2">
        <span className="kicker text-muted-foreground">Cartera por comercial</span>
        {seleccionado && (
          <button type="button" className="text-xs text-muted-foreground underline underline-offset-2 hover:text-foreground" onClick={() => onSeleccionar(null)}>
            Ver todos
          </button>
        )}
      </div>
      <div className="overflow-x-auto">
        <table className="w-full text-sm">
          <thead>
            <tr className="text-left text-xs text-muted-foreground">
              <th className="px-4 py-2 font-medium">Comercial</th>
              <th className="px-4 py-2 text-right font-medium">Facturas</th>
              <th className="px-4 py-2 text-right font-medium">Saldo</th>
              <th className="px-4 py-2 text-right font-medium">Vencido</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-border">
            {filas.map(([id, g]) => (
              <tr key={id} className={cn("cursor-pointer hover:bg-muted/30", seleccionado === id && "bg-primary/5")}>
                <td className="px-4 py-2">
                  <button type="button" className="text-left font-medium hover:underline" aria-pressed={seleccionado === id} onClick={() => onSeleccionar(seleccionado === id ? null : id)}>
                    {g.nombre}
                  </button>
                </td>
                <td className="px-4 py-2 text-right tabular-nums">{g.facturas}</td>
                <td className="px-4 py-2 text-right tabular-nums">{formatCOP(g.saldo)}</td>
                <td className={cn("px-4 py-2 text-right tabular-nums", g.vencido > 0 && "text-warning")}>{formatCOP(g.vencido)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </Card>
  );
}

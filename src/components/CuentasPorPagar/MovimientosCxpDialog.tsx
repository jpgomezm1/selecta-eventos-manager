import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import {
  deshacerPagoCxp,
  movimientosCxp,
  type CuentaPorPagar,
  type MovimientoCxp,
} from "@/integrations/supabase/apiCuentasPorPagar";
import { confirmar } from "@/lib/confirmar";
import { mensajeError } from "@/lib/errores";
import { formatCOP, formatFecha } from "@/lib/formato";

const TIPO: Record<MovimientoCxp["tipo"], string> = {
  pago: "Pago",
  retefuente: "ReteFuente",
  reteica: "ReteICA",
  reteiva: "ReteIVA",
  nota_credito: "Nota crédito",
};

/** Pagos, retenciones y notas crédito de una cuenta por pagar (B2). Deshacer quita todo el pago. */
export default function MovimientosCxpDialog({ c, puedeDeshacer, onClose }: { c: CuentaPorPagar; puedeDeshacer: boolean; onClose: () => void }) {
  const qc = useQueryClient();
  const { data = [], isLoading } = useQuery({ queryKey: ["cxp-movimientos", c.id], queryFn: () => movimientosCxp(c.id) });
  const deshacer = useMutation({
    mutationFn: (grupo: string) => deshacerPagoCxp(grupo),
    onSuccess: () => {
      toast.success("Pago deshecho");
      qc.invalidateQueries({ queryKey: ["cxp"] });
      qc.invalidateQueries({ queryKey: ["cxp-movimientos", c.id] });
    },
    onError: (e) => toast.error("No se pudo deshacer", { description: mensajeError(e) }),
  });
  const grupos = [...new Set(data.map((m) => m.pago_grupo))];

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-w-lg">
        <DialogHeader>
          <DialogTitle className="text-base">
            Pagos de {c.proveedor}{c.numero_factura ? ` · factura ${c.numero_factura}` : ""}
          </DialogTitle>
          <DialogDescription>
            {formatCOP(c.monto)} · pagado {formatCOP(c.pagado)}
            {c.retenido > 0 && ` · retenido ${formatCOP(c.retenido)}`}
            {c.nota_credito > 0 && ` · notas crédito ${formatCOP(c.nota_credito)}`} · falta {formatCOP(c.saldo)}
          </DialogDescription>
        </DialogHeader>
        {isLoading ? (
          <p className="py-6 text-center text-sm text-muted-foreground">Cargando…</p>
        ) : data.length === 0 ? (
          <p className="py-6 text-center text-sm text-muted-foreground">Todavía no tiene pagos.</p>
        ) : (
          <ul className="divide-y divide-border rounded-md border border-border">
            {grupos.map((g) => {
              const filas = data.filter((m) => m.pago_grupo === g);
              const conciliado = filas.some((m) => m.conciliado);
              return (
                <li key={g} className="space-y-1 px-3 py-2.5 text-sm">
                  {filas.map((m) => (
                    <div key={m.id} className="flex flex-wrap items-baseline gap-x-3">
                      <span className="w-20 tabular-nums text-muted-foreground">{formatFecha(m.fecha)}</span>
                      <span className="min-w-0 flex-1">
                        {TIPO[m.tipo]}
                        <span className="text-muted-foreground">
                          {m.tipo === "pago" && m.metodo ? ` · ${m.metodo}` : ""}
                          {m.tarifa != null ? ` · ${m.tarifa.toLocaleString("es-CO")} %` : ""}
                          {m.nota_credito ? ` · ${m.nota_credito}` : ""}
                          {m.notas && m.tipo === "pago" ? ` · ${m.notas}` : ""}
                        </span>
                      </span>
                      <span className="tabular-nums">{formatCOP(m.monto)}</span>
                    </div>
                  ))}
                  <div className="flex justify-end gap-2 text-[12px] text-muted-foreground">
                    {conciliado ? (
                      <span>Conciliado con el banco</span>
                    ) : (
                      puedeDeshacer && (
                        <Button
                          size="sm"
                          variant="ghost"
                          className="h-7 text-[12px]"
                          disabled={deshacer.isPending}
                          onClick={async () => {
                            const total = filas.reduce((a, m) => a + m.monto, 0);
                            const ok = await confirmar({
                              title: `¿Deshacer el pago de ${formatCOP(total)} del ${formatFecha(filas[0].fecha)}?`,
                              description: "Se quitan el pago, sus retenciones y las notas crédito aplicadas, en todas las facturas que cubrió.",
                              confirmText: "Deshacer",
                              destructive: true,
                            });
                            if (ok) deshacer.mutate(g);
                          }}
                        >
                          Deshacer este pago
                        </Button>
                      )
                    )}
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </DialogContent>
    </Dialog>
  );
}

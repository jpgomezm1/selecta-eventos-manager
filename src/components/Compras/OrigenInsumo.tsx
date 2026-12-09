import { useState } from "react";
import { Link } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { Info } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { origenInsumoCompra } from "@/integrations/supabase/apiCompras";
import { formatCantidad, formatFecha } from "@/lib/formato";

/**
 * Recorrido #33 · ícono en cada línea de compra: para qué evento(s) y qué receta(s) se pide el insumo, y cuánto cada uno.
 * Sin pedido: los renglones pendientes de ese proveedor en la bandeja. Con pedido: los que quedaron en ese pedido.
 */
export function OrigenInsumo({
  ingredienteId,
  insumo,
  proveedorId = null,
  pedidoId = null,
}: {
  ingredienteId: string;
  insumo: string;
  proveedorId?: string | null;
  pedidoId?: string | null;
}) {
  const [abierto, setAbierto] = useState(false);
  const { data = [], isLoading } = useQuery({
    queryKey: ["origen-insumo", ingredienteId, proveedorId, pedidoId],
    queryFn: () => origenInsumoCompra(ingredienteId, proveedorId, pedidoId),
    enabled: abierto,
  });
  return (
    <>
      <Button
        type="button"
        size="icon"
        variant="ghost"
        className="h-6 w-6 shrink-0 text-muted-foreground hover:text-foreground"
        aria-label={`Para qué se pide ${insumo}`}
        onClick={() => setAbierto(true)}
      >
        <Info className="h-3.5 w-3.5" />
      </Button>
      <Dialog open={abierto} onOpenChange={setAbierto}>
        <DialogContent className="sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>{insumo}</DialogTitle>
            <DialogDescription>Para qué se pide y qué recetas lo usan.</DialogDescription>
          </DialogHeader>
          {isLoading ? (
            <p className="py-6 text-center text-sm text-muted-foreground">Cargando…</p>
          ) : data.length === 0 ? (
            <p className="py-6 text-center text-sm text-muted-foreground">No hay solicitudes pendientes con este insumo.</p>
          ) : (
            <ul className="max-h-[60vh] space-y-4 overflow-y-auto">
              {data.map((o) => (
                <li key={o.solicitud_id} className="space-y-1.5">
                  <div className="flex flex-wrap items-baseline justify-between gap-2">
                    <span className="text-sm font-medium text-foreground">
                      {o.evento_id ? <Link to={`/eventos/${o.evento_id}`} className="hover:underline">{o.evento}</Link> : o.evento}
                    </span>
                    <span className="text-sm tabular-nums text-foreground">
                      {formatCantidad(o.cantidad, o.unidad)} {o.unidad}
                    </span>
                  </div>
                  <p className="text-xs text-muted-foreground">
                    {o.fecha ? formatFecha(o.fecha) : "Sin fecha"}
                    {o.invitados ? ` · ${o.invitados} invitados` : ""}
                    {o.tipo === "complemento" ? " · complemento por cambios" : ""}
                    {o.notas && o.tipo === "general" ? ` · ${o.notas}` : ""}
                  </p>
                  {o.recetas.length > 0 && (
                    <ul className="divide-y divide-border border-y border-border text-[13px]">
                      {o.recetas.map((r) => (
                        <li key={r.plato} className="flex items-baseline justify-between gap-2 py-1.5">
                          <span>
                            {r.plato} <span className="text-xs text-muted-foreground">· {r.porciones} porciones</span>
                          </span>
                          <span className="tabular-nums text-muted-foreground">
                            {formatCantidad(r.cantidad, o.unidad)} {o.unidad}
                          </span>
                        </li>
                      ))}
                    </ul>
                  )}
                </li>
              ))}
            </ul>
          )}
        </DialogContent>
      </Dialog>
    </>
  );
}

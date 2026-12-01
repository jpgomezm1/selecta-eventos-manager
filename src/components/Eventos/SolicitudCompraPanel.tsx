import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { AlertTriangle, CalendarClock, Loader2, RefreshCw, ShoppingCart } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { EstadoError } from "@/components/EstadoError";
import {
  cambiarEstadoSolicitud,
  generarSolicitudCompra,
  solicitudesDelEvento,
  type EstadoSolicitudCompra,
  type SolicitudCompra,
} from "@/integrations/supabase/apiSolicitudesCompra";
import { useCan } from "@/hooks/useCan";
import { useParametro } from "@/hooks/useParametro";
import { confirmar } from "@/lib/confirmar";
import { mensajeError } from "@/lib/errores";
import { formatCOP, formatFecha, formatNumero } from "@/lib/formato";
import { cn } from "@/lib/utils";

const ESTADO: Record<EstadoSolicitudCompra, string> = {
  pendiente: "Pendiente",
  en_compra: "En compra",
  atendida: "Comprada",
  cancelada: "Cancelada",
};

function Solicitud({ s, eventoId, puedeGestionar, onChanged }: { s: SolicitudCompra; eventoId: string; puedeGestionar: boolean; onChanged?: () => void }) {
  const qc = useQueryClient();
  const cambiar = useMutation({
    mutationFn: (estado: EstadoSolicitudCompra) => cambiarEstadoSolicitud(s.id, estado),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["solicitudes-compra", eventoId] });
      onChanged?.();
    },
    onError: (e) => toast.error("No se pudo cambiar el estado", { description: mensajeError(e) }),
  });
  return (
    <div className={cn("space-y-3 rounded-md border border-border p-4", s.estado === "cancelada" && "opacity-60")}>
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <p className="font-medium">{s.tipo === "complemento" ? "Complemento" : "Solicitud del evento"}</p>
          <p className="flex items-center gap-1 text-xs text-muted-foreground">
            <CalendarClock className="h-3.5 w-3.5" />Se necesita para el {formatFecha(s.fecha_requerida)} · {s.items.length} insumos · {formatCOP(s.total)} estimado
          </p>
          {s.notas && <p className="text-xs text-muted-foreground">{s.notas}</p>}
        </div>
        <Badge variant="outline" className={cn("font-normal", s.estado === "atendida" && "border-primary/40 text-primary", s.estado === "pendiente" && "border-warning/40")}>
          {ESTADO[s.estado]}
        </Badge>
      </div>
      {s.avisos.map((a) => (
        <p key={a} className="flex items-center gap-1 text-xs text-warning"><AlertTriangle className="h-3 w-3 shrink-0" />{a}</p>
      ))}
      {s.items.length > 0 && (
        <div className="max-h-80 overflow-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="text-left text-xs text-muted-foreground">
                <th className="py-1 font-medium">Insumo</th>
                <th className="py-1 font-medium">Proveedor</th>
                <th className="py-1 text-right font-medium">Cantidad</th>
                <th className="py-1 text-right font-medium">Estimado</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {s.items.map((i) => (
                <tr key={i.id}>
                  <td className="py-1.5">{i.nombre}</td>
                  <td className="py-1.5 text-muted-foreground">{i.proveedor ?? "Sin proveedor"}</td>
                  <td className="py-1.5 text-right tabular-nums">{formatNumero(i.cantidad)} {i.unidad ?? ""}</td>
                  <td className="py-1.5 text-right tabular-nums">{formatCOP(i.cantidad * i.costo_unitario)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {puedeGestionar && s.estado !== "cancelada" && (
        <div className="flex flex-wrap justify-end gap-2">
          {s.estado === "pendiente" && (
            <>
              <Button
                size="sm"
                variant="ghost"
                disabled={cambiar.isPending}
                onClick={async () => {
                  if (await confirmar({ title: "¿Cancelar esta solicitud de compra?", confirmText: "Cancelar solicitud", destructive: true })) cambiar.mutate("cancelada");
                }}
              >
                Cancelar
              </Button>
              <Button size="sm" disabled={cambiar.isPending} onClick={() => cambiar.mutate("en_compra")}>Empezar a comprar</Button>
            </>
          )}
          {s.estado === "en_compra" && <Button size="sm" disabled={cambiar.isPending} onClick={() => cambiar.mutate("atendida")}>Marcar comprada</Button>}
          {s.estado === "atendida" && <Button size="sm" variant="ghost" disabled={cambiar.isPending} onClick={() => cambiar.mutate("en_compra")}>Reabrir</Button>}
        </div>
      )}
    </div>
  );
}

/**
 * Compras del evento (F2.2.2): las solicitudes se generan solas al congelar el
 * evento, con lo que piden sus platos y la fecha en que cocina las necesita.
 * Reemplaza la "orden de compra por evento".
 */
export default function SolicitudCompraPanel({ eventoId, estadoEvento, onChanged }: { eventoId: string; estadoEvento: string | null; onChanged?: () => void }) {
  const qc = useQueryClient();
  const can = useCan();
  const puedeGestionar = can(["admin", "compras"]);
  const puedeGenerar = can(["admin", "compras", "produccion", "comercial"]);
  const congelaDias = Number(useParametro("congelamiento_dias", 8));
  const { data = [], isLoading, error, refetch } = useQuery({ queryKey: ["solicitudes-compra", eventoId], queryFn: () => solicitudesDelEvento(eventoId) });
  const generar = useMutation({
    mutationFn: () => generarSolicitudCompra(eventoId),
    onSuccess: () => {
      toast.success("Solicitud de compra al día");
      qc.invalidateQueries({ queryKey: ["solicitudes-compra", eventoId] });
      onChanged?.();
    },
    onError: (e) => toast.error("No se pudo generar", { description: mensajeError(e) }),
  });

  if (error) return <EstadoError titulo="No se pudieron cargar las compras" error={error} onRetry={() => refetch()} />;
  if (isLoading) return <p className="py-6 text-center text-sm text-muted-foreground">Cargando…</p>;

  const vigentes = data.filter((s) => s.estado !== "cancelada");
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm text-muted-foreground">
          {vigentes.length === 0
            ? estadoEvento === "congelado" || estadoEvento === "en_ejecucion"
              ? "El evento no pidió insumos (revisa que tenga platos)."
              : `La solicitud se genera sola cuando el evento se congela (${congelaDias} días antes). Si hay que comprar antes, genérala ahora.`
            : "Se recalcula sola si cambian los platos. Compras la consolida con los demás eventos."}
        </p>
        {puedeGenerar && estadoEvento !== "cancelado" && (
          <Button size="sm" variant="outline" disabled={generar.isPending} onClick={() => generar.mutate()}>
            {generar.isPending ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : vigentes.length ? <RefreshCw className="mr-2 h-4 w-4" /> : <ShoppingCart className="mr-2 h-4 w-4" />}
            {vigentes.length ? "Recalcular" : "Generar ahora"}
          </Button>
        )}
      </div>
      {data.map((s) => (
        <Solicitud key={s.id} s={s} eventoId={eventoId} puedeGestionar={puedeGestionar} onChanged={onChanged} />
      ))}
    </div>
  );
}

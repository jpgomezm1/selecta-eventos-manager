import { useEffect, useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowRight, Clock, Pencil, RefreshCw, Route } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { useAuth } from "@/hooks/useAuth";
import { hasAnyRole } from "@/types/roles";
import { formatNumero } from "@/lib/formato";
import { mensajeError } from "@/lib/errores";
import { aInputLocal, deInputLocal, formatVentana } from "@/lib/tramos";
import { TIPO_TRAMO, ajustarVentanaTramo, generarTramos, tramosEvento, type Tramo } from "@/integrations/supabase/apiTramos";

const ESTADO: Record<Tramo["estado"], string> = {
  pendiente: "Pendiente",
  programado: "Programado",
  realizado: "Realizado",
  cancelado: "Cancelado",
};

/** F2.4.3 · los tramos que genera el sistema para el evento (ninguno olvidado, incluida la comida). */
export function TramosEventoCard({ eventoId }: { eventoId: string }) {
  const { roles } = useAuth();
  const puedeGenerar = hasAnyRole(roles, ["admin", "logistica", "bodega", "comercial"]);
  const puedeAjustar = hasAnyRole(roles, ["admin", "logistica"]);
  const qc = useQueryClient();
  const [ajuste, setAjuste] = useState<{ tramo: Tramo; inicio: string; fin: string; motivo: string } | null>(null);

  const { data: tramos = [], isLoading } = useQuery({ queryKey: ["tramos", eventoId], queryFn: () => tramosEvento(eventoId) });

  const generar = useMutation({
    mutationFn: () => generarTramos(eventoId),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["tramos", eventoId] }),
    onError: (e) => toast.error("No se pudieron generar los tramos", { description: mensajeError(e) }),
  });

  // Primera vez que se abre el evento: se generan solos.
  const generado = useRef(false);
  useEffect(() => {
    if (!isLoading && tramos.length === 0 && puedeGenerar && !generado.current) {
      generado.current = true;
      generar.mutate();
    }
  }, [isLoading, tramos.length, puedeGenerar, generar]);

  const guardarAjuste = useMutation({
    mutationFn: () => ajustarVentanaTramo(ajuste!.tramo.id, deInputLocal(ajuste!.inicio), deInputLocal(ajuste!.fin), ajuste!.motivo),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["tramos", eventoId] });
      toast.success("Ventana ajustada para este evento");
      setAjuste(null);
    },
    onError: (e) => toast.error("No se pudo ajustar la ventana", { description: mensajeError(e) }),
  });

  const activos = tramos.filter((t) => t.estado !== "cancelado");

  return (
    <div className="space-y-3 rounded-md border border-border p-4">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-1.5">
          <Route className="h-4 w-4 text-primary" strokeWidth={1.75} />
          <h3 className="font-medium text-foreground">Tramos</h3>
          <span className="text-xs text-muted-foreground">· los genera el sistema según lo que lleva el evento</span>
        </div>
        {puedeGenerar && (
          <Button size="sm" variant="ghost" disabled={generar.isPending} onClick={() => generar.mutate(undefined, { onSuccess: () => toast.success("Tramos recalculados") })}>
            <RefreshCw className={`mr-1.5 h-3.5 w-3.5 ${generar.isPending ? "animate-spin" : ""}`} /> Recalcular
          </Button>
        )}
      </div>

      {isLoading || (generar.isPending && tramos.length === 0) ? (
        <p className="text-sm italic text-muted-foreground">Generando tramos…</p>
      ) : activos.length === 0 ? (
        <p className="text-sm text-muted-foreground">Este evento no lleva nada de bodega ni comida: no hay tramos.</p>
      ) : (
        <ul className="space-y-2">
          {tramos.map((t) => (
            <li key={t.id} className={`rounded-md border border-border px-3 py-2 text-[13px] ${t.estado === "cancelado" ? "opacity-50" : ""}`}>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="font-medium">{TIPO_TRAMO[t.tipo]}</span>
                <div className="flex items-center gap-1.5">
                  <Badge variant="outline">{ESTADO[t.estado]}</Badge>
                  {puedeAjustar && t.estado !== "cancelado" && (
                    <Button
                      size="icon"
                      variant="ghost"
                      className="h-7 w-7"
                      aria-label={`Ajustar la ventana de ${TIPO_TRAMO[t.tipo]}`}
                      onClick={() => setAjuste({ tramo: t, inicio: aInputLocal(t.ventana_inicio), fin: aInputLocal(t.ventana_fin), motivo: t.motivo_ajuste ?? "" })}
                    >
                      <Pencil className="h-3.5 w-3.5" />
                    </Button>
                  )}
                </div>
              </div>
              <p className="mt-0.5 flex flex-wrap items-center gap-1 text-muted-foreground">
                {t.origen} <ArrowRight className="h-3 w-3" /> {t.destino}
              </p>
              <p className="mt-0.5 flex flex-wrap items-center gap-1">
                <Clock className="h-3 w-3 text-muted-foreground" />
                {formatVentana(t.ventana_inicio, t.ventana_fin)}
                {t.ventana_estimada && <span className="text-warning">· estimada: el evento no tiene horas</span>}
                {t.ventana_manual && <span className="text-muted-foreground">· ajustada: {t.motivo_ajuste}</span>}
              </p>
              {t.tipo !== "urgente" && (
                <p className="mt-0.5 text-muted-foreground">
                  {formatNumero(t.volumen_m3)} m³ · {formatNumero(t.peso_kg)} kg · {t.viajes} {t.viajes === 1 ? "viaje" : "viajes"}
                </p>
              )}
            </li>
          ))}
        </ul>
      )}
      <p className="text-xs text-muted-foreground">Distancia, horas y costo de cada tramo se calculan en el siguiente paso.</p>

      <Dialog open={!!ajuste} onOpenChange={(o) => !o && setAjuste(null)}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>Ajustar ventana · {ajuste ? TIPO_TRAMO[ajuste.tramo.tipo] : ""}</DialogTitle>
          </DialogHeader>
          {ajuste && (
            <div className="space-y-3 text-sm">
              <div className="grid grid-cols-2 gap-3">
                <label className="space-y-1">
                  <span className="text-xs font-medium text-muted-foreground">Desde</span>
                  <Input type="datetime-local" value={ajuste.inicio} onChange={(e) => setAjuste({ ...ajuste, inicio: e.target.value })} />
                </label>
                <label className="space-y-1">
                  <span className="text-xs font-medium text-muted-foreground">Hasta</span>
                  <Input type="datetime-local" value={ajuste.fin} onChange={(e) => setAjuste({ ...ajuste, fin: e.target.value })} />
                </label>
              </div>
              <label className="block space-y-1">
                <span className="text-xs font-medium text-muted-foreground">Motivo</span>
                <Textarea rows={2} value={ajuste.motivo} onChange={(e) => setAjuste({ ...ajuste, motivo: e.target.value })} placeholder="Ej.: el lugar no deja recoger de noche" />
              </label>
              <p className="text-xs text-muted-foreground">Hora de Colombia. El ajuste se mantiene aunque se recalculen los tramos.</p>
            </div>
          )}
          <DialogFooter>
            <Button variant="outline" onClick={() => setAjuste(null)}>Cancelar</Button>
            <Button
              disabled={!ajuste || !ajuste.inicio || !ajuste.fin || ajuste.fin <= ajuste.inicio || !ajuste.motivo.trim() || guardarAjuste.isPending}
              onClick={() => guardarAjuste.mutate()}
            >
              Guardar
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

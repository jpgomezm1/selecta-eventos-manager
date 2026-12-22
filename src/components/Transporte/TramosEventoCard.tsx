import { useEffect, useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowRight, Clock, MapPinned, Pencil, RefreshCw } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { useAuth } from "@/hooks/useAuth";
import { hasAnyRole } from "@/types/roles";
import { formatCOP, formatNumero } from "@/lib/formato";
import { mensajeError } from "@/lib/errores";
import { aInputLocal, deInputLocal, formatVentana } from "@/lib/tramos";
import { MapaTramosEvento } from "./MapaTramosEvento";
import { TIPO_TRAMO, ajustarVentanaTramo, calcularRutasEvento, generarTramos, tramosEvento, type Tramo } from "@/integrations/supabase/apiTramos";

const ESTADO: Record<Tramo["estado"], string> = {
  pendiente: "Pendiente",
  programado: "Programado",
  realizado: "Realizado",
  cancelado: "Cancelado",
};

const duracion = (min: number) => (min >= 60 ? `${Math.floor(min / 60)} h ${String(min % 60).padStart(2, "0")} min` : `${min} min`);

/** F2.4.3 · los tramos que genera el sistema para el evento (ninguno olvidado, incluida la comida). */
export function TramosEventoCard({ eventoId }: { eventoId: string }) {
  const { roles } = useAuth();
  const puedeGenerar = hasAnyRole(roles, ["admin", "logistica", "bodega", "comercial"]);
  const puedeAjustar = hasAnyRole(roles, ["admin", "logistica"]);
  const qc = useQueryClient();
  const [ajuste, setAjuste] = useState<{ tramo: Tramo; inicio: string; fin: string; motivo: string } | null>(null);

  const { data: tramos = [], isLoading } = useQuery({ queryKey: ["tramos", eventoId], queryFn: () => tramosEvento(eventoId) });

  const rutear = useMutation({
    mutationFn: (forzar: boolean) => calcularRutasEvento(eventoId, { forzar }),
    onSuccess: (r, forzar) => {
      qc.invalidateQueries({ queryKey: ["tramos", eventoId] });
      if (r.noConfigurado) toast.error("Google Maps no está disponible: no se calcularon las rutas");
      else if (forzar) toast.success(`Rutas calculadas (${r.calculados})`);
    },
    onError: (e) => toast.error("No se pudieron calcular las rutas", { description: mensajeError(e) }),
  });

  // Después de generar, se calculan las rutas de lo que cambió (lo demás no consulta a Google).
  const generar = useMutation({
    mutationFn: () => generarTramos(eventoId),
    onSuccess: async () => {
      await qc.invalidateQueries({ queryKey: ["tramos", eventoId] });
      rutear.mutate(false);
    },
    onError: (e) => toast.error("No se pudieron generar los tramos", { description: mensajeError(e) }),
  });

  // Primera vez que se abre el evento: se generan solos.
  const generado = useRef(false);
  useEffect(() => {
    if (isLoading || !puedeGenerar || generado.current) return;
    generado.current = true;
    if (tramos.length === 0) generar.mutate();
    else if (tramos.some((t) => t.estado !== "cancelado" && !["montaje", "moto", "mensajeria"].includes(t.tipo) && !t.ruta_firma)) rutear.mutate(false);
  }, [isLoading, tramos, puedeGenerar, generar, rutear]);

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
  const tarifaTotal = activos.reduce((s, t) => s + (t.tarifa ?? 0), 0);
  const costoTotal = activos.reduce((s, t) => s + (t.costo ?? 0), 0);
  const sinCosto = activos.filter((t) => !["urgente", "montaje"].includes(t.tipo) && t.tarifa == null).length;

  return (
    <section className="space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-2">
        <div>
          <h2 className="text-[15px] font-semibold text-foreground">Tramos</h2>
          <p className="text-[13px] text-muted-foreground">Los genera el sistema según lo que lleva el evento.</p>
        </div>
        {puedeGenerar && (
          <div className="-mr-2 flex gap-1">
            <Button size="sm" variant="ghost" disabled={generar.isPending} onClick={() => generar.mutate(undefined, { onSuccess: () => toast.success("Tramos recalculados") })}>
              <RefreshCw className={`mr-1.5 h-3.5 w-3.5 ${generar.isPending ? "animate-spin" : ""}`} /> Recalcular
            </Button>
            <Button size="sm" variant="ghost" disabled={rutear.isPending} onClick={() => rutear.mutate(true)}>
              <MapPinned className={`mr-1.5 h-3.5 w-3.5 ${rutear.isPending ? "animate-pulse" : ""}`} /> Rutas
            </Button>
          </div>
        )}
      </div>

      {isLoading || (generar.isPending && tramos.length === 0) ? (
        <p className="text-[13px] text-muted-foreground">Generando tramos…</p>
      ) : null}
      {activos.length > 0 && tarifaTotal > 0 && (
        <div className="flex flex-wrap items-baseline justify-between gap-2 text-[13px]">
          <span className="tabular-nums">
            Transporte calculado: <span className="font-semibold text-foreground">{formatCOP(tarifaTotal)}</span>
            <span className="text-muted-foreground"> · costo {formatCOP(costoTotal)}</span>
          </span>
          {sinCosto > 0 && <span className="text-warning">{sinCosto} {sinCosto === 1 ? "tramo" : "tramos"} sin costo (falta la ruta)</span>}
        </div>
      )}
      {activos.length > 0 && <MapaTramosEvento eventoId={eventoId} tramos={tramos} calculando={rutear.isPending || generar.isPending} />}
      {isLoading || (generar.isPending && tramos.length === 0) ? null : activos.length === 0 ? (
        // QA3 #23 · los tramos se generan cuando los abre logística, bodega o comercial: para los demás, decir eso y no "no lleva nada".
        <p className="text-[13px] text-muted-foreground">
          {puedeGenerar ? "Este evento no lleva nada de bodega ni comida: no hay tramos." : "Logística todavía no ha generado los tramos de este evento."}
        </p>
      ) : (
        <ul className="divide-y divide-border border-y border-border">
          {tramos.map((t) => (
            <li key={t.id} className={`py-3 text-[13px] ${t.estado === "cancelado" ? "opacity-50" : ""}`}>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-[13.5px] font-medium text-foreground">{TIPO_TRAMO[t.tipo]}</span>
                <div className="flex items-center gap-1.5">
                  <span className="inline-flex items-center gap-1.5 text-[12.5px] text-muted-foreground">
                    <span
                      className={`h-1.5 w-1.5 rounded-full ${t.estado === "realizado" || t.estado === "programado" ? "bg-primary" : "bg-muted-foreground/50"}`}
                      aria-hidden
                    />
                    {ESTADO[t.estado]}
                  </span>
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
              {t.ruta_nota ? (
                <p className="mt-0.5 text-warning">Sin ruta: {t.ruta_nota}</p>
              ) : t.ruta_firma && t.km != null ? (
                <p className="mt-0.5">
                  {formatNumero(t.km)} km ({formatNumero(t.km_cargado)} con carga · {formatNumero(t.km_vacio)} sin carga) ·{" "}
                  {duracion(t.minutos_conduccion ?? 0)} manejando
                </p>
              ) : t.tipo === "moto" || t.tipo === "mensajeria" ? (
                <p className="mt-0.5">
                  <span className="font-medium">Tarifa {formatCOP(t.tarifa ?? 0)}</span>
                  {t.tipo === "mensajeria" && t.costo != null && <span className="text-muted-foreground"> · costo cotizado {formatCOP(t.costo)}</span>}
                </p>
              ) : t.estado !== "cancelado" && t.tipo !== "montaje" ? (
                <p className="mt-0.5 text-muted-foreground">{rutear.isPending ? "Calculando ruta…" : "Ruta por calcular"}</p>
              ) : null}
              {t.ruta_firma && t.peajes_detalle && (
                <p className="mt-0.5">
                  Peajes: {t.peajes_detalle.peajes.length === 0
                    ? "ninguno"
                    : `${formatCOP(t.peajes_valor ?? 0)} · ${t.peajes_detalle.peajes.map((p) => `${p.nombre} ×${p.pasos}`).join(", ")}`}
                </p>
              )}
              {t.ruta_firma && t.peajes_detalle?.avisos.map((a) => (
                <p key={a} className="mt-0.5 text-warning">{a}</p>
              ))}
              {t.estado !== "cancelado" && t.tarifa != null && t.costo_detalle && t.tipo !== "moto" && t.tipo !== "mensajeria" && (
                <details className="mt-1">
                  <summary className="cursor-pointer">
                    <span className="font-medium">Tarifa {formatCOP(t.tarifa)}</span>
                    <span className="text-muted-foreground">
                      {" "}· costo {formatCOP(t.costo ?? 0)} · margen {formatNumero(t.margen_pct)} %
                      {t.recargo_mo ? " · noche, domingo o festivo" : ""}
                    </span>
                  </summary>
                  <ul className="mt-1 space-y-0.5 pl-4 text-muted-foreground">
                    <li>
                      Combustible y vehículo por km: {formatCOP(t.costo_detalle.combustible)}
                      {t.costo_detalle.km_cobrados != null && ` (${formatNumero(t.costo_detalle.km_cobrados)} km cobrados)`}
                    </li>
                    <li>Peajes: {formatCOP(t.costo_detalle.peajes)}</li>
                    <li>Conductor: {formatCOP(t.costo_detalle.conductor)}</li>
                    <li>Auxiliares: {formatCOP(t.costo_detalle.auxiliares)}</li>
                    <li>Desgaste: {formatCOP(t.costo_detalle.desgaste)}</li>
                    <li>
                      {formatNumero(t.costo_detalle.horas)} h de trabajo (manejo, cargue, descargue y espera)
                      {t.costo_detalle.cruza_zona ? " · cruza entre el Valle de Aburrá y el Oriente" : ""}
                      {t.costo_detalle.viaje_largo ? " · viaje largo" : ""}
                    </li>
                  </ul>
                </details>
              )}
            </li>
          ))}
        </ul>
      )}
      <p className="text-xs text-muted-foreground">
        Como el Excel de tarifas: km de ida × costo por km + peajes de ida y vuelta + horas × conductor, auxiliares y desgaste, más el margen
        (40 % en la misma zona, 70 % si cruza entre el Valle de Aburrá y el Oriente o pasa de 60 km; de noche, domingo o festivo la mano de obra
        va × 2,5 y el margen es 40 %). Ruta de Google con el tráfico previsto. Todo se ajusta en Parámetros.
      </p>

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
    </section>
  );
}

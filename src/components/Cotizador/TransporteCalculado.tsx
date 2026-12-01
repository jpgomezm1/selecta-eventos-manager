import { useState, type ReactNode } from "react";
import { useMutation } from "@tanstack/react-query";
import { AlertTriangle, ChevronDown, Calculator, RefreshCw, Truck } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Card } from "@/components/ui/card";
import { confirmar } from "@/lib/confirmar";
import { formatCOP, formatNumero } from "@/lib/formato";
import { mensajeError } from "@/lib/errores";
import { esCalculado, faltaMotivoTransporte, firmaGuardada, firmaTransporte, PREFIJO_CALC, type EntradasTransporte } from "@/lib/transporteCotizacion";
import { calcularTransporteCotizacion } from "@/integrations/supabase/apiTramos";
import type { CotizacionTransporteLocal } from "@/types/cotizador";

type Props = {
  entradas: EntradasTransporte;
  items: CotizacionTransporteLocal[];
  /** Cambia la lista de transportes de la opción activa. */
  onCambiar: (fn: (t: CotizacionTransporteLocal[]) => CotizacionTransporteLocal[]) => void;
  /** Selector de la tabla plana (respaldo). */
  respaldo: ReactNode;
};

/**
 * F2.4.7 · el paso Transporte calcula los tramos con el menaje, las porciones, el lugar y las horas
 * de la cotización (la misma cuenta del evento: rutas reales, peajes y la fórmula del Excel). La
 * tarifa se puede cambiar con motivo. La tabla plana queda abajo como respaldo.
 */
export function TransporteCalculado({ entradas, items, onCambiar, respaldo }: Props) {
  const [verRespaldo, setVerRespaldo] = useState(() => items.some((t) => !esCalculado(t)));
  const [sinDatos, setSinDatos] = useState<Array<{ nombre: string; cantidad: number }>>([]);
  const calculados = items.filter(esCalculado);
  const guardada = firmaGuardada(items);
  const actual = firmaTransporte(entradas);
  const desactualizado = guardada !== null && guardada !== actual;
  const sinLugar = !entradas.lugar || entradas.lugar.lat == null;

  const calcular = useMutation({
    mutationFn: () => calcularTransporteCotizacion(entradas),
    onSuccess: (r) => {
      if (r === "sin_lugar") return toast.error("Elige el lugar del evento con el buscador de Google para calcular el transporte");
      if (r === "no_configurado") return toast.error("Google Maps no está disponible: usa la tabla de respaldo");
      setSinDatos(r.sinDatos);
      onCambiar((lista) => [
        ...r.tramos.map((t) => ({
          transporte_id: `${PREFIJO_CALC}${t.tipo}`,
          lugar: t.descripcion,
          tarifa_unitaria: t.tarifa,
          cantidad: 1,
          tipo_tramo: t.tipo,
          calculo: { ...t.calculo, avisos: t.avisos },
          tarifa_calculada: t.tarifa,
          motivo_ajuste: null,
        })),
        ...lista.filter((x) => !esCalculado(x)),
      ]);
      if (r.tramos.length === 0) toast.info("Esta opción no lleva menaje ni comida: no hay tramos que calcular");
      else toast.success(`Transporte calculado: ${r.tramos.length} ${r.tramos.length === 1 ? "tramo" : "tramos"}`);
    },
    onError: (e) => toast.error("No se pudo calcular el transporte", { description: mensajeError(e) }),
  });

  const pedirCalculo = async () => {
    const ajustados = calculados.filter((t) => t.tarifa_calculada != null && t.tarifa_unitaria !== t.tarifa_calculada);
    if (
      ajustados.length > 0 &&
      !(await confirmar({
        title: "¿Recalcular el transporte?",
        description: `Se pierden ${ajustados.length === 1 ? "la tarifa cambiada a mano" : `las ${ajustados.length} tarifas cambiadas a mano`}.`,
        confirmText: "Recalcular",
      }))
    )
      return;
    calcular.mutate();
  };

  const cambiar = (id: string, campos: Partial<CotizacionTransporteLocal>) =>
    onCambiar((lista) => lista.map((x) => (x.transporte_id === id ? { ...x, ...campos } : x)));

  const total = calculados.reduce((s, t) => s + t.tarifa_unitaria * t.cantidad, 0);

  return (
    <div className="space-y-4">
      <Card className="space-y-4 p-5">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h3 className="flex items-center gap-2 font-medium">
              <Truck className="h-4 w-4 text-primary" strokeWidth={1.75} /> Transporte calculado
            </h3>
            <p className="text-[13px] text-muted-foreground">
              Con el menaje, la comida, el lugar y las horas de esta opción: rutas reales, peajes y la fórmula de tarifas.
            </p>
          </div>
          <Button onClick={pedirCalculo} disabled={calcular.isPending || sinLugar}>
            {calculados.length > 0 ? <RefreshCw className="mr-2 h-4 w-4" /> : <Calculator className="mr-2 h-4 w-4" />}
            {calcular.isPending ? "Calculando…" : calculados.length > 0 ? "Recalcular" : "Calcular transporte"}
          </Button>
        </div>

        {sinLugar && (
          <p className="flex gap-2 rounded-md border border-warning/40 bg-warning/5 p-3 text-[13px]">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-warning" />
            Para calcular, el lugar del evento tiene que estar elegido con el buscador de Google (paso de información del evento). Mientras tanto, usa la tabla de respaldo.
          </p>
        )}
        {desactualizado && (
          <p className="flex gap-2 rounded-md border border-warning/40 bg-warning/5 p-3 text-[13px]">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-warning" />
            Cambió el menaje, la comida, el lugar o las horas desde que se calculó: recalcula para que la tarifa corresponda.
          </p>
        )}
        {sinDatos.length > 0 && (
          <p className="text-[12.5px] text-warning">
            Sin ficha de embalaje (no suman volumen): {sinDatos.map((s) => `${s.nombre} (${formatNumero(s.cantidad)})`).join(", ")}.
          </p>
        )}

        {calculados.length > 0 && (
          <ul className="space-y-2">
            {calculados.map((t) => {
              const c = (t.calculo ?? {}) as Record<string, unknown>;
              const ajustado = t.tarifa_calculada != null && t.tarifa_unitaria !== t.tarifa_calculada;
              const avisos = Array.isArray(c.avisos) ? (c.avisos as string[]) : [];
              return (
                <li key={t.transporte_id} className="rounded-md border border-border p-3 text-[13px]">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="font-medium">{t.lugar}</span>
                    <div className="flex items-center gap-2">
                      <span className="text-xs text-muted-foreground">Tarifa</span>
                      <Input
                        type="number"
                        min={0}
                        step={5000}
                        className="h-8 w-32 text-right"
                        aria-label={`Tarifa de ${t.lugar}`}
                        value={t.tarifa_unitaria}
                        onChange={(e) => cambiar(t.transporte_id, { tarifa_unitaria: Math.max(0, Number(e.target.value) || 0) })}
                      />
                      <Button
                        size="sm"
                        variant="ghost"
                        className="h-8 text-muted-foreground"
                        onClick={async () => {
                          if (await confirmar({ title: `¿Quitar "${t.lugar}"?`, description: "No se cobrará este tramo en esta opción.", confirmText: "Quitar", destructive: true }))
                            onCambiar((lista) => lista.filter((x) => x.transporte_id !== t.transporte_id));
                        }}
                      >
                        Quitar
                      </Button>
                    </div>
                  </div>
                  <p className="mt-1 text-muted-foreground">
                    {formatNumero(Number(c.km_cobrados ?? c.km_ida ?? 0))} km · {formatNumero(Number(c.horas ?? 0))} h · {String(c.viajes ?? 1)}{" "}
                    {Number(c.viajes ?? 1) === 1 ? "viaje" : "viajes"} · peajes {formatCOP(Number(c.peajes ?? 0))} · margen {formatNumero(Number(c.margen_pct ?? 0))} %
                    {c.recargo_mo ? " · noche, domingo o festivo" : ""}
                  </p>
                  {ajustado && (
                    <div className="mt-2 space-y-1">
                      <p className="text-xs">
                        El sistema calculó {formatCOP(t.tarifa_calculada!)}.{" "}
                        <button type="button" className="underline" onClick={() => cambiar(t.transporte_id, { tarifa_unitaria: t.tarifa_calculada!, motivo_ajuste: null })}>
                          Volver a la calculada
                        </button>
                      </p>
                      <Input
                        className="h-8"
                        placeholder="Motivo del cambio (obligatorio)"
                        value={t.motivo_ajuste ?? ""}
                        aria-label={`Motivo del cambio de ${t.lugar}`}
                        onChange={(e) => cambiar(t.transporte_id, { motivo_ajuste: e.target.value })}
                      />
                      {!t.motivo_ajuste?.trim() && <p className="text-xs text-destructive">Escribe por qué se cambió la tarifa.</p>}
                    </div>
                  )}
                  {avisos.map((a) => (
                    <p key={a} className="mt-1 text-xs text-warning">{a}</p>
                  ))}
                </li>
              );
            })}
            <li className="flex justify-between px-1 text-[13px]">
              <span className="text-muted-foreground">Total transporte calculado</span>
              <span className="font-medium tabular-nums">{formatCOP(total)}</span>
            </li>
          </ul>
        )}
      </Card>

      <div>
        <button type="button" className="flex items-center gap-1 text-[13px] text-muted-foreground hover:text-foreground" onClick={() => setVerRespaldo((v) => !v)}>
          <ChevronDown className={`h-4 w-4 transition-transform ${verRespaldo ? "rotate-180" : ""}`} />
          Tabla de tarifas anterior (respaldo)
        </button>
        {verRespaldo && <div className="mt-3">{respaldo}</div>}
      </div>
    </div>
  );
}

/** Aviso del resumen cuando el transporte calculado quedó viejo. */
export function AvisoTransporteDesactualizado({ entradas, items, onIr }: { entradas: EntradasTransporte; items: CotizacionTransporteLocal[]; onIr: () => void }) {
  const guardada = firmaGuardada(items);
  const sinMotivo = faltaMotivoTransporte(items);
  if ((guardada === null || guardada === firmaTransporte(entradas)) && !sinMotivo) return null;
  return (
    <div className="mb-4 flex flex-wrap items-center justify-between gap-3 rounded-md border border-warning/40 bg-warning/5 p-3 text-[13px]">
      <span className="flex items-center gap-2">
        <AlertTriangle className="h-4 w-4 text-warning" />
        {sinMotivo ? "Hay una tarifa de transporte cambiada sin motivo." : "El transporte se calculó antes de los últimos cambios (menaje, comida, lugar u horas)."}
      </span>
      <Button size="sm" variant="outline" onClick={onIr}>Ir a Transporte</Button>
    </div>
  );
}

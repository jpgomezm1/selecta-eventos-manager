import { useState, type ReactNode } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { AlertTriangle, Bike, ChevronDown, Calculator, RefreshCw, Truck } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Card } from "@/components/ui/card";
import { confirmar } from "@/lib/confirmar";
import { formatCOP, formatNumero } from "@/lib/formato";
import { mensajeError } from "@/lib/errores";
import { esCalculado, faltaMotivoTransporte, firmaGuardada, firmaTransporte, PREFIJO_CALC, type EntradasTransporte } from "@/lib/transporteCotizacion";
import { calcularTransporteCotizacion, listarZonasMoto, zonaMoto } from "@/integrations/supabase/apiTramos";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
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
        ...r.tramos
          .filter((t) => !(t.tipo === "entrega_cocina" && lista.some((x) => x.tipo_tramo === "moto" || x.tipo_tramo === "mensajeria")))
          .map((t) => ({
          transporte_id: `${PREFIJO_CALC}${t.tipo}`,
          lugar: t.descripcion,
          tarifa_unitaria: t.tarifa,
          cantidad: 1,
          tipo_tramo: t.tipo,
          calculo: { ...t.calculo, avisos: t.avisos },
          tarifa_calculada: t.tarifa,
          motivo_ajuste: null,
        })),
        ...lista.filter((x) => !esCalculado(x) || x.tipo_tramo === "moto" || x.tipo_tramo === "mensajeria"),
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

        <EntregaComida entradas={entradas} items={items} onCambiar={onCambiar} />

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
                  {t.tipo_tramo === "moto" || t.tipo_tramo === "mensajeria" ? (
                    <p className="mt-1 text-muted-foreground">
                      {t.tipo_tramo === "moto" ? `Tarifa de la zona ${String(c.zona ?? "")}` : `Costo cotizado ${formatCOP(Number(c.costo ?? 0))}`}
                    </p>
                  ) : (
                  <p className="mt-1 text-muted-foreground">
                    {formatNumero(Number(c.km_cobrados ?? c.km_ida ?? 0))} km · {formatNumero(Number(c.horas ?? 0))} h · {String(c.viajes ?? 1)}{" "}
                    {Number(c.viajes ?? 1) === 1 ? "viaje" : "viajes"} · peajes {formatCOP(Number(c.peajes ?? 0))} · margen {formatNumero(Number(c.margen_pct ?? 0))} %
                    {c.recargo_mo ? " · noche, domingo o festivo" : ""}
                  </p>
                  )}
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

const NINGUNA = "__ninguna__";

/**
 * F2.4.8 · la comida puede ir en camión (lo calculado), en moto (tarifa de la zona, para To Go y
 * entregas pequeñas) o por mensajería externa (lo que cotizó la empresa de mensajería).
 */
function EntregaComida({ entradas, items, onCambiar }: Omit<Props, "respaldo">) {
  const actual = items.find((x) => x.tipo_tramo === "moto" || x.tipo_tramo === "mensajeria");
  const [modo, setModo] = useState<"camion" | "moto" | "mensajeria">((actual?.tipo_tramo as "moto" | "mensajeria") ?? "camion");
  const [zonaElegida, setZonaElegida] = useState<string>(NINGUNA);
  const [costo, setCosto] = useState(String(actual?.calculo?.costo ?? ""));
  const [tarifa, setTarifa] = useState(String(actual?.tipo_tramo === "mensajeria" ? actual.tarifa_unitaria : ""));
  const [empresa, setEmpresa] = useState(String(actual?.calculo?.empresa ?? ""));
  const { data: zonas = [] } = useQuery({ queryKey: ["zonas-moto"], queryFn: listarZonasMoto, enabled: modo === "moto" });
  const { data: sugerida } = useQuery({
    queryKey: ["zona-moto", entradas.lugar?.ciudad, entradas.lugar?.direccion],
    queryFn: () => zonaMoto(entradas.lugar?.ciudad ?? null, entradas.lugar?.direccion ?? null),
    enabled: modo === "moto" && !!entradas.lugar,
  });
  const zona = zonas.find((z) => z.id === zonaElegida) ?? sugerida ?? null;
  const pequena = entradas.menaje.length === 0 && entradas.porciones > 0;

  // Reemplaza la entrega de comida (camión, moto o mensajería) por la nueva.
  const poner = (nuevo: CotizacionTransporteLocal | null) =>
    onCambiar((lista) => [
      ...lista.filter((x) => !(esCalculado(x) && ["entrega_cocina", "moto", "mensajeria"].includes(x.tipo_tramo ?? ""))),
      ...(nuevo ? [nuevo] : []),
    ]);
  const firma = firmaTransporte(entradas);

  return (
    <div className="space-y-2 rounded-md border border-border p-3 text-[13px]">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="font-medium">Entrega de la comida</span>
        <Select value={modo} onValueChange={(v) => setModo(v as typeof modo)}>
          <SelectTrigger className="h-8 w-56" aria-label="Cómo se entrega la comida"><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value="camion">En camión (calculado)</SelectItem>
            <SelectItem value="moto">En moto (To Go, entregas pequeñas)</SelectItem>
            <SelectItem value="mensajeria">Mensajería externa</SelectItem>
          </SelectContent>
        </Select>
      </div>
      {modo === "camion" && pequena && (
        <p className="text-muted-foreground">Sin menaje y con pocas porciones: para To Go o entregas pequeñas suele ir en moto.</p>
      )}
      {modo === "camion" && actual && (
        <Button size="sm" variant="outline" onClick={() => { poner(null); toast.info("Vuelve a calcular para agregar la entrega en camión"); }}>
          Quitar {actual.lugar}
        </Button>
      )}
      {modo === "moto" && (
        <div className="flex flex-wrap items-center gap-2">
          <Select value={zonaElegida === NINGUNA && sugerida ? sugerida.id : zonaElegida} onValueChange={setZonaElegida}>
            <SelectTrigger className="h-8 w-80" aria-label="Zona de moto"><SelectValue placeholder="Zona" /></SelectTrigger>
            <SelectContent>
              {zonas.map((z) => <SelectItem key={z.id} value={z.id}>{`${z.nombre} · ${formatCOP(z.tarifa)}`}</SelectItem>)}
            </SelectContent>
          </Select>
          {!zona && <span className="text-warning">El lugar no está en ninguna zona de moto: cotiza con mensajería externa.</span>}
          <Button
            size="sm"
            disabled={!zona}
            onClick={() => {
              if (!zona) return;
              poner({
                transporte_id: `${PREFIJO_CALC}moto`, lugar: `Entrega en moto · ${zona.nombre}`, tarifa_unitaria: zona.tarifa, cantidad: 1,
                tipo_tramo: "moto", calculo: { zona: zona.nombre, costo: zona.tarifa, firma }, tarifa_calculada: zona.tarifa, motivo_ajuste: null,
              });
              toast.success(`Entrega en moto: ${formatCOP(zona.tarifa)}`);
            }}
          >
            <Bike className="mr-1.5 h-4 w-4" /> Usar moto
          </Button>
        </div>
      )}
      {modo === "mensajeria" && (
        <div className="grid gap-2 sm:grid-cols-4">
          <Input className="h-8 sm:col-span-2" placeholder="Empresa de mensajería" value={empresa} onChange={(e) => setEmpresa(e.target.value)} aria-label="Empresa de mensajería" />
          <Input className="h-8" type="number" min={0} placeholder="Costo cotizado" value={costo} onChange={(e) => setCosto(e.target.value)} aria-label="Costo cotizado por la mensajería" />
          <Input className="h-8" type="number" min={0} placeholder="Tarifa al cliente" value={tarifa} onChange={(e) => setTarifa(e.target.value)} aria-label="Tarifa al cliente" />
          <Button
            size="sm"
            className="sm:col-span-4 sm:justify-self-start"
            disabled={!(Number(costo) > 0)}
            onClick={() => {
              const t = Number(tarifa) > 0 ? Number(tarifa) : Number(costo);
              poner({
                transporte_id: `${PREFIJO_CALC}mensajeria`, lugar: `Mensajería externa${empresa.trim() ? ` · ${empresa.trim()}` : ""}`, tarifa_unitaria: t, cantidad: 1,
                tipo_tramo: "mensajeria", calculo: { costo: Number(costo), empresa: empresa.trim() || null, firma }, tarifa_calculada: null, motivo_ajuste: null,
              });
              toast.success(`Mensajería externa: ${formatCOP(t)} al cliente (costo ${formatCOP(Number(costo))})`);
            }}
          >
            Usar mensajería
          </Button>
          <p className="text-xs text-muted-foreground sm:col-span-4">Primero se cotiza con la empresa de mensajería; si la tarifa al cliente queda vacía, se cobra el costo.</p>
        </div>
      )}
    </div>
  );
}

import { mensajeError } from "@/lib/errores";
import { getRecargoPersonalEvento } from "@/integrations/supabase/apiCotizador";
import { listTercerosEvento } from "@/integrations/supabase/apiTerceros";
import { useMemo, useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { Plus, Trash2, AlertTriangle, Info } from "lucide-react";
import {
  getDatosRentabilidad,
  createCostoEvento,
  deleteCostoEvento,
  setImprevistoPct,
} from "@/integrations/supabase/apiRentabilidad";
import { getCostosPorPorcion } from "@/integrations/supabase/apiCotizador";
import {
  calcularRentabilidad,
  CATEGORIAS_COSTO,
  ESTADOS_PAGO,
  UMBRAL_MARGEN_VERDE,
  UMBRAL_MARGEN_AMARILLO,
  type EstadoPagoCosto,
} from "@/lib/rentabilidadEvento";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { useToast } from "@/hooks/use-toast";
import { cn } from "@/lib/utils";
import { formatCOP, formatNumero } from "@/lib/formato";

type Props = { eventoId: string };

const fmt = (n: number) => formatCOP(n);

const SEMAFORO_STYLE = {
  verde: "text-primary",
  amarillo: "text-warning",
  rojo: "text-destructive",
  parcial: "text-warning",
  "sin-datos": "text-muted-foreground",
} as const;

const SEMAFORO_TEXTO = {
  verde: `Margen saludable (≥ ${UMBRAL_MARGEN_VERDE}%)`,
  amarillo: `Aceptable — hay espacio para optimizar costos (≥ ${UMBRAL_MARGEN_AMARILLO}%)`,
  rojo: `Margen bajo (< ${UMBRAL_MARGEN_AMARILLO}%) — revisar antes de confirmar`,
  parcial: "Margen parcial: faltan costos por cargar, el real será menor",
  "sin-datos": "Faltan costos para calcular el margen",
} as const;

const FILA_VACIA = {
  categoria: CATEGORIAS_COSTO[0] as string,
  descripcion: "",
  proveedor: "",
  monto: "",
  estado_pago: "pendiente" as EstadoPagoCosto,
};

export default function RentabilidadPanel({ eventoId }: Props) {
  const qc = useQueryClient();
  const { toast } = useToast();
  const [nuevo, setNuevo] = useState({ ...FILA_VACIA });
  const [pctInput, setPctInput] = useState<string | null>(null);

  const { data, isLoading, error } = useQuery({
    queryKey: ["rentabilidad-evento", eventoId],
    queryFn: () => getDatosRentabilidad(eventoId),
    retry: false,
    // El margen depende de muchas pantallas (cambios, horas del personal, compras, devolución):
    // siempre se vuelve a pedir al abrir la pestaña para no mostrar un número viejo.
    staleTime: 0,
    refetchOnMount: "always",
  });

  const { data: costoPorPlato } = useQuery({ queryKey: ["costos-porcion"], queryFn: getCostosPorPorcion });

  const rent = useMemo(() => {
    if (!data) return null;
    return calcularRentabilidad({
      platos: data.platos,
      personal: data.personal,
      menaje: data.menaje,
      transporte: data.transporte,
      costoPorPlato: costoPorPlato ?? new Map(),
      pagosPersonal: data.pagosPersonal,
      costosManuales: data.costosManuales,
      imprevistoPct: data.imprevistoPct,
      totalCotizado: data.totalCotizado,
      precioLugar: data.precioLugar,
      consumosAdicionales: data.consumosAdicionales,
      personalSinLiquidar: data.pagosPersonal.filter((p) => p.pago_calculado == null).length,
      menajeNoDespachado: data.menajeNoDespachado,
      menajePerdido: data.menajePerdido,
      costoAlimentosCompras: data.costoAlimentosCompras,
      costoTransporte: data.costoTransporte,
      cocina: data.cocina,
      cifPct: data.cifPct,
    });
  }, [data, costoPorPlato]);
  // QA2 #17 · recargo y terceros están en el total cotizado pero no en las líneas del evento:
  // se muestran con su nombre y el "ajuste" queda solo para el precio especial o el redondeo.
  const { data: recargoEv } = useQuery({ queryKey: ["evento-recargo-personal", eventoId], queryFn: () => getRecargoPersonalEvento(eventoId) });
  const { data: tercerosEv } = useQuery({ queryKey: ["terceros-evento", eventoId], queryFn: () => listTercerosEvento(eventoId) });
  const recargoLey = recargoEv?.total ?? 0;
  const tercerosVenta = (tercerosEv ?? []).reduce((a, t) => a + Number(t.precio_unitario) * Number(t.cantidad), 0);
  const ajusteRestante = (rent?.ingresos.ajuste ?? 0) - recargoLey - tercerosVenta;

  const invalidar = () => qc.invalidateQueries({ queryKey: ["rentabilidad-evento", eventoId] });

  const crearMut = useMutation({
    mutationFn: createCostoEvento,
    onSuccess: () => {
      invalidar();
      setNuevo({ ...FILA_VACIA });
      toast({ title: "Costo agregado" });
    },
    onError: (e: Error) =>
      toast({ title: "Error", description: mensajeError(e), variant: "destructive" }),
  });

  const borrarMut = useMutation({
    mutationFn: deleteCostoEvento,
    onSuccess: () => {
      invalidar();
      toast({ title: "Costo eliminado" });
    },
    onError: (e: Error) =>
      toast({ title: "Error", description: mensajeError(e), variant: "destructive" }),
  });

  const pctMut = useMutation({
    mutationFn: (pct: number) => setImprevistoPct(eventoId, pct),
    onSuccess: () => {
      invalidar();
      setPctInput(null);
    },
    onError: (e: Error) =>
      toast({ title: "Error", description: mensajeError(e), variant: "destructive" }),
  });

  if (isLoading) {
    return (
      <p className="py-8 text-center text-[13px] text-muted-foreground">Calculando rentabilidad…</p>
    );
  }

  // Sin las migraciones de rentabilidad corridas, la consulta falla. Lo decimos
  // en vez de dejar el panel girando: el resto del tab Financiero sí funciona.
  if (error || !rent || !data) {
    return (
      <div className="flex items-start gap-2 text-[13px]">
        <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-muted-foreground" strokeWidth={1.75} />
        <div>
          <span className="font-medium">No se pudo calcular la rentabilidad.</span>{" "}
          <span className="text-muted-foreground">
            {(error as Error)?.message ?? "No hay datos disponibles para este evento."}
          </span>
        </div>
      </div>
    );
  }

  const guardarCosto = () => {
    const monto = Number(nuevo.monto.replace(/[^\d.-]/g, ""));
    if (!Number.isFinite(monto) || monto <= 0) {
      toast({ title: "Monto inválido", description: "Debe ser mayor a 0", variant: "destructive" });
      return;
    }
    crearMut.mutate({
      evento_id: eventoId,
      categoria: nuevo.categoria,
      descripcion: nuevo.descripcion.trim() || null,
      proveedor: nuevo.proveedor.trim() || null,
      monto,
      estado_pago: nuevo.estado_pago,
    });
  };

  return (
    <div className="space-y-8">
      {/* Resultado */}
      <div className="grid grid-cols-2 gap-x-6 gap-y-5 md:grid-cols-3">
        <div>
          <div className="text-[12px] text-muted-foreground">Ingreso cotizado</div>
          <div className="mt-1 text-[20px] font-semibold leading-none tabular-nums text-foreground md:text-[22px]">
            {fmt(rent.ingresos.total)}
          </div>
        </div>
        <div>
          <div className="text-[12px] text-muted-foreground">Costo total</div>
          <div className="mt-1 text-[20px] font-semibold leading-none tabular-nums text-foreground md:text-[22px]">
            {fmt(rent.costos.total)}
          </div>
        </div>
        <div className="col-span-2 md:col-span-1">
          <div className="text-[12px] text-muted-foreground">Margen bruto</div>
          <div className={cn("mt-1 text-[20px] font-semibold leading-none tabular-nums md:text-[22px]", SEMAFORO_STYLE[rent.semaforo])}>
            {rent.margen === null ? "—" : `${rent.margen.toLocaleString("es-CO", { maximumFractionDigits: 1 })} %`}
          </div>
          <div className="mt-1.5 text-[12px] leading-snug text-muted-foreground">{SEMAFORO_TEXTO[rent.semaforo]}</div>
        </div>
      </div>

      <div className="flex items-baseline justify-between border-y border-border py-3">
        <span className="text-[13px] font-medium text-foreground">Utilidad bruta</span>
        <span
          className={cn(
            "text-[17px] font-semibold tabular-nums",
            rent.utilidad >= 0 ? "text-foreground" : "text-destructive"
          )}
        >
          {fmt(rent.utilidad)}
        </span>
      </div>

      {rent.costoAlimentosIncompleto && (
        <div className="flex items-start gap-2 text-[13px]">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-warning" strokeWidth={1.75} />
          <div>
            <span className="font-medium">El margen no es confiable todavía.</span>{" "}
            <span className="text-muted-foreground">
              Este evento tiene platos, pero sus ingredientes no tienen costo cargado — el costo de
              alimentos está contando $0. Actualiza los costos de insumos en Recetario → Ingredientes.
            </span>
          </div>
        </div>
      )}

      {rent.costosFaltantes.length > 0 && (
        <div className="flex items-start gap-2 text-[13px]">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-warning" strokeWidth={1.75} />
          <div>
            <span className="font-medium">Faltan costos por cargar:</span>
            <ul className="mt-1 list-disc pl-5 text-muted-foreground">
              {rent.costosFaltantes.map((c) => (
                <li key={c}>{c}</li>
              ))}
            </ul>
          </div>
        </div>
      )}

      {rent.ingresoSinCotizacion && (
        <div className="flex items-start gap-2 text-[13px]">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-warning" strokeWidth={1.75} />
          <div>
            <span className="font-medium">El ingreso es una estimación.</span>{" "}
            <span className="text-muted-foreground">
              La cotización de este evento no tiene total registrado, así que se está sumando
              línea por línea. Si hubo descuento, el margen sale más alto de lo real.
            </span>
          </div>
        </div>
      )}

      {/* Desglose */}
      <div className="grid gap-8 md:grid-cols-2">
        <div>
          <h3 className="mb-2 text-[13px] font-medium text-muted-foreground">Ingresos</h3>
          <dl className="space-y-2 text-[13px]">
            {[
              ["Menú y platos", rent.ingresos.platos],
              ["Personal", rent.ingresos.personal],
              ["Menaje", rent.ingresos.menaje],
              ["Transporte", rent.ingresos.transporte],
              ...(rent.ingresos.lugar > 0
                ? ([["Lugar", rent.ingresos.lugar]] as Array<[string, number]>)
                : []),
              // QA2 #17 · lo que antes caía en un "Ajuste" sin explicar, con su nombre.
              ...(recargoLey > 0 ? ([["Recargo de ley del personal", recargoLey]] as Array<[string, number]>) : []),
              ...(tercerosVenta > 0 ? ([["Servicios de terceros", tercerosVenta]] as Array<[string, number]>) : []),
            ].map(([label, valor]) => (
              <div key={label as string} className="flex justify-between border-b border-border pb-2">
                <dt className="text-muted-foreground">{label}</dt>
                <dd className="tabular-nums">{fmt(valor as number)}</dd>
              </div>
            ))}

            {rent.ingresos.cambios > 0 && (
              <p className="-mt-1 border-b border-border pb-2 text-xs text-muted-foreground">
                Las líneas de arriba ya incluyen {fmt(rent.ingresos.cambios)} de cambios del evento (invitados, platos o menaje).
              </p>
            )}

            {/* El ajuste se muestra en vez de esconderse: si el total no cuadra
                con la suma de arriba, quien mira tiene derecho a saber por qué. */}
            {Math.round(ajusteRestante) !== 0 && (
              <div className="flex justify-between border-b border-border pb-2">
                <dt className="text-muted-foreground">
                  {ajusteRestante < 0 ? "Precio especial o descuento" : "Ajuste"}{" "}
                  <span className="text-xs">· sobre la cotización</span>
                </dt>
                <dd
                  className={cn(
                    "tabular-nums",
                    ajusteRestante < 0 && "text-destructive"
                  )}
                >
                  {fmt(ajusteRestante)}
                </dd>
              </div>
            )}

            {rent.ingresos.menajeNoDespachado > 0 && (
              <div className="flex justify-between border-b border-border pb-2">
                <dt className="text-muted-foreground">
                  Menaje que no salió <span className="text-xs">· no se cobra</span>
                </dt>
                <dd className="tabular-nums text-destructive">
                  {fmt(-rent.ingresos.menajeNoDespachado)}
                </dd>
              </div>
            )}

            {rent.ingresos.consumos - rent.ingresos.cambios > 0 && (
              <div className="flex justify-between border-b border-border pb-2">
                <dt className="text-muted-foreground">
                  Consumos adicionales <span className="text-xs">· durante el evento</span>
                </dt>
                <dd className="tabular-nums">{fmt(rent.ingresos.consumos - rent.ingresos.cambios)}</dd>
              </div>
            )}

            {rent.ingresos.menajePerdido > 0 && (
              <div className="flex justify-between border-b border-border pb-2">
                <dt className="text-muted-foreground">
                  Menaje roto o perdido <span className="text-xs">· se cobra al cliente</span>
                </dt>
                <dd className="tabular-nums">{fmt(rent.ingresos.menajePerdido)}</dd>
              </div>
            )}

            <div className="flex justify-between pt-1 font-medium">
              <dt>
                {rent.ingresos.consumos > 0 || rent.ingresos.menajeNoDespachado > 0 || rent.ingresos.menajePerdido > 0
                  ? "Total a cobrar"
                  : "Total cotizado"}
              </dt>
              <dd className="tabular-nums">{fmt(rent.ingresos.total)}</dd>
            </div>
          </dl>
        </div>

        <div>
          <h3 className="mb-2 text-[13px] font-medium text-muted-foreground">Costos</h3>
          <dl className="space-y-2 text-[13px]">
            <div className="flex justify-between border-b border-border pb-2">
              <dt className="text-muted-foreground">
                Alimentos{" "}
                <span className="text-xs">
                  · {rent.costos.alimentosConCompras ? "con compras reales" : "teórico (receta, sin compras del evento)"}
                </span>
                {!!data?.cocina?.consumido && (
                  <span className="block text-xs">Consumido en cocina: {fmt(data.cocina.consumido)} ({data.cocina.producciones} tandas)</span>
                )}
                {rent.costos.ajusteCompras !== 0 && data?.costoAlimentosCompras && (
                  <span className="block text-xs">
                    Recetario {fmt(rent.costos.alimentosTeorico)} · compras reales {rent.costos.ajusteCompras > 0 ? "+" : ""}
                    {fmt(rent.costos.ajusteCompras)} ({data.costoAlimentosCompras.insumosConCompra} de {data.costoAlimentosCompras.insumos} insumos con precio real)
                  </span>
                )}
              </dt>
              <dd className="tabular-nums">{fmt(rent.costos.alimentos)}</dd>
            </div>
            <div className="flex justify-between border-b border-border pb-2">
              <dt className="text-muted-foreground">
                Personal <span className="text-xs">· {rent.costos.personalEstimado ? "estimado con lo cotizado, hasta liquidar" : "liquidación"}</span>
              </dt>
              <dd className="tabular-nums">{fmt(rent.costos.personal)}</dd>
            </div>
            <div className="flex justify-between border-b border-border pb-2">
              <dt className="text-muted-foreground">
                Transporte{" "}
                <span className="text-xs">
                  · {rent.costos.transporteFuente === "rutas"
                    ? "según las rutas aprobadas (repartido por volumen y tiempo)"
                    : rent.costos.transporteFuente === "estimado"
                      ? "estimado de los tramos (sin plan aprobado)"
                      : rent.costos.transporteFuente === "manual"
                        ? "en costos registrados"
                        : "sin calcular"}
                </span>
              </dt>
              <dd className="tabular-nums">{fmt(rent.costos.transporte)}</dd>
            </div>
            {/* QA3 #2 · lo que pasó en cocina baja el margen */}
            <div className="flex justify-between border-b border-border pb-2">
              <dt className="text-muted-foreground">
                Mano de obra de cocina
                <span className="block text-xs">
                  {data.cocina?.minutos ? `${formatNumero(data.cocina.minutos)} min medidos con el cronómetro` : "Sin tandas medidas todavía"}
                </span>
              </dt>
              <dd className="tabular-nums">{fmt(rent.costos.manoObraCocina)}</dd>
            </div>
            <div className="flex justify-between border-b border-border pb-2">
              <dt className="text-muted-foreground">CIF ({formatNumero(data.cifPct)} % de alimentos y mano de obra)</dt>
              <dd className="tabular-nums">{fmt(rent.costos.cif)}</dd>
            </div>
            <div className="flex justify-between border-b border-border pb-2">
              <dt className="text-muted-foreground">Mermas del evento</dt>
              <dd className="tabular-nums">{fmt(rent.costos.mermas)}</dd>
            </div>
            <div className="flex justify-between border-b border-border pb-2">
              <dt className="text-muted-foreground">Costos registrados</dt>
              <dd className="tabular-nums">{fmt(rent.costos.manuales)}</dd>
            </div>
            <div className="flex items-center justify-between border-b border-border pb-2">
              <dt className="flex items-center gap-2 text-muted-foreground">
                Imprevistos
                <Input
                  type="number"
                  min={0}
                  max={100}
                  className="h-7 w-16 text-xs"
                  value={pctInput ?? String(data.imprevistoPct)}
                  onChange={(e) => setPctInput(e.target.value)}
                  onBlur={() => {
                    if (pctInput === null) return;
                    const pct = Number(pctInput);
                    if (!Number.isFinite(pct) || pct < 0 || pct > 100) {
                      setPctInput(null);
                      return;
                    }
                    if (pct !== data.imprevistoPct) pctMut.mutate(pct);
                    else setPctInput(null);
                  }}
                />
                <span className="text-xs">%</span>
              </dt>
              <dd className="tabular-nums">{fmt(rent.costos.imprevistos)}</dd>
            </div>
          </dl>
        </div>
      </div>

      {/* Costos manuales */}
      <div>
        <div className="mb-2 flex flex-wrap items-baseline gap-x-2">
          <h3 className="text-[14px] font-semibold text-foreground">Costos del evento</h3>
          <span className="text-[12.5px] text-muted-foreground">
            <Info className="mr-1 inline h-3 w-3" />
            alimentos y personal se calculan solos — acá va lo demás
          </span>
        </div>

        <div className="overflow-x-auto">
          <Table>
            <TableHeader>
              <TableRow className="border-border hover:bg-transparent">
                <TableHead className="h-9 text-[12px] font-medium text-muted-foreground">Categoría</TableHead>
                <TableHead className="h-9 text-[12px] font-medium text-muted-foreground">Detalle</TableHead>
                <TableHead className="h-9 text-[12px] font-medium text-muted-foreground">Proveedor</TableHead>
                <TableHead className="h-9 text-right text-[12px] font-medium text-muted-foreground">Monto</TableHead>
                <TableHead className="h-9 text-[12px] font-medium text-muted-foreground">Pago</TableHead>
                <TableHead className="h-9 w-10" />
              </TableRow>
            </TableHeader>
            <TableBody>
              {data.costosManuales.map((c) => (
                <TableRow key={c.id} className="border-border">
                  <TableCell className="py-2 text-[13px] font-medium text-foreground">{c.categoria}</TableCell>
                  <TableCell className="py-2 text-[13px] text-muted-foreground">
                    {c.descripcion ?? "—"}
                  </TableCell>
                  <TableCell className="py-2 text-[13px]">{c.proveedor ?? "—"}</TableCell>
                  <TableCell className="py-2 text-right tabular-nums">{fmt(c.monto)}</TableCell>
                  <TableCell className="py-2">
                    <span className="inline-flex items-center gap-1.5 whitespace-nowrap text-[12.5px] text-muted-foreground">
                      <span
                        className={cn("h-1.5 w-1.5 rounded-full", c.estado_pago === "pagado" ? "bg-primary" : "bg-muted-foreground/50")}
                        aria-hidden
                      />
                      {ESTADOS_PAGO.find((e) => e.value === c.estado_pago)?.label ?? c.estado_pago}
                    </span>
                  </TableCell>
                  <TableCell className="py-1">
                    <Button aria-label="Eliminar"
                      variant="ghost"
                      size="icon"
                      className="text-muted-foreground hover:text-destructive"
                      onClick={() => borrarMut.mutate(c.id)}
                      disabled={borrarMut.isPending}
                    >
                      <Trash2 className="h-4 w-4" />
                    </Button>
                  </TableCell>
                </TableRow>
              ))}

              {/* Fila de captura */}
              <TableRow className="border-border hover:bg-transparent">
                <TableCell>
                  <Select
                    value={nuevo.categoria}
                    onValueChange={(v) => setNuevo((p) => ({ ...p, categoria: v }))}
                  >
                    <SelectTrigger className="h-9">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {CATEGORIAS_COSTO.map((c) => (
                        <SelectItem key={c} value={c}>
                          {c}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </TableCell>
                <TableCell>
                  <Input
                    className="h-9"
                    placeholder="Detalle"
                    value={nuevo.descripcion}
                    onChange={(e) => setNuevo((p) => ({ ...p, descripcion: e.target.value }))}
                  />
                </TableCell>
                <TableCell>
                  <Input
                    className="h-9"
                    placeholder="Proveedor"
                    value={nuevo.proveedor}
                    onChange={(e) => setNuevo((p) => ({ ...p, proveedor: e.target.value }))}
                  />
                </TableCell>
                <TableCell>
                  <Input
                    className="h-9 text-right"
                    placeholder="$ 0"
                    value={nuevo.monto}
                    onChange={(e) => setNuevo((p) => ({ ...p, monto: e.target.value }))}
                  />
                </TableCell>
                <TableCell>
                  <Select
                    value={nuevo.estado_pago}
                    onValueChange={(v) =>
                      setNuevo((p) => ({ ...p, estado_pago: v as EstadoPagoCosto }))
                    }
                  >
                    <SelectTrigger className="h-9">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {ESTADOS_PAGO.map((e) => (
                        <SelectItem key={e.value} value={e.value}>
                          {e.label}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </TableCell>
                <TableCell>
                  <Button
                    size="icon"
                    onClick={guardarCosto}
                    disabled={crearMut.isPending}
                    title="Agregar costo"
                  >
                    <Plus className="h-4 w-4" />
                  </Button>
                </TableCell>
              </TableRow>
            </TableBody>
          </Table>
        </div>
      </div>
    </div>
  );
}

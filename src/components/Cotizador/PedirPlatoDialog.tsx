import { useEffect, useMemo, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { AlertTriangle, Loader2, Sparkles, X } from "lucide-react";
import { toast } from "sonner";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Label } from "@/components/ui/label";
import {
  armarRecetaConIA,
  crearPlatoSolicitado,
  insumosParaReceta,
  type RecetaIA,
} from "@/integrations/supabase/apiPlatoAPedido";
import { getPlatosVendibles } from "@/integrations/supabase/apiCotizador";
import type { PlatoCatalogo } from "@/types/cotizador";
import { calcularFicha } from "@/lib/fichaCosto";
import { useParametrosCosteo } from "@/hooks/useParametrosCosteo";
import { formatCOP, formatNumero } from "@/lib/formato";
import { mensajeError } from "@/lib/errores";
import { cn } from "@/lib/utils";

type Props = {
  open: boolean;
  onOpenChange: (v: boolean) => void;
  /** Texto con el que arranca la descripción (lo que el comercial buscó y no encontró). */
  sugerencia?: string;
  /** Categorías del portafolio, para que la IA clasifique el plato. */
  categorias: string[];
  /** Se llama con el plato ya creado, para añadirlo a la cotización. */
  onCreado: (p: PlatoCatalogo) => void;
};

/**
 * Comercial pide un plato que no está en el portafolio: la IA arma la receta con los insumos que se
 * compran, aquí se precostea con el costo de las facturas y, con el precio que pone el comercial, el
 * plato se crea marcado "receta por confirmar" (producción recibe el aviso) y entra a la cotización.
 */
export function PedirPlatoDialog({ open, onOpenChange, sugerencia, categorias, onCreado }: Props) {
  const qc = useQueryClient();
  const params = useParametrosCosteo();
  const [descripcion, setDescripcion] = useState("");
  const [porciones, setPorciones] = useState(10);
  const [receta, setReceta] = useState<RecetaIA | null>(null);
  const [precio, setPrecio] = useState<number | "">("");
  const [armando, setArmando] = useState(false);
  const [creando, setCreando] = useState(false);

  useEffect(() => {
    if (open) {
      setDescripcion(sugerencia ? sugerencia : "");
      setReceta(null);
      setPrecio("");
    }
  }, [open, sugerencia]);

  const { data: insumos, isLoading: cargandoInsumos } = useQuery({
    queryKey: ["insumos-para-receta"],
    queryFn: insumosParaReceta,
    enabled: open,
    staleTime: 5 * 60_000,
  });

  const materiaPrima = useMemo(
    () => (receta?.lineas ?? []).reduce((s, l) => s + l.cantidad * l.insumo.costo_por_unidad, 0),
    [receta]
  );
  const ficha = receta
    ? calcularFicha({ materiaPrimaReceta: materiaPrima, porciones: receta.porciones, precioVigente: Number(precio) || null }, params)
    : null;
  const sinPrecio = (receta?.lineas ?? []).filter((l) => !(l.insumo.costo_por_unidad > 0));
  const aMano = (receta?.lineas ?? []).filter((l) => l.insumo.costo_por_unidad > 0 && !l.insumo.con_factura);

  const armar = async () => {
    if (!insumos?.length || descripcion.trim().length < 4) return;
    setArmando(true);
    try {
      const r = await armarRecetaConIA(descripcion, porciones, insumos, categorias);
      if (!r.lineas.length) throw new Error("La IA no encontró ingredientes en lo que se compra. Describe el plato con más detalle.");
      setReceta(r);
      const f = calcularFicha({ materiaPrimaReceta: r.lineas.reduce((s, l) => s + l.cantidad * l.insumo.costo_por_unidad, 0), porciones: r.porciones }, params);
      setPrecio(f.precioSugerido || "");
    } catch (e) {
      toast.error("No se pudo armar la receta", { description: mensajeError(e) });
    } finally {
      setArmando(false);
    }
  };

  const cambiarLinea = (k: number, cantidad: number | null) => {
    if (!receta) return;
    const lineas = cantidad == null ? receta.lineas.filter((_, i) => i !== k) : receta.lineas.map((l, i) => (i === k ? { ...l, cantidad } : l));
    setReceta({ ...receta, lineas });
  };

  const crear = async () => {
    if (!receta || !(Number(precio) > 0) || !receta.nombre.trim()) return;
    setCreando(true);
    try {
      const id = await crearPlatoSolicitado({
        nombre: receta.nombre.trim(),
        categoria: receta.categoria,
        porciones: receta.porciones,
        precio: Number(precio),
        procedimiento: receta.procedimiento,
        notas: [
          `Pedido: ${descripcion.trim()}`,
          receta.faltantes.length ? `Falta (no se compra): ${receta.faltantes.join(", ")}.` : "",
        ].filter(Boolean).join("\n"),
        lineas: receta.lineas.filter((l) => l.cantidad > 0),
      });
      await qc.invalidateQueries({ queryKey: ["platosCatalogo"] });
      const platos = await qc.fetchQuery({ queryKey: ["platosCatalogo"], queryFn: getPlatosVendibles });
      const nuevo = platos.find((p) => p.id === id);
      if (nuevo) onCreado(nuevo);
      toast.success(`${receta.nombre} quedó en el portafolio y en la cotización`, {
        description: "Producción recibió el aviso para confirmar la receta.",
      });
      onOpenChange(false);
    } catch (e) {
      toast.error("No se pudo crear el plato", { description: mensajeError(e) });
    } finally {
      setCreando(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90vh] w-[calc(100vw-1.5rem)] max-w-2xl overflow-y-auto overflow-x-hidden sm:w-full [&>*]:min-w-0">
        <DialogHeader>
          <DialogTitle>Pedir un plato nuevo</DialogTitle>
          <DialogDescription>
            Describe el plato que el cliente quiere. La IA arma la receta con lo que Selecta compra y la app calcula el costo con
            las facturas. Cocina confirma la receta después.
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-3">
          <div className="space-y-1.5">
            <Label htmlFor="pedir-desc">¿Qué plato quiere el cliente?</Label>
            <Textarea
              id="pedir-desc"
              rows={3}
              value={descripcion}
              onChange={(e) => setDescripcion(e.target.value)}
              placeholder="Ej.: pasabocas de chicharrón con guacamole y suero costeño, en canastica de plátano"
            />
          </div>
          <div className="flex flex-wrap items-end gap-3">
            <div className="space-y-1.5">
              <Label htmlFor="pedir-porc">Porciones de la receta</Label>
              <Input
                id="pedir-porc"
                type="number"
                min={1}
                value={porciones}
                onChange={(e) => setPorciones(Math.max(1, parseInt(e.target.value, 10) || 1))}
                className="h-10 w-28 tabular-nums"
              />
            </div>
            <Button onClick={armar} disabled={armando || cargandoInsumos || descripcion.trim().length < 4} className="h-10">
              {armando ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Sparkles className="mr-2 h-4 w-4" />}
              {receta ? "Volver a armar" : "Armar receta con IA"}
            </Button>
          </div>
        </div>

        {receta && ficha && (
          <div className="space-y-4 border-t border-border pt-4">
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label htmlFor="pedir-nombre">Nombre en el portafolio</Label>
                <Input id="pedir-nombre" value={receta.nombre} onChange={(e) => setReceta({ ...receta, nombre: e.target.value })} />
              </div>
              <div className="space-y-1.5">
                <Label>Categoría</Label>
                <p className="h-10 rounded-md border border-input px-3 py-2 text-sm">{receta.categoria ?? "Sin categoría"}</p>
              </div>
            </div>

            <div>
              <p className="mb-1 text-sm font-medium">Receta para {formatNumero(receta.porciones)} porciones</p>
              <ul className="divide-y divide-border rounded-md border border-border">
                {receta.lineas.map((l, k) => (
                  <li key={l.insumo.id} className="flex items-center gap-2 px-3 py-1.5 text-sm">
                    <span className="min-w-0 flex-1 truncate">
                      {l.insumo.nombre}
                      {!(l.insumo.costo_por_unidad > 0) && <span className="ml-1 text-[11px] text-warning">sin precio</span>}
                      {l.insumo.costo_por_unidad > 0 && !l.insumo.con_factura && (
                        <span className="ml-1 text-[11px] text-muted-foreground">precio a mano</span>
                      )}
                    </span>
                    <Input
                      type="number"
                      min={0}
                      value={l.cantidad}
                      aria-label={`Cantidad de ${l.insumo.nombre}`}
                      onChange={(e) => cambiarLinea(k, Math.max(0, Number(e.target.value) || 0))}
                      className="h-8 w-20 text-right tabular-nums"
                    />
                    <span className="w-10 text-[12px] text-muted-foreground">{l.insumo.unidad}</span>
                    <span className="w-24 text-right tabular-nums">{formatCOP(l.cantidad * l.insumo.costo_por_unidad)}</span>
                    <button
                      type="button"
                      aria-label={`Quitar ${l.insumo.nombre}`}
                      onClick={() => cambiarLinea(k, null)}
                      className="rounded p-1 text-muted-foreground hover:text-foreground"
                    >
                      <X className="h-3.5 w-3.5" />
                    </button>
                  </li>
                ))}
              </ul>
              {receta.faltantes.length > 0 && (
                <p className="mt-2 flex gap-1.5 text-[13px] text-warning">
                  <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                  No se compra y no entra al costo: {receta.faltantes.join(", ")}.
                </p>
              )}
              {sinPrecio.length > 0 && (
                <p className="mt-1 text-[13px] text-warning">
                  {sinPrecio.length === 1 ? "1 insumo no tiene" : `${sinPrecio.length} insumos no tienen`} precio: el costo sale más bajo
                  de lo real.
                </p>
              )}
            </div>

            <div className="space-y-1 rounded-md bg-muted/40 p-3 text-sm">
              <div className="flex justify-between"><span className="text-muted-foreground">Materia prima por porción</span><span className="tabular-nums">{formatCOP(ficha.materiaPrima / ficha.porciones)}</span></div>
              <div className="flex justify-between"><span className="text-muted-foreground">CIF ({params.cifPct} %)</span><span className="tabular-nums">{formatCOP(ficha.cif / ficha.porciones)}</span></div>
              <div className="flex justify-between font-semibold"><span>Costo por porción</span><span className="tabular-nums">{formatCOP(ficha.costoPorcion)}</span></div>
              <div className="flex justify-between"><span className="text-muted-foreground">Precio sugerido (margen {params.margenPct} %)</span><span className="tabular-nums">{formatCOP(ficha.precioSugerido)}</span></div>
              <p className="pt-1 text-[12px] text-muted-foreground">
                No incluye mano de obra: los minutos se miden en cocina cuando se produzca. Costos de las facturas más recientes
                {aMano.length ? ` (${aMano.length} con precio a mano)` : ""}.
              </p>
            </div>

            <div className="flex flex-wrap items-end justify-between gap-3">
              <div className="space-y-1.5">
                <Label htmlFor="pedir-precio">Precio de venta por porción</Label>
                <Input
                  id="pedir-precio"
                  type="number"
                  min={0}
                  value={precio}
                  onChange={(e) => setPrecio(e.target.value === "" ? "" : Math.max(0, Number(e.target.value)))}
                  className="h-10 w-40 tabular-nums"
                />
                {ficha.margenReal != null && (
                  <p className={cn("text-[12px]", ficha.semaforo === "rojo" ? "text-destructive" : ficha.semaforo === "amarillo" ? "text-warning" : "text-muted-foreground")}>
                    Margen {formatNumero(Math.round(ficha.margenReal))} %
                  </p>
                )}
              </div>
              <Button onClick={crear} disabled={creando || !(Number(precio) > 0) || !receta.nombre.trim() || !receta.lineas.length} className="h-10">
                {creando && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
                Crear y añadir a la cotización
              </Button>
            </div>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}

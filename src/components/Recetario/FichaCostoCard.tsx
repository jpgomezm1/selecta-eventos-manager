import { AlertTriangle, CheckCircle2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { calcularFicha, type EntradaFicha } from "@/lib/fichaCosto";
import { useParametrosCosteo } from "@/hooks/useParametrosCosteo";
import { formatCOP } from "@/lib/formato";
import { cn } from "@/lib/utils";

function Linea({ label, valor, detalle, fuerte }: { label: string; valor: number; detalle?: string; fuerte?: boolean }) {
  return (
    <div className={cn("flex justify-between gap-2", fuerte && "border-t border-border pt-2")}>
      <span className={cn("text-sm", fuerte ? "font-semibold" : "text-muted-foreground")}>
        {label}
        {detalle && <span className="block text-[11px] text-muted-foreground">{detalle}</span>}
      </span>
      <span className={cn("tabular-nums", fuerte ? "font-semibold" : "")}>{formatCOP(valor)}</span>
    </div>
  );
}

/**
 * Ficha de costo (F2.3.2), con el mismo modelo del Excel de costos: materia prima +
 * empaque + mano de obra + CIF → costo → precio sugerido al margen objetivo.
 */
export function FichaCostoCard({ entrada, onUsarSugerido }: { entrada: EntradaFicha; onUsarSugerido?: (precio: number) => void }) {
  const p = useParametrosCosteo();
  const f = calcularFicha(entrada, p);
  const precio = entrada.precioVigente ?? 0;
  return (
    <section className="space-y-2 border-t border-border pt-5">
      <h3 className="text-[15px] font-semibold text-foreground">Ficha de costo</h3>
      <Linea label="Materia prima" valor={f.materiaPrima} detalle="ingredientes y sub-recetas de la receta" />
      {f.empaque > 0 && <Linea label="Empaque" valor={f.empaque} detalle={`${formatCOP(entrada.costoEmpaque ?? 0)} por porción`} />}
      <Linea label="Mano de obra directa" valor={f.manoObraDirecta} detalle={`${entrada.minutosDirecta ?? 0} min × ${formatCOP(p.costoMinutoDirecta)}`} />
      <Linea label="Mano de obra indirecta" valor={f.manoObraIndirecta} detalle={`${entrada.minutosIndirecta ?? 0} min × ${formatCOP(p.costoMinutoIndirecta)}`} />
      <Linea label={`CIF (${p.cifPct}%)`} valor={f.cif} detalle="servicios públicos" />
      <Linea label="Costo de la receta" valor={f.costoReceta} fuerte />
      <Linea label={`Costo por porción (${f.porciones})`} valor={f.costoPorcion} />
      <div className="flex items-center justify-between gap-2 border-t border-border pt-2">
        <span className="text-sm font-semibold">
          Precio sugerido
          <span className="block text-[11px] font-normal text-muted-foreground">margen {p.margenPct}% · redondeado a {formatCOP(p.redondeo)}</span>
        </span>
        <span className="flex items-center gap-2">
          <span className="text-lg font-semibold tabular-nums text-primary">{f.precioSugerido > 0 ? formatCOP(f.precioSugerido) : "—"}</span>
          {onUsarSugerido && f.precioSugerido > 0 && f.precioSugerido !== precio && (
            <Button size="sm" variant="ghost" className="h-7 text-xs text-primary" onClick={() => onUsarSugerido(f.precioSugerido)}>Usar</Button>
          )}
        </span>
      </div>
      <div className="flex justify-between gap-2">
        <span className="text-sm text-muted-foreground">Precio vigente</span>
        <span className="tabular-nums">{precio > 0 ? formatCOP(precio) : "—"}</span>
      </div>
      {f.semaforo === "rojo" || f.semaforo === "amarillo" ? (
        <p className={cn("flex items-start gap-1 text-xs", f.semaforo === "rojo" ? "text-destructive" : "text-warning")}>
          <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
          Con el precio vigente el margen es {f.margenReal!.toFixed(0)}%, por debajo del {p.margenPct}% objetivo.
        </p>
      ) : f.semaforo === "verde" ? (
        <p className="flex items-center gap-1 text-xs text-primary"><CheckCircle2 className="h-3.5 w-3.5" />Margen {f.margenReal!.toFixed(0)}%: cumple el objetivo.</p>
      ) : null}
      {f.sinManoObra && f.materiaPrima > 0 && <p className="text-[11px] text-muted-foreground">Sin minutos de mano de obra cargados: el costo está incompleto.</p>}
      <p className="text-[10px] text-muted-foreground">No incluye costos del evento (personal de servicio, transporte, menaje). Los valores se cambian en Parámetros.</p>
    </section>
  );
}

import { useMemo, useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Loader2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { getRecetaEscalada, registrarProduccion, type LineaPlan } from "@/integrations/supabase/apiCocina";
import { confirmar } from "@/lib/confirmar";
import { mensajeError } from "@/lib/errores";
import { formatCantidad } from "@/lib/formato";
import { faltaPorHacer } from "@/lib/produccionTanda";
import { cn } from "@/lib/utils";

type Marca = "si" | "no" | "otra";
const clave = (l: LineaPlan) => `${l.receta_id}|${l.fecha_produccion}|${l.unidad}`;
const num = (s: string) => Number(s.replace(",", ".")) || 0;

/**
 * QA3 · cierre del turno (decisión de JP: cada cocinero registra sus tandas y el jefe cierra el día).
 * Lo que se hizo sin tanda se marca "sí / no / otra cantidad" para todos de una vez: descuenta los insumos
 * de la receta y suma a lo producido. No lleva minutos (esos solo salen del cronómetro) ni enseña rinde.
 */
export function CierreTurnoDialog({ lineas, tandasAbiertas, onClose }: { lineas: LineaPlan[]; tandasAbiertas: number; onClose: () => void }) {
  const qc = useQueryClient();
  const pendientes = useMemo(() => lineas.filter((l) => faltaPorHacer(l) > 0 && l.en_curso === 0), [lineas]);
  const [marcas, setMarcas] = useState<Record<string, Marca>>({});
  const [otra, setOtra] = useState<Record<string, string>>({});
  const marcar = (l: LineaPlan, m: Marca) => setMarcas((x) => ({ ...x, [clave(l)]: m }));
  const cantidadDe = (l: LineaPlan) => (marcas[clave(l)] === "si" ? faltaPorHacer(l) : marcas[clave(l)] === "otra" ? num(otra[clave(l)] ?? "") : 0);
  const aRegistrar = pendientes.filter((l) => cantidadDe(l) > 0);
  const sinMarcar = pendientes.filter((l) => !marcas[clave(l)]).length;

  const guardar = useMutation({
    mutationFn: async () => {
      let n = 0;
      for (const l of aRegistrar) {
        const cant = cantidadDe(l);
        const receta = await getRecetaEscalada(l.receta_id, cant, l.unidad === "porciones" ? undefined : l.base);
        await registrarProduccion({
          recetaId: l.receta_id,
          fecha: l.fecha_produccion,
          planeada: faltaPorHacer(l),
          producida: cant,
          unidad: l.unidad,
          merma: 0,
          minutos: null,
          insumos: (receta.ingredientes ?? []).map((i) => ({ ingrediente_id: i.ingrediente_id, cantidad_teorica: i.cantidad_total, cantidad_usada: i.cantidad_total })),
          eventos: l.eventos.map((e) => e.evento_id),
          notas: "Cierre del turno",
        });
        n++;
      }
      return n;
    },
    onSuccess: (n) => {
      toast.success(n ? `Cierre guardado: ${n} ${n === 1 ? "preparación" : "preparaciones"} registradas` : "Cierre guardado");
      ["plan-produccion", "producido", "ingredientes-catalogo", "registros-cocina"].forEach((k) => qc.invalidateQueries({ queryKey: [k] }));
      onClose();
    },
    onError: (e) => {
      ["plan-produccion", "producido"].forEach((k) => qc.invalidateQueries({ queryKey: [k] }));
      toast.error("El cierre quedó a medias", { description: `${mensajeError(e)} Lo ya registrado aparece en «Producido hoy».` });
    },
  });

  const cerrar = async () => {
    if (sinMarcar > 0 && !(await confirmar({ title: `Quedan ${sinMarcar} sin marcar`, description: "Lo que no marques queda pendiente para mañana.", confirmText: "Guardar igual" }))) return;
    guardar.mutate();
  };

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-h-[92vh] max-w-2xl overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Cierre del turno</DialogTitle>
          <DialogDescription>
            Marca qué se hizo hoy sin tanda. Se descuentan los insumos de la receta; los minutos no se inventan.
          </DialogDescription>
        </DialogHeader>
        {tandasAbiertas > 0 && (
          <p className="border-l-2 border-warning pl-2 text-[13px] text-foreground">
            Hay {tandasAbiertas} {tandasAbiertas === 1 ? "tanda abierta" : "tandas abiertas"}: termínalas con «Listo» antes de cerrar para que el tiempo quede bien.
          </p>
        )}
        {pendientes.length === 0 ? (
          <p className="py-6 text-center text-[14px] text-muted-foreground">No queda nada pendiente de hoy.</p>
        ) : (
          <ul className="divide-y divide-border border-y border-border">
            {pendientes.map((l) => {
              const m = marcas[clave(l)];
              return (
                <li key={clave(l)} className="space-y-2 py-2.5">
                  <p className="flex items-baseline justify-between gap-2 text-[15px]">
                    <span className="min-w-0">{l.nombre}</span>
                    <span className="shrink-0 tabular-nums text-muted-foreground">{formatCantidad(faltaPorHacer(l), l.unidad)} {l.unidad}</span>
                  </p>
                  <div className="flex flex-wrap items-center gap-2">
                    {([["si", "Sí se hizo"], ["no", "No"], ["otra", "Otra cantidad"]] as const).map(([k, t]) => (
                      <Button key={k} type="button" variant={m === k ? "default" : "outline"} className={cn("h-11 min-w-[6.5rem]")} onClick={() => marcar(l, k)}>{t}</Button>
                    ))}
                    {m === "otra" && (
                      <Input autoFocus className="h-11 w-28 text-right tabular-nums" inputMode="decimal" aria-label={`Cantidad de ${l.nombre}`}
                        placeholder={formatCantidad(faltaPorHacer(l), l.unidad)} value={otra[clave(l)] ?? ""} onChange={(e) => setOtra((x) => ({ ...x, [clave(l)]: e.target.value }))} />
                    )}
                  </div>
                </li>
              );
            })}
          </ul>
        )}
        <p className="text-[12.5px] text-muted-foreground">¿Mermas o almuerzos del equipo? Van en la pestaña «Mermas y almuerzos».</p>
        <DialogFooter>
          <Button variant="ghost" onClick={onClose}>Cancelar</Button>
          <Button className="h-12 px-6" disabled={guardar.isPending || pendientes.length === 0} onClick={cerrar}>
            {guardar.isPending && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
            Cerrar turno{aRegistrar.length ? ` (${aRegistrar.length})` : ""}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

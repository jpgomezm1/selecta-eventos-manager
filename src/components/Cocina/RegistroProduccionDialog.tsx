import { useEffect, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { ChevronDown, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { getRecetaEscalada, minutosDesde, registrarProduccion, type LineaPlan } from "@/integrations/supabase/apiCocina";
import { mensajeError } from "@/lib/errores";
import { formatNumero } from "@/lib/formato";
import { cn } from "@/lib/utils";
import { useParametro } from "@/hooks/useParametro";

const num = (s: string) => Number(s.replace(",", ".")) || 0;

/**
 * Registro de una tanda (F2.3.4): la receta escalada llega precargada; si todo salió
 * como se planeó, basta "Confirmar". Si no, se corrige la cantidad, la merma o los insumos.
 * Los minutos vienen del cronómetro (Empezar → Terminar); sin cronómetro quedan vacíos:
 * nunca se suponen.
 */
export function RegistroProduccionDialog({ linea, onClose }: { linea: LineaPlan; onClose: () => void }) {
  const qc = useQueryClient();
  const pendiente = Math.max(0, Math.round((linea.cantidad - linea.producido) * 100) / 100);
  const [producida, setProducida] = useState(String(pendiente || linea.cantidad));
  const [merma, setMerma] = useState("");
  const [minutos, setMinutos] = useState(linea.iniciado_at ? String(minutosDesde(linea.iniciado_at)) : "");
  const [personas, setPersonas] = useState(linea.personas ?? 1);
  const esPreparacion = linea.unidad !== "porciones";
  const [notas, setNotas] = useState("");
  const [verInsumos, setVerInsumos] = useState(false);
  const [usados, setUsados] = useState<Record<string, string>>({});

  const planeada = num(producida) || pendiente || linea.cantidad;
  const desviacionMax = Number(useParametro("produccion_desviacion_pct", 15));
  const base = pendiente || linea.cantidad;
  const desviacion = base > 0 && num(producida) > 0 ? (num(producida) / base - 1) * 100 : 0;
  const receta = useQuery({ queryKey: ["receta-escalada", linea.receta_id, planeada], queryFn: () => getRecetaEscalada(linea.receta_id, planeada, linea.base) });
  useEffect(() => {
    if (receta.data) setUsados(Object.fromEntries(receta.data.ingredientes.map((i) => [i.ingrediente_id, String(i.cantidad_total)])));
  }, [receta.data]);

  const guardar = useMutation({
    mutationFn: () =>
      registrarProduccion({
        recetaId: linea.receta_id,
        fecha: linea.fecha_produccion,
        planeada: pendiente || linea.cantidad,
        producida: num(producida),
        unidad: linea.unidad,
        merma: num(merma),
        minutos: minutos ? num(minutos) : null,
        personas,
        insumos: (receta.data?.ingredientes ?? []).map((i) => ({
          ingrediente_id: i.ingrediente_id,
          cantidad_teorica: i.cantidad_total,
          cantidad_usada: usados[i.ingrediente_id] != null ? num(usados[i.ingrediente_id]) : i.cantidad_total,
        })),
        eventos: linea.eventos.map((e) => e.evento_id),
        notas,
      }),
    onSuccess: () => {
      toast.success(`${linea.nombre}: ${formatNumero(num(producida))} ${linea.unidad} registradas`);
      qc.invalidateQueries({ queryKey: ["plan-produccion"] });
      qc.invalidateQueries({ queryKey: ["rendimiento-receta", linea.receta_id] });
      onClose();
    },
    onError: (e) => toast.error("No se pudo registrar", { description: mensajeError(e) }),
  });

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-h-[90vh] max-w-md overflow-y-auto">
        <DialogHeader>
          <DialogTitle className="text-base">{linea.nombre}</DialogTitle>
          <p className="text-xs text-muted-foreground">
            Plan: {formatNumero(linea.cantidad)} {linea.unidad}
            {linea.producido > 0 && ` · ya registradas ${formatNumero(linea.producido)}`}
          </p>
        </DialogHeader>
        <div className="grid grid-cols-3 gap-2">
          <div className="space-y-1">
            <Label htmlFor="rp-prod" className="text-xs">Producido ({linea.unidad})</Label>
            <Input id="rp-prod" className="h-11 text-lg" inputMode="decimal" value={producida} onChange={(e) => setProducida(e.target.value)} />
          </div>
          <div className="space-y-1">
            <Label htmlFor="rp-merma" className="text-xs">Merma</Label>
            <Input id="rp-merma" className="h-11" inputMode="decimal" placeholder="0" value={merma} onChange={(e) => setMerma(e.target.value)} />
          </div>
          <div className="space-y-1">
            <Label htmlFor="rp-min" className="text-xs">Minutos{linea.iniciado_at ? " (medidos)" : ""}</Label>
            <Input id="rp-min" className="h-11" inputMode="numeric" placeholder="—" value={minutos} onChange={(e) => setMinutos(e.target.value)} />
          </div>
        </div>
        {esPreparacion && (
          <p className="text-xs text-muted-foreground">Pesa lo que salió: entra a la nevera y con eso se aprende cuánto rinde la receta.</p>
        )}
        {minutos ? (
          <div className="flex items-center gap-2 text-xs text-muted-foreground">
            <span>Personas en la tanda</span>
            {[1, 2, 3, 4, 5].map((n) => (
              <Button key={n} type="button" size="sm" variant={personas === n ? "default" : "outline"} className="h-11 w-11 p-0 sm:h-8 sm:w-8" onClick={() => setPersonas(n)}>
                {n}
              </Button>
            ))}
          </div>
        ) : (
          <p className="text-[11px] text-muted-foreground">Sin cronómetro no se guardan minutos. Para medir el tiempo, usa «Empezar» antes de cocinar.</p>
        )}

        {Math.abs(desviacion) > desviacionMax && (
          <p className="text-xs text-warning">
            Rinde {desviacion > 0 ? "+" : ""}{Math.round(desviacion)}% frente a lo planeado: si es correcto, escribe en notas qué pasó.
          </p>
        )}
        <button type="button" className="flex items-center gap-1 text-sm text-muted-foreground" onClick={() => setVerInsumos((v) => !v)} aria-expanded={verInsumos}>
          <ChevronDown className={cn("h-4 w-4 transition-transform", verInsumos && "rotate-180")} />
          Insumos usados {receta.data ? `(${receta.data.ingredientes.length})` : ""} · solo si no fue lo de la receta
        </button>
        {verInsumos && (
          <div className="space-y-1">
            {receta.isLoading && <p className="text-xs text-muted-foreground">Cargando receta…</p>}
            {(receta.data?.ingredientes ?? []).map((i) => (
              <div key={i.ingrediente_id} className="flex items-center gap-2 text-sm">
                <span className="min-w-0 flex-1">{i.nombre}</span>
                <span className="w-20 text-right text-xs text-muted-foreground">{formatNumero(i.cantidad_total)}</span>
                <Input
                  className="h-11 w-24 text-right sm:h-8"
                  inputMode="decimal"
                  aria-label={`Usado de ${i.nombre}`}
                  value={usados[i.ingrediente_id] ?? ""}
                  onChange={(e) => setUsados((u) => ({ ...u, [i.ingrediente_id]: e.target.value }))}
                />
                <span className="w-8 text-xs text-muted-foreground">{i.unidad}</span>
              </div>
            ))}
            {receta.data?.ingredientes.length === 0 && <p className="text-xs text-muted-foreground">La receta no tiene ingredientes cargados.</p>}
          </div>
        )}
        <Textarea rows={2} placeholder="Notas (opcional)" value={notas} onChange={(e) => setNotas(e.target.value)} />
        <p className="text-[11px] text-muted-foreground">Al confirmar se descuentan del inventario los insumos usados y se libera lo reservado para estos eventos.</p>
        <DialogFooter>
          <Button variant="ghost" onClick={onClose}>Cancelar</Button>
          <Button className="h-11 px-6" disabled={guardar.isPending || receta.isLoading} onClick={() => guardar.mutate()}>
            {guardar.isPending && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}Confirmar
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

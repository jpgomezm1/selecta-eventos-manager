import { useEffect, useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Layers, Plus, Save, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { getAllPlatoIngredientes, getAllPlatoSubrecetas, getPlatosCatalogo, guardarSubrecetas } from "@/integrations/supabase/apiCotizador";
import { construirCostoPorPlato } from "@/lib/rentabilidadEvento";
import { mensajeError } from "@/lib/errores";
import { formatCOP } from "@/lib/formato";

interface Fila {
  subreceta_id: string;
  cantidad: number;
}

/**
 * F2.3.1 · sub-recetas de un plato: otra receta (salsa, fondo, masa) usada en la
 * cantidad de su unidad de rendimiento. Avisa al padre cuánto suman al costo.
 */
export function SubrecetasEditor({ platoId, onCosto }: { platoId: string; onCosto: (costo: number) => void }) {
  const qc = useQueryClient();
  const platos = useQuery({ queryKey: ["platos-catalogo"], queryFn: getPlatosCatalogo });
  const ingredientes = useQuery({ queryKey: ["plato-ingredientes-all"], queryFn: getAllPlatoIngredientes });
  const subrecetas = useQuery({ queryKey: ["plato-subrecetas-all"], queryFn: getAllPlatoSubrecetas });
  const [filas, setFilas] = useState<Fila[]>([]);
  const [nueva, setNueva] = useState("");
  const [cambiado, setCambiado] = useState(false);

  useEffect(() => {
    setFilas((subrecetas.data ?? []).filter((s) => s.plato_id === platoId).map((s) => ({ subreceta_id: s.subreceta_id, cantidad: s.cantidad })));
    setCambiado(false);
  }, [subrecetas.data, platoId]);

  const costoPorUnidad = useMemo(
    () => construirCostoPorPlato(ingredientes.data ?? [], subrecetas.data ?? []),
    [ingredientes.data, subrecetas.data]
  );
  const porId = useMemo(() => new Map((platos.data ?? []).map((p) => [p.id, p])), [platos.data]);
  const costo = filas.reduce((s, f) => s + f.cantidad * (costoPorUnidad.get(f.subreceta_id) ?? 0), 0);
  useEffect(() => onCosto(costo), [costo, onCosto]);

  const opciones = (platos.data ?? [])
    .filter((p) => p.id !== platoId && !filas.some((f) => f.subreceta_id === p.id))
    .sort((a, b) => Number(!!b.es_subreceta) - Number(!!a.es_subreceta) || a.nombre.localeCompare(b.nombre, "es"));

  const guardar = useMutation({
    mutationFn: () => guardarSubrecetas(platoId, filas),
    onSuccess: () => {
      toast.success("Sub-recetas guardadas");
      setCambiado(false);
      qc.invalidateQueries({ queryKey: ["plato-subrecetas-all"] });
    },
    onError: (e) => toast.error("No se pudieron guardar", { description: mensajeError(e) }),
  });

  return (
    <section className="space-y-3">
      <h3 className="flex items-center gap-2 text-[15px] font-semibold text-foreground"><Layers className="h-4 w-4" />Sub-recetas</h3>
      {filas.length === 0 && <p className="text-xs text-muted-foreground">Si este plato usa otra receta (una salsa, un fondo), agrégala aquí: su costo sube solo cuando sube un insumo de ella.</p>}
      {filas.map((f) => {
        const p = porId.get(f.subreceta_id);
        return (
          <div key={f.subreceta_id} className="flex flex-wrap items-center gap-2 text-sm">
            <span className="min-w-0 flex-1">{p?.nombre ?? "Receta"}</span>
            <Input
              className="h-8 w-24 text-right"
              inputMode="decimal"
              value={String(f.cantidad)}
              aria-label={`Cantidad de ${p?.nombre ?? "la sub-receta"}`}
              onChange={(e) => {
                const v = Number(e.target.value.replace(",", ".")) || 0;
                setFilas((fs) => fs.map((x) => (x.subreceta_id === f.subreceta_id ? { ...x, cantidad: v } : x)));
                setCambiado(true);
              }}
            />
            <span className="w-16 text-xs text-muted-foreground">{p?.rendimiento_unidad ?? "porciones"}</span>
            <span className="w-24 text-right tabular-nums text-muted-foreground">{formatCOP(f.cantidad * (costoPorUnidad.get(f.subreceta_id) ?? 0))}</span>
            <Button size="icon" variant="ghost" className="h-8 w-8" aria-label={`Quitar ${p?.nombre ?? "sub-receta"}`}
              onClick={() => { setFilas((fs) => fs.filter((x) => x.subreceta_id !== f.subreceta_id)); setCambiado(true); }}>
              <X className="h-4 w-4" />
            </Button>
          </div>
        );
      })}
      <div className="flex flex-wrap items-center gap-2">
        <Select value={nueva} onValueChange={setNueva}>
          <SelectTrigger className="h-8 flex-1 text-sm"><SelectValue placeholder="Agregar una receta como sub-receta" /></SelectTrigger>
          <SelectContent>
            {opciones.map((p) => (
              <SelectItem key={p.id} value={p.id}>{p.nombre}{p.es_subreceta ? " · sub-receta" : ""}</SelectItem>
            ))}
          </SelectContent>
        </Select>
        <Button size="sm" variant="outline" className="h-8" disabled={!nueva}
          onClick={() => { setFilas((fs) => [...fs, { subreceta_id: nueva, cantidad: 1 }]); setNueva(""); setCambiado(true); }}>
          <Plus className="mr-1 h-4 w-4" />Agregar
        </Button>
        {cambiado && (
          <Button size="sm" className="h-8" disabled={guardar.isPending} onClick={() => guardar.mutate()}>
            <Save className="mr-1 h-4 w-4" />Guardar sub-recetas
          </Button>
        )}
      </div>
    </section>
  );
}

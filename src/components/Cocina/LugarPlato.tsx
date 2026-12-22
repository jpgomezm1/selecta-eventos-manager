import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { lugaresEvento, marcarLugarPlato, type LugarPlato } from "@/integrations/supabase/apiCocina";
import { useCan } from "@/hooks/useCan";
import { mensajeError } from "@/lib/errores";
import { cn } from "@/lib/utils";

const LUGARES: [LugarPlato, string][] = [
  ["cocina", "En la 10A"],
  ["evento", "Se termina allá"],
  ["bodega", "Sale de bodega"],
];

function useLugaresEvento(eventoId: string) {
  return useQuery({ queryKey: ["lugares-evento", eventoId], queryFn: () => lugaresEvento(eventoId) });
}

/**
 * QA3 #13 (decisión de JP 2026-12-09) · producción marca, por evento, dónde se hace cada plato.
 * Viene sugerido por lo que se marcó antes (o bebidas → bodega); "sugerido" = todavía nadie lo confirmó.
 */
export function LugarPlatoSelector({ eventoId, platoId }: { eventoId: string; platoId: string }) {
  const qc = useQueryClient();
  const puede = useCan()(["admin", "produccion"]);
  const { data } = useLugaresEvento(eventoId);
  const actual = data?.find((x) => x.plato_id === platoId);
  const marcar = useMutation({
    mutationFn: (l: LugarPlato) => marcarLugarPlato(eventoId, platoId, l),
    onSuccess: () => ["lugares-evento", "plan-produccion", "despacho-evento"].forEach((k) => qc.invalidateQueries({ queryKey: [k] })),
    onError: (e) => toast.error("No se pudo cambiar", { description: mensajeError(e) }),
  });
  if (!actual) return null;
  if (!puede) {
    return <p className="px-2 pb-2 text-[12.5px] text-muted-foreground">{LUGARES.find(([k]) => k === actual.lugar)?.[1]}</p>;
  }
  return (
    <div className="flex flex-wrap items-center gap-1.5 px-2 pb-2" role="group" aria-label="Dónde se hace">
      {LUGARES.map(([k, t]) => (
        <button
          key={k}
          type="button"
          aria-pressed={actual.lugar === k}
          disabled={marcar.isPending}
          onClick={() => marcar.mutate(k)}
          className={cn(
            "min-h-[40px] border px-3 text-[13px]",
            actual.lugar === k ? "border-primary bg-primary/10 font-medium text-foreground" : "border-border text-muted-foreground hover:text-foreground"
          )}
        >
          {t}
        </button>
      ))}
      {!actual.confirmado && <span className="text-[12px] text-muted-foreground">sugerido</span>}
    </div>
  );
}

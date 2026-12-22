import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { fetchChecklistData as checklistDelEvento } from "@/integrations/supabase/apiEventoChecklist";
import { Progress } from "@/components/ui/progress";
import { Button } from "@/components/ui/button";
import { useNavigate } from "react-router-dom";
import {
  CheckCircle2,
  Circle,
  ClipboardList,
  ExternalLink,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { computeChecklist } from "@/lib/eventoChecklist";

type Props = {
  cotizacionVersionId: string;
};

// QA 21-dic (hallazgo 26): la cotización usaba su propia lista de tareas, desactualizada (78 % aquí
// y 90 % en Eventos). Ahora usa la misma de la ficha del evento.
async function fetchChecklistData(versionId: string) {
  const { data: evento, error } = await supabase.from("eventos").select("id").eq("cotizacion_version_id", versionId).maybeSingle();
  if (error) throw error;
  if (!evento) return null;
  return { eventoId: evento.id as string, checklistData: await checklistDelEvento(evento.id as string) };
}

export function CotizacionChecklist({ cotizacionVersionId }: Props) {
  const nav = useNavigate();

  const { data, isLoading } = useQuery({
    queryKey: ["cotizacion-checklist", cotizacionVersionId],
    queryFn: () => fetchChecklistData(cotizacionVersionId),
    enabled: !!cotizacionVersionId,
  });

  if (isLoading) {
    return (
      <div className="flex justify-center py-4">
        <div className="w-5 h-5 rounded-full bg-muted/70 animate-pulse" />
      </div>
    );
  }

  if (!data) return null;

  const { eventoId, checklistData } = data;
  const checklist = computeChecklist(checklistData);

  return (
    <section aria-labelledby="checklist-cotizacion" className="space-y-4">
      <h2 id="checklist-cotizacion" className="flex items-center gap-1.5 text-[15px] font-semibold text-foreground">
        <ClipboardList className="h-3.5 w-3.5 text-muted-foreground" aria-hidden />
        Checklist del evento
      </h2>
      <div className="space-y-4">
        {/* Progress bar */}
        <div className="space-y-1.5">
          <div className="flex items-center justify-between text-sm">
            <span className="text-muted-foreground font-medium">Progreso</span>
            <span className="font-bold text-foreground">
              {checklist.completedCount}/{checklist.totalCount}
            </span>
          </div>
          <Progress value={checklist.percent} className="h-2" />
          <p className="text-xs text-muted-foreground">{checklist.percent}% completado</p>
        </div>

        {/* Checklist items */}
        <div className="space-y-1">
          {checklist.items.map((item) => (
            <div
              key={item.key}
              className={cn(
                "flex items-center gap-2 px-2 py-1.5 rounded-md text-sm",
                item.completed ? "text-muted-foreground" : "text-foreground"
              )}
            >
              {item.completed ? (
                <CheckCircle2 className="h-4 w-4 text-primary flex-shrink-0" />
              ) : (
                <Circle className="h-4 w-4 text-muted-foreground/40 flex-shrink-0" />
              )}
              <span className={cn(item.completed && "line-through")}>
                {item.label}
              </span>
            </div>
          ))}
        </div>

        {/* Link to event */}
        <Button
          variant="outline"
          size="sm"
          className="w-full text-sm"
          onClick={() => nav(`/eventos/${eventoId}`)}
        >
          Ver evento completo
          <ExternalLink className="h-3.5 w-3.5 ml-1.5" />
        </Button>
      </div>
    </section>
  );
}

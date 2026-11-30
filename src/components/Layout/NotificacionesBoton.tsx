import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Bell } from "lucide-react";
import { useNavigate } from "react-router-dom";
import { formatDistanceToNow } from "date-fns";
import { es } from "date-fns/locale";
import { Button } from "@/components/ui/button";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { listNotificaciones, marcarNotificacionesLeidas } from "@/integrations/supabase/apiAprobaciones";
import { cn } from "@/lib/utils";

/** Centro de avisos de la app (F0.4.6, parte interna). */
export function NotificacionesBoton({ compacto }: { compacto: boolean }) {
  const qc = useQueryClient();
  const navigate = useNavigate();
  const { data = [] } = useQuery({
    queryKey: ["notificaciones"],
    queryFn: listNotificaciones,
    refetchInterval: 60_000,
  });
  const sinLeer = data.filter((n) => !n.leida_at);
  const marcar = useMutation({
    mutationFn: () => marcarNotificacionesLeidas(sinLeer.map((n) => n.id)),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["notificaciones"] }),
  });

  return (
    <Popover onOpenChange={(abierto) => !abierto && sinLeer.length > 0 && marcar.mutate()}>
      <PopoverTrigger asChild>
        <Button
          variant="ghost"
          aria-label={sinLeer.length ? `Avisos, ${sinLeer.length} sin leer` : "Avisos"}
          className={cn(
            "relative text-sidebar-foreground/70 hover:bg-sidebar-accent hover:text-sidebar-foreground",
            compacto ? "h-10 w-10 p-0" : "h-9 w-full justify-start gap-3 px-3 text-[13px]"
          )}
        >
          <Bell className="h-4 w-4" strokeWidth={1.75} />
          {!compacto && <span>Avisos</span>}
          {sinLeer.length > 0 && (
            <span
              className={cn(
                "rounded-full bg-warning px-1.5 text-[10px] font-semibold leading-4 text-warning-foreground tabular-nums",
                compacto ? "absolute -right-1 -top-1" : "ml-auto"
              )}
            >
              {sinLeer.length}
            </span>
          )}
        </Button>
      </PopoverTrigger>
      <PopoverContent side="right" align="end" className="w-80 p-0">
        <div className="border-b border-border px-4 py-3 text-sm font-medium">Avisos</div>
        {data.length === 0 ? (
          <p className="px-4 py-6 text-sm text-muted-foreground">No tienes avisos.</p>
        ) : (
          <ul className="max-h-96 overflow-y-auto">
            {data.map((n) => (
              <li key={n.id}>
                <button
                  type="button"
                  onClick={() => n.enlace && navigate(n.enlace)}
                  className={cn(
                    "w-full border-b border-border px-4 py-3 text-left hover:bg-muted/50",
                    !n.leida_at && "bg-warning/5"
                  )}
                >
                  <p className="text-sm font-medium text-foreground">{n.titulo}</p>
                  {n.cuerpo && <p className="line-clamp-2 text-xs text-muted-foreground">{n.cuerpo}</p>}
                  <p className="mt-1 text-[11px] text-muted-foreground">
                    hace {formatDistanceToNow(new Date(n.created_at), { locale: es })}
                  </p>
                </button>
              </li>
            ))}
          </ul>
        )}
      </PopoverContent>
    </Popover>
  );
}

import { useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Clock } from "lucide-react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { Label } from "@/components/ui/label";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { supabase } from "@/integrations/supabase/client";
import { useCan } from "@/hooks/useCan";
import { confirmar } from "@/lib/confirmar";
import { mensajeError } from "@/lib/errores";
import {
  accionHacia,
  ESTADO_EVENTO_LABEL,
  ESTADO_EVENTO_TONO,
  ROLES_PARA,
  TRANSICIONES,
  type EstadoEvento,
} from "@/lib/estadosEvento";

async function cambiarEstado(eventoId: string, nuevo: EstadoEvento, motivo?: string) {
  const { error } = await supabase.rpc("fn_cambiar_estado_evento", {
    p_evento_id: eventoId,
    p_nuevo: nuevo,
    p_motivo: motivo,
  });
  if (error) throw error;
}

const hhmm = (t?: string | null) => (t ? t.slice(0, 5) : null);

/** Estado, horario y acciones del evento (F0.5.1, F0.5.2). */
export function EstadoEventoAcciones({
  eventoId,
  estado,
  horaInicio,
  horaFin,
  horaMontaje,
}: {
  eventoId: string;
  estado: EstadoEvento;
  horaInicio?: string | null;
  horaFin?: string | null;
  horaMontaje?: string | null;
}) {
  const qc = useQueryClient();
  const can = useCan();
  const [cancelando, setCancelando] = useState(false);
  const [motivo, setMotivo] = useState("");

  const mut = useMutation({
    mutationFn: ({ nuevo, motivo }: { nuevo: EstadoEvento; motivo?: string }) => cambiarEstado(eventoId, nuevo, motivo),
    onSuccess: (_, { nuevo }) => {
      qc.invalidateQueries();
      toast.success(`Evento ${ESTADO_EVENTO_LABEL[nuevo].toLowerCase()}`);
      setCancelando(false);
      setMotivo("");
    },
    onError: (e) => toast.error("No se pudo cambiar el estado", { description: mensajeError(e) }),
  });

  const pasos = (TRANSICIONES[estado] ?? []).filter((p) => can(ROLES_PARA[p]));
  const horario =
    hhmm(horaInicio) && hhmm(horaFin)
      ? `${hhmm(horaInicio)}–${hhmm(horaFin)}${hhmm(horaMontaje) ? ` · montaje ${hhmm(horaMontaje)}` : ""}`
      : null;

  const ir = async (nuevo: EstadoEvento) => {
    if (nuevo === "cancelado") return setCancelando(true);
    if (nuevo === "congelado") {
      const ok = await confirmar({
        title: "¿Congelar el evento?",
        description: "Desde aquí, los cambios de invitados o menú se piden como cambio tardío y necesitan aprobación.",
        confirmText: "Congelar",
      });
      if (!ok) return;
    }
    mut.mutate({ nuevo });
  };

  return (
    <div className="flex flex-wrap items-center gap-2">
      <Badge variant="outline" className={ESTADO_EVENTO_TONO[estado]}>
        {ESTADO_EVENTO_LABEL[estado]}
      </Badge>
      {horario && (
        <span className="inline-flex items-center gap-1 text-sm text-muted-foreground tabular-nums">
          <Clock className="h-3.5 w-3.5" strokeWidth={1.75} />
          {horario}
        </span>
      )}
      {pasos.map((p) => (
        <Button
          key={p}
          size="sm"
          variant={p === "cancelado" || TRANSICIONES[p]?.includes(estado) ? "outline" : "default"}
          className={p === "cancelado" ? "text-destructive" : undefined}
          disabled={mut.isPending}
          onClick={() => ir(p)}
        >
          {accionHacia(estado, p)}
        </Button>
      ))}

      <Dialog open={cancelando} onOpenChange={setCancelando}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>¿Cancelar el evento?</DialogTitle>
            <DialogDescription>
              Sale de producción, compras y del panorama. El motivo queda en el historial.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-2">
            <Label htmlFor="motivo-cancelacion">Motivo *</Label>
            <Textarea
              id="motivo-cancelacion"
              rows={3}
              value={motivo}
              onChange={(e) => setMotivo(e.target.value)}
              placeholder="Ej: el cliente aplazó el evento sin fecha"
            />
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setCancelando(false)}>
              Volver
            </Button>
            <Button
              variant="destructive"
              disabled={!motivo.trim() || mut.isPending}
              onClick={() => mut.mutate({ nuevo: "cancelado", motivo })}
            >
              Cancelar evento
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

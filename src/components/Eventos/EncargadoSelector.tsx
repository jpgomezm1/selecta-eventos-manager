import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { UserCheck } from "lucide-react";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { listPerfiles } from "@/integrations/supabase/apiUsuarios";
import { asignarEncargado } from "@/integrations/supabase/apiEncargado";
import { mensajeError } from "@/lib/errores";

const NADIE = "__nadie__";

/**
 * Encargado del evento (F0.3.4): cualquier usuario, sea cual sea su rol. Ve el
 * evento en "Mis eventos de hoy", recibe el menaje y cuenta al recoger.
 */
export function EncargadoSelector({
  eventoId,
  encargadoId,
  editable,
}: {
  eventoId: string;
  encargadoId: string | null | undefined;
  editable: boolean;
}) {
  const qc = useQueryClient();
  const { data: perfiles = [] } = useQuery({ queryKey: ["perfiles"], queryFn: listPerfiles });
  const nombre = perfiles.find((p) => p.user_id === encargadoId)?.nombre;

  const asignar = useMutation({
    mutationFn: (userId: string | null) => asignarEncargado(eventoId, userId),
    onSuccess: (_d, userId) => {
      qc.invalidateQueries({ queryKey: ["evento", eventoId] });
      qc.invalidateQueries();
      const n = perfiles.find((p) => p.user_id === userId)?.nombre;
      toast.success(userId ? `${n ?? "La persona"} quedó como encargado y recibió el aviso` : "El evento quedó sin encargado");
    },
    onError: (e) => toast.error("No se pudo asignar", { description: mensajeError(e) }),
  });

  if (!editable) {
    return (
      <span className="inline-flex items-center gap-1 text-sm text-muted-foreground">
        <UserCheck className="h-4 w-4" />
        Encargado: {nombre ?? "sin asignar"}
      </span>
    );
  }

  return (
    <div className="flex items-center gap-2">
      <UserCheck className="h-4 w-4 text-muted-foreground" aria-hidden />
      <Select
        value={encargadoId ?? NADIE}
        onValueChange={(v) => asignar.mutate(v === NADIE ? null : v)}
        disabled={asignar.isPending}
      >
        <SelectTrigger className="h-9 w-auto min-w-44 gap-2 border-transparent bg-transparent px-2 hover:bg-muted/60" aria-label="Encargado del evento">
          <SelectValue placeholder="Encargado del evento" />
        </SelectTrigger>
        <SelectContent>
          <SelectItem value={NADIE}>Sin encargado</SelectItem>
          {[...perfiles]
            .filter((p) => p.nombre)
            .sort((a, b) => a.nombre.localeCompare(b.nombre, "es"))
            .map((p) => (
              <SelectItem key={p.user_id} value={p.user_id}>
                {p.nombre}
              </SelectItem>
            ))}
        </SelectContent>
      </Select>
    </div>
  );
}

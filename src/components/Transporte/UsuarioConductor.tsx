import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { mensajeError } from "@/lib/errores";
import { asignarConductor, conductores, vehiculosConductor } from "@/integrations/supabase/apiHojaRuta";

const NADIE = "__nadie__";

/** F3.2.1 · qué usuario conductor ve la hoja de ruta de este camión. */
export function UsuarioConductor({ vehiculoId, editable }: { vehiculoId: string; editable: boolean }) {
  const qc = useQueryClient();
  const lista = useQuery({ queryKey: ["conductores"], queryFn: conductores, enabled: editable });
  const asignados = useQuery({ queryKey: ["vehiculos-conductor"], queryFn: vehiculosConductor, enabled: editable });
  const actual = asignados.data?.find((a) => a.vehiculo_id === vehiculoId)?.user_id ?? null;
  const asignar = useMutation({
    mutationFn: (userId: string | null) => asignarConductor(vehiculoId, userId),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["vehiculos-conductor"] });
      toast.success("Conductor de la app actualizado");
    },
    onError: (e) => toast.error("No se pudo asignar el conductor", { description: mensajeError(e) }),
  });
  if (!editable) return null;
  return (
    <div className="mt-3 flex flex-wrap items-center gap-2 text-[12.5px]">
      <span className="text-muted-foreground">Ve la hoja de ruta en la app:</span>
      <Select value={actual ?? NADIE} onValueChange={(v) => asignar.mutate(v === NADIE ? null : v)} disabled={asignar.isPending}>
        <SelectTrigger className="h-8 w-56"><SelectValue /></SelectTrigger>
        <SelectContent>
          <SelectItem value={NADIE}>Nadie (sin asignar)</SelectItem>
          {(lista.data ?? []).map((c) => <SelectItem key={c.user_id} value={c.user_id}>{c.nombre}</SelectItem>)}
        </SelectContent>
      </Select>
      {lista.data && lista.data.length === 0 && <span className="text-warning">No hay usuarios con rol de conductor: créalos en Usuarios.</span>}
    </div>
  );
}

import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useAuth } from "@/hooks/useAuth";
import { hasAnyRole } from "@/types/roles";
import { formatCOP } from "@/lib/formato";
import { mensajeError } from "@/lib/errores";
import { guardarTarifaZonaMoto, listarZonasMoto } from "@/integrations/supabase/apiTramos";

/** F2.4.8 · tarifas de moto por zona (To Go y entregas pequeñas). Fuera de zona: mensajería externa. */
export function ZonasMotoPanel() {
  const { roles } = useAuth();
  const puedeEditar = hasAnyRole(roles, ["admin", "logistica"]);
  const qc = useQueryClient();
  const [edicion, setEdicion] = useState<Record<string, string>>({});
  const { data: zonas = [] } = useQuery({ queryKey: ["zonas-moto"], queryFn: listarZonasMoto });
  const guardar = useMutation({
    mutationFn: (p: { id: string; tarifa: number }) => guardarTarifaZonaMoto(p.id, p.tarifa),
    onSuccess: (_r, p) => {
      qc.invalidateQueries({ queryKey: ["zonas-moto"] });
      setEdicion((e) => {
        const n = { ...e };
        delete n[p.id];
        return n;
      });
      toast.success("Tarifa de moto guardada");
    },
    onError: (e) => toast.error("No se pudo guardar", { description: mensajeError(e) }),
  });

  return (
    <section className="space-y-3">
      <div>
        <h2 className="kicker">Moto</h2>
        <p className="text-[13px] text-muted-foreground">
          Tarifas de moto desde Selecta (To Go y entregas pequeñas). Otras ubicaciones se cotizan con mensajería externa.
        </p>
      </div>
      <ul className="divide-y divide-border rounded-md border border-border text-[13px]">
        {zonas.map((z) => (
          <li key={z.id} className="flex flex-wrap items-center justify-between gap-2 px-3 py-2">
            <span>
              {z.nombre}
              <span className="block text-xs text-muted-foreground">{z.municipios.join(", ")}</span>
            </span>
            {edicion[z.id] !== undefined ? (
              <span className="flex gap-1">
                <Input type="number" min={0} className="h-8 w-28 text-right" value={edicion[z.id]} aria-label={`Tarifa de ${z.nombre}`}
                  onChange={(e) => setEdicion((x) => ({ ...x, [z.id]: e.target.value }))} />
                <Button size="sm" className="h-8" disabled={guardar.isPending || !(Number(edicion[z.id]) >= 0)}
                  onClick={() => guardar.mutate({ id: z.id, tarifa: Number(edicion[z.id]) })}>Guardar</Button>
              </span>
            ) : puedeEditar ? (
              <button type="button" className="tabular-nums underline-offset-2 hover:underline" onClick={() => setEdicion((x) => ({ ...x, [z.id]: String(z.tarifa) }))}>
                {formatCOP(z.tarifa)}
              </button>
            ) : (
              <span className="tabular-nums">{formatCOP(z.tarifa)}</span>
            )}
          </li>
        ))}
      </ul>
    </section>
  );
}

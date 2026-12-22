import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { LogIn, LogOut, Users } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { equipoTurno, marcarEquipoTurno } from "@/integrations/supabase/apiTurno";
import { mensajeError } from "@/lib/errores";

const hora = (iso: string | null) =>
  iso ? new Date(iso).toLocaleTimeString("es-CO", { hour: "2-digit", minute: "2-digit", hourCycle: "h23", timeZone: "America/Bogota" }) : null;

/**
 * QA2 #35 · si el link es de un capitán o coordinador, debajo de su turno aparece su equipo y marca
 * la llegada y la salida de cada uno (cuenta como la marca del encargado). Para los demás no aparece nada.
 */
export function EquipoCapitanTurno({ token }: { token: string }) {
  const qc = useQueryClient();
  const { data } = useQuery({ queryKey: ["turno-equipo", token], queryFn: () => equipoTurno(token), retry: 1, refetchInterval: 60_000 });
  const marcar = useMutation({
    mutationFn: (m: { id: string; tipo: "entrada" | "salida" }) => marcarEquipoTurno(token, m.id, m.tipo),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["turno-equipo", token] }),
    onError: (e) => toast.error("No se pudo registrar", { description: mensajeError(e) }),
  });
  if (!data || data.equipo.length === 0) return null;

  return (
    <section className="space-y-3">
      <h2 className="flex items-center gap-2 text-[15px] font-semibold">
        <Users className="h-4 w-4" />Tu equipo ({data.equipo.length})
      </h2>
      {!data.puede_marcar && <p className="text-[13px] text-muted-foreground">El día del evento marcas aquí la llegada y la salida de cada uno.</p>}
      <ul className="divide-y divide-border border-y border-border">
        {data.equipo.map((p) => (
          <li key={p.id} className="flex flex-wrap items-center gap-x-3 gap-y-2 py-3">
            <div className="min-w-0 flex-1">
              <p className="text-[15px] font-medium">{p.nombre}</p>
              <p className="text-[12.5px] text-muted-foreground">
                {p.cargo}
                {p.hora_inicio && ` · ${p.hora_inicio}${p.hora_fin ? `–${p.hora_fin}` : ""}`}
                {p.ausente && " · no vino"}
              </p>
              <p className="text-[12.5px] tabular-nums text-muted-foreground">
                Llegó {hora(p.entrada_at) ?? "—"} · Salió {hora(p.salida_at) ?? "—"}
              </p>
            </div>
            {data.puede_marcar && !p.ausente && (
              <div className="flex gap-2">
                {!p.entrada_at && (
                  <Button size="sm" className="h-10" disabled={marcar.isPending} onClick={() => marcar.mutate({ id: p.id, tipo: "entrada" })}>
                    <LogIn className="mr-1 h-4 w-4" />Llegó
                  </Button>
                )}
                {p.entrada_at && !p.salida_at && (
                  <Button size="sm" variant="outline" className="h-10" disabled={marcar.isPending} onClick={() => marcar.mutate({ id: p.id, tipo: "salida" })}>
                    <LogOut className="mr-1 h-4 w-4" />Salió
                  </Button>
                )}
              </div>
            )}
          </li>
        ))}
      </ul>
    </section>
  );
}

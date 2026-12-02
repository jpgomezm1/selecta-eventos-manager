import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Siren } from "lucide-react";
import { Button } from "@/components/ui/button";
import { enviosUrgentes, marcarEnvioUrgente } from "@/integrations/supabase/apiEncargado";
import { useCan } from "@/hooks/useCan";
import { confirmar } from "@/lib/confirmar";
import { mensajeError } from "@/lib/errores";

const hace = (iso: string) => {
  const min = Math.round((Date.now() - new Date(iso).getTime()) / 60000);
  return min < 60 ? `hace ${Math.max(min, 1)} min` : `hace ${Math.round(min / 60)} h`;
};

/**
 * Envíos urgentes (F1.3.11): lo que no llegó al evento según la recepción del
 * encargado, atribuido a error de despacho. Va arriba de la bandeja de bodega.
 */
export function EnviosUrgentes() {
  const qc = useQueryClient();
  const can = useCan();
  const puede = can(["admin", "bodega", "logistica"]);
  const { data = [] } = useQuery({ queryKey: ["envios-urgentes"], queryFn: enviosUrgentes, refetchInterval: 60_000 });

  const marcar = useMutation({
    mutationFn: (p: { id: string; estado: "enviado" | "cancelado" }) => marcarEnvioUrgente(p.id, p.estado),
    onSuccess: (_d, p) => {
      qc.invalidateQueries({ queryKey: ["envios-urgentes"] });
      toast.success(p.estado === "enviado" ? "Envío urgente marcado como enviado" : "Envío urgente cancelado");
    },
    onError: (e) => toast.error("No se pudo actualizar", { description: mensajeError(e) }),
  });

  if (data.length === 0) return null;
  return (
    <section className="space-y-1 border-l-2 border-destructive pl-4" role="alert">
      <p className="flex items-center gap-2 text-[15px] font-semibold text-destructive">
        <Siren className="h-4 w-4 text-destructive" />
        {data.length === 1 ? "1 envío urgente" : `${data.length} envíos urgentes`}
      </p>
      <ul>
        {data.map((u) => (
          <li key={u.id} className="flex flex-wrap items-center gap-3 border-b border-border py-2.5 text-[13px] last:border-b-0">
            <div className="min-w-0 flex-1">
              <p className="font-medium">
                {u.nombre_evento} <span className="text-xs font-normal text-muted-foreground">· {hace(u.created_at)} · error de despacho</span>
              </p>
              <p className="text-muted-foreground">
                {u.items
                  .map((i) => i.no_llego > 0 || i.llego_roto > 0
                    ? `${i.nombre}: ${[i.no_llego > 0 && `${i.no_llego} no llegaron`, i.llego_roto > 0 && `${i.llego_roto} llegaron rotos`].filter(Boolean).join(" y ")}`
                    : `${i.cantidad} × ${i.nombre}`)
                  .join(" · ")}
              </p>
              {u.ubicacion && <p className="text-xs text-muted-foreground">Llevar a: {u.ubicacion}</p>}
            </div>
            {puede && (
              <div className="flex w-full gap-2 sm:w-auto">
                <Button size="sm" className="h-11 flex-1 sm:h-9 sm:flex-none" disabled={marcar.isPending} onClick={() => marcar.mutate({ id: u.id, estado: "enviado" })}>
                  Marcar enviado
                </Button>
                <Button
                  size="sm"
                  variant="ghost"
                  className="h-11 sm:h-9"
                  disabled={marcar.isPending}
                  onClick={async () => {
                    if (await confirmar({ title: `¿Cancelar el envío urgente de ${u.nombre_evento}?`, destructive: true }))
                      marcar.mutate({ id: u.id, estado: "cancelado" });
                  }}
                >
                  Cancelar
                </Button>
              </div>
            )}
          </li>
        ))}
      </ul>
    </section>
  );
}

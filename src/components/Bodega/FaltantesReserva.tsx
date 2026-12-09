import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { AlertTriangle, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { agregarSustituto, faltantesSolicitud, type FaltanteReserva } from "@/integrations/supabase/apiBodega";
import { mensajeError } from "@/lib/errores";
import { formatNumero } from "@/lib/formato";

/**
 * Recorrido #65 · lo que no alcanzó al reservar ya no desaparece en bodega: se ve aquí con los
 * sustitutos libres esas fechas (misma categoría o nombre parecido). Al elegir uno, entra a la
 * reserva y a esta solicitud, y el faltante baja.
 */
export function FaltantesReserva({ solicitudId, eventoId, puedeCambiar }: { solicitudId: string; eventoId: string; puedeCambiar: boolean }) {
  const { data = [] } = useQuery({ queryKey: ["bodega-faltantes", solicitudId], queryFn: () => faltantesSolicitud(solicitudId) });
  if (data.length === 0) return null;
  return (
    <section className="space-y-3 border-l-2 border-l-warning pl-3">
      <p className="flex items-center gap-1.5 text-[13px] font-medium text-foreground">
        <AlertTriangle className="h-4 w-4 text-warning" />
        No alcanzó al reservar
      </p>
      {data.map((f) => (
        <FilaFaltante key={f.menaje_id} f={f} solicitudId={solicitudId} eventoId={eventoId} puedeCambiar={puedeCambiar} />
      ))}
    </section>
  );
}

function FilaFaltante({ f, solicitudId, eventoId, puedeCambiar }: { f: FaltanteReserva; solicitudId: string; eventoId: string; puedeCambiar: boolean }) {
  const qc = useQueryClient();
  const [sust, setSust] = useState(f.sustitutos[0]?.menaje_id ?? "");
  const elegido = f.sustitutos.find((s) => s.menaje_id === sust);
  const [cant, setCant] = useState("");
  const cantidad = cant === "" ? Math.min(f.faltan, elegido?.libre ?? 0) : Number(cant);

  const agregar = useMutation({
    mutationFn: () => agregarSustituto(eventoId, f.menaje_id, sust, cantidad),
    onSuccess: () => {
      toast.success(`${formatNumero(cantidad)} ${elegido?.nombre} en lugar de ${f.nombre}`);
      ["bodega-faltantes", "bodega-alistamiento", "bodega-solicitud"].forEach((k) => qc.invalidateQueries({ queryKey: [k, solicitudId] }));
      qc.invalidateQueries({ queryKey: ["bodega-bandeja"] });
      setCant("");
    },
    onError: (e) => toast.error("No se pudo agregar el sustituto", { description: mensajeError(e) }),
  });

  return (
    <div className="space-y-2 text-[13px]">
      <p>
        <span className="font-medium">{f.nombre}</span>: faltan <span className="tabular-nums">{formatNumero(f.faltan)}</span>
      </p>
      {f.sustitutos.length === 0 ? (
        <p className="text-muted-foreground">No hay nada parecido libre esas fechas. Avisa al comercial (traslado o subalquiler).</p>
      ) : puedeCambiar ? (
        <div className="flex flex-wrap items-center gap-2">
          <Select value={sust} onValueChange={(v) => { setSust(v); setCant(""); }}>
            <SelectTrigger className="h-10 w-full sm:w-72"><SelectValue placeholder="Sustituto" /></SelectTrigger>
            <SelectContent>
              {f.sustitutos.map((s) => (
                <SelectItem key={s.menaje_id} value={s.menaje_id}>{s.nombre} · {formatNumero(s.libre)} libres</SelectItem>
              ))}
            </SelectContent>
          </Select>
          <Input
            aria-label="Cuántas"
            inputMode="numeric"
            className="h-10 w-20 text-right tabular-nums"
            value={cant === "" ? String(cantidad) : cant}
            onChange={(e) => setCant(e.target.value.replace(/\D/g, ""))}
          />
          <Button size="sm" className="h-10" disabled={!sust || cantidad <= 0 || cantidad > (elegido?.libre ?? 0) || agregar.isPending} onClick={() => agregar.mutate()}>
            {agregar.isPending && <Loader2 className="mr-1.5 h-4 w-4 animate-spin" />}Usar este
          </Button>
        </div>
      ) : (
        <p className="text-muted-foreground">Se podría usar: {f.sustitutos.map((s) => `${s.nombre} (${formatNumero(s.libre)})`).join(", ")}</p>
      )}
    </div>
  );
}

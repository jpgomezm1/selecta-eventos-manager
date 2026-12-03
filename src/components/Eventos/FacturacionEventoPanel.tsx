import { useEffect, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { CheckCircle2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { definirFacturacion, getFacturacionEvento, listEmpresasEmisoras } from "@/integrations/supabase/apiCartera";
import { useCan } from "@/hooks/useCan";
import { mensajeError } from "@/lib/errores";
import { formatFecha } from "@/lib/formato";

/**
 * Con qué empresa se factura el evento. Lo define Finanzas, no el comercial
 * (2026-12-03): el evento nace con la empresa sugerida y Finanzas la confirma o la cambia.
 */
export function FacturacionEventoPanel({ eventoId }: { eventoId: string }) {
  const can = useCan();
  const puedeDefinir = can(["admin", "finanzas"]);
  const qc = useQueryClient();
  const { data: emisoras = [] } = useQuery({ queryKey: ["cartera-emisoras"], queryFn: listEmpresasEmisoras });
  const { data: fact } = useQuery({ queryKey: ["evento-facturacion", eventoId], queryFn: () => getFacturacionEvento(eventoId) });
  const [elegida, setElegida] = useState("");
  useEffect(() => setElegida(fact?.empresa_emisora_id ?? ""), [fact?.empresa_emisora_id]);

  const guardar = useMutation({
    mutationFn: () => definirFacturacion(eventoId, elegida),
    onSuccess: () => {
      toast.success(`Facturación definida: ${emisoras.find((e) => e.id === elegida)?.nombre ?? ""}`);
      qc.invalidateQueries({ queryKey: ["evento-facturacion", eventoId] });
      qc.invalidateQueries({ queryKey: ["evento-checklist", eventoId] });
    },
    onError: (e) => toast.error("No se pudo definir la facturación", { description: mensajeError(e) }),
  });

  if (!fact) return null;
  const definida = !!fact.facturacion_definida_en;
  const actual = emisoras.find((e) => e.id === fact.empresa_emisora_id)?.nombre;
  const cambio = elegida && (elegida !== fact.empresa_emisora_id || !definida);

  return (
    <div className="space-y-3">
      <p className="text-[13px] text-muted-foreground" role="status">
        {definida ? (
          <>
            <CheckCircle2 className="mr-1 inline h-3.5 w-3.5 text-primary" aria-hidden />
            Se factura por <strong className="text-foreground">{actual ?? "—"}</strong> · definida el {formatFecha(fact.facturacion_definida_en)}
          </>
        ) : (
          <>
            <span className="text-warning">Pendiente de Finanzas.</span> Sugerida: <strong className="text-foreground">{actual ?? "sin sugerencia"}</strong>
          </>
        )}
      </p>
      {puedeDefinir && (
        <div className="flex flex-wrap items-center gap-2">
          <Select value={elegida} onValueChange={setElegida}>
            <SelectTrigger aria-label="Empresa que factura" className="h-11 w-56"><SelectValue placeholder="Empresa que factura" /></SelectTrigger>
            <SelectContent>
              {emisoras.map((e) => (
                <SelectItem key={e.id} value={e.id}>{e.nombre}</SelectItem>
              ))}
            </SelectContent>
          </Select>
          <Button className="h-11" disabled={!cambio || guardar.isPending} onClick={() => guardar.mutate()}>
            {definida ? "Cambiar" : "Confirmar facturación"}
          </Button>
        </div>
      )}
    </div>
  );
}

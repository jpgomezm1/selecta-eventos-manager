import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { BadgePercent } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { aprobacionesDe, solicitarAprobacion } from "@/integrations/supabase/apiAprobaciones";
import { mensajeError } from "@/lib/errores";
import { formatCOP } from "@/lib/formato";

/**
 * Precio especial con aprobación (F0.4.7). Quien no es administración no fija
 * el total a mano: lo pide, y al aprobarse se aplica solo. Mientras esté
 * pendiente se ve el estado y no se puede pedir otra vez.
 */
export function SolicitarPrecioEspecial({
  versionId,
  nombreOpcion,
  totalActual,
}: {
  versionId: string;
  nombreOpcion: string;
  totalActual: number;
}) {
  const qc = useQueryClient();
  const [abierto, setAbierto] = useState(false);
  const [total, setTotal] = useState("");
  const [motivo, setMotivo] = useState("");
  const clave = ["aprobaciones-de", "cotizacion_version", versionId];
  const { data: solicitudes = [] } = useQuery({
    queryKey: clave,
    queryFn: () => aprobacionesDe("cotizacion_version", versionId),
  });
  const ultima = solicitudes.find((s) => s.tipo === "override_total");
  const pendiente = ultima?.estado === "pendiente";

  const nuevo = Number(total.replace(/\D/g, ""));
  const valido = nuevo > 0 && nuevo !== totalActual && motivo.trim().length > 0;

  const pedir = useMutation({
    mutationFn: () =>
      solicitarAprobacion({
        tipo: "override_total",
        entidad: "cotizacion_version",
        entidadId: versionId,
        motivo: `${nombreOpcion}: ${motivo.trim()}`,
        payload: { total_override: nuevo },
        impacto: { total_actual: totalActual, diferencia: nuevo - totalActual },
      }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: clave });
      qc.invalidateQueries({ queryKey: ["aprobaciones-pendientes"] });
      toast.success("Solicitud enviada a Catalina y Sandra");
      setAbierto(false);
      setTotal("");
      setMotivo("");
    },
    onError: (e) => toast.error("No se pudo enviar", { description: mensajeError(e) }),
  });

  return (
    <>
      {ultima && (
        <Badge
          variant="outline"
          className={
            ultima.estado === "pendiente"
              ? "border-warning/40 text-warning"
              : ultima.estado === "aprobada"
                ? "border-primary/40 text-primary"
                : "border-destructive/40 text-destructive"
          }
          title={ultima.comentario ?? undefined}
        >
          Precio especial {ultima.estado}
        </Badge>
      )}
      {!pendiente && (
        <Button variant="outline" size="sm" onClick={() => setAbierto(true)}>
          <BadgePercent className="mr-1.5 h-4 w-4" strokeWidth={1.75} />
          Pedir precio especial
        </Button>
      )}
      <Dialog open={abierto} onOpenChange={setAbierto}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Precio especial · {nombreOpcion}</DialogTitle>
            <DialogDescription>
              Total actual {formatCOP(totalActual)}. Catalina o Sandra lo aprueban; al aprobarse se aplica solo.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-4">
            <div className="space-y-2">
              <Label htmlFor={`pe-total-${versionId}`}>Total propuesto *</Label>
              <Input
                id={`pe-total-${versionId}`}
                inputMode="numeric"
                placeholder="Ej: 4500000"
                value={total}
                onChange={(e) => setTotal(e.target.value)}
              />
              {nuevo > 0 && (
                <p className="text-xs text-muted-foreground">
                  {formatCOP(nuevo)} · diferencia {formatCOP(nuevo - totalActual)}
                </p>
              )}
            </div>
            <div className="space-y-2">
              <Label htmlFor={`pe-motivo-${versionId}`}>Motivo *</Label>
              <Textarea
                id={`pe-motivo-${versionId}`}
                rows={3}
                placeholder="Ej: cliente frecuente, cierra hoy si llegamos a este valor"
                value={motivo}
                onChange={(e) => setMotivo(e.target.value)}
              />
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setAbierto(false)}>
              Cancelar
            </Button>
            <Button onClick={() => pedir.mutate()} disabled={!valido || pedir.isPending}>
              Enviar solicitud
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}

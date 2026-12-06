import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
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
import { aprobacionesDe, solicitarAprobacion, TIPO_APROBACION_LABEL } from "@/integrations/supabase/apiAprobaciones";
import type { PedidoAprobacion } from "@/lib/bloqueosAprobacion";
import { mensajeError } from "@/lib/errores";

/**
 * Pedir una aprobación (A5). Si ya hay una pendiente, lo dice en vez de pedir otra; si ya está
 * aprobada, invita a reintentar la acción.
 */
export function PedirAprobacionDialog({
  pedido,
  onClose,
}: {
  pedido: PedidoAprobacion | null;
  onClose: () => void;
}) {
  const qc = useQueryClient();
  const [motivo, setMotivo] = useState("");
  const clave = ["aprobaciones-de", pedido?.entidad, pedido?.entidadId];
  const { data: previas = [] } = useQuery({
    queryKey: clave,
    queryFn: () => aprobacionesDe(pedido!.entidad, pedido!.entidadId),
    enabled: !!pedido,
  });
  const ultima = previas.find((a) => a.tipo === pedido?.tipo);

  const cerrar = () => {
    setMotivo("");
    onClose();
  };

  const pedir = useMutation({
    mutationFn: () =>
      solicitarAprobacion({
        tipo: pedido!.tipo,
        entidad: pedido!.entidad,
        entidadId: pedido!.entidadId,
        motivo: motivo.trim(),
      }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: clave });
      qc.invalidateQueries({ queryKey: ["aprobaciones"] });
      qc.invalidateQueries({ queryKey: ["aprobaciones-pendientes"] });
      toast.success("Solicitud enviada a Catalina y Sandra", {
        description: "Te llega un aviso cuando la resuelvan; ahí vuelves a intentarlo.",
      });
      cerrar();
    },
    onError: (e) => toast.error("No se pudo enviar", { description: mensajeError(e) }),
  });

  return (
    <Dialog open={!!pedido} onOpenChange={(o) => !o && cerrar()}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Pedir aprobación: {pedido ? TIPO_APROBACION_LABEL[pedido.tipo].toLowerCase() : ""}</DialogTitle>
          <DialogDescription>{pedido?.bloqueo}</DialogDescription>
        </DialogHeader>
        {ultima?.estado === "pendiente" ? (
          <p className="text-sm text-muted-foreground">
            Ya hay una solicitud pendiente. Cuando Catalina o Sandra la resuelvan, te llega el aviso.
          </p>
        ) : (
          <div className="space-y-2">
            {ultima?.estado === "aprobada" && (
              <p className="text-sm text-muted-foreground">
                Hubo una aprobación antes, pero ya no está vigente. Puedes pedir otra.
              </p>
            )}
            {ultima?.estado === "rechazada" && (
              <p className="text-sm text-muted-foreground">
                La última solicitud fue rechazada{ultima.comentario ? `: "${ultima.comentario}"` : "."}
              </p>
            )}
            <Label htmlFor="pedir-aprobacion-motivo">Motivo *</Label>
            <Textarea
              id="pedir-aprobacion-motivo"
              rows={3}
              placeholder="Ej: el cliente paga el anticipo el lunes; ya firmó el contrato"
              value={motivo}
              onChange={(e) => setMotivo(e.target.value)}
            />
          </div>
        )}
        <DialogFooter>
          <Button variant="ghost" onClick={cerrar}>
            Cerrar
          </Button>
          {ultima?.estado !== "pendiente" && (
            <Button onClick={() => pedir.mutate()} disabled={!motivo.trim() || pedir.isPending}>
              Pedir aprobación
            </Button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

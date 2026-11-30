import { useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Camera } from "lucide-react";
import { Button } from "@/components/ui/button";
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
import { solicitarNoCobrar, type MenajeFacturacion } from "@/integrations/supabase/apiFacturacionEvento";
import { urlFotoRemision } from "@/integrations/supabase/apiBodega";
import { mensajeError } from "@/lib/errores";
import { formatCOP } from "@/lib/formato";

/**
 * Evidencia de una pérdida de menaje y "No cobrar" con aprobación (F1.3.10).
 * Va debajo de la fila del artículo en el cierre del evento.
 */
export function FaltanteEvidencia({
  eventoId,
  m,
  puedePedir,
}: {
  eventoId: string;
  m: MenajeFacturacion;
  puedePedir: boolean;
}) {
  const qc = useQueryClient();
  const perdido = m.merma + m.faltante;
  const [abierto, setAbierto] = useState(false);
  const [cantidad, setCantidad] = useState(String(perdido));
  const [motivo, setMotivo] = useState("");

  const pedir = useMutation({
    mutationFn: () => solicitarNoCobrar(eventoId, m.menaje_id, Number(cantidad), motivo),
    onSuccess: () => {
      toast.success("Solicitud enviada a aprobación: mientras tanto se sigue cobrando");
      setAbierto(false);
      qc.invalidateQueries({ queryKey: ["reporte-facturacion", eventoId] });
    },
    onError: (e) => toast.error("No se pudo pedir", { description: mensajeError(e) }),
  });

  const verFoto = async (ruta: string) => {
    const url = await urlFotoRemision(ruta);
    if (url) window.open(url, "_blank", "noopener");
    else toast.error("No se pudo abrir la foto");
  };

  const n = Number(cantidad);
  const cantidadOk = Number.isInteger(n) && n >= 1 && n <= perdido;
  const valida = cantidadOk && motivo.trim().length > 0;
  const sinSolicitud = m.exonerado === 0 && m.exoneracion_pendiente === 0;

  return (
    <div className="space-y-1.5 text-xs">
      {m.evidencia.map((e, i) => (
        <p key={i} className="flex flex-wrap items-center gap-x-2 text-muted-foreground">
          <span className="font-medium text-foreground/80">{e.tipo === "sitio" ? "En el sitio" : "En bodega"}:</span>
          <span className="tabular-nums">
            {e.buenos} buenos · {e.rotos} rotos · {e.perdidos} perdidos
          </span>
          <span>· contó {e.contado_nombre}</span>
          {e.nota && <span>· “{e.nota}”</span>}
          {e.foto_path && (
            <Button variant="link" size="sm" className="h-auto p-0 text-xs" onClick={() => verFoto(e.foto_path!)}>
              <Camera className="mr-1 h-3 w-3" />
              Ver foto
            </Button>
          )}
        </p>
      ))}
      {m.exonerado > 0 && (
        <p className="text-primary">
          No se cobran {m.exonerado} ({formatCOP(m.valor_exonerado)}): aprobado · {m.motivo_exoneracion}
        </p>
      )}
      {m.exoneracion_pendiente > 0 && (
        <p className="text-warning">
          Pedido no cobrar {m.exoneracion_pendiente}: esperando aprobación (mientras tanto se cobra) · {m.motivo_exoneracion}
        </p>
      )}
      {puedePedir && sinSolicitud && (
        <Button variant="outline" size="sm" className="h-7 text-xs" onClick={() => setAbierto(true)}>
          No cobrar…
        </Button>
      )}

      <Dialog open={abierto} onOpenChange={setAbierto}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>No cobrar · {m.nombre}</DialogTitle>
            <DialogDescription>
              Va a aprobación de Catalina o Sandra. Mientras no se apruebe, se sigue cobrando al costo de reposición (
              {formatCOP(m.costo_reposicion)} c/u).
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-3">
            <div className="space-y-1.5">
              <Label htmlFor="nc-cantidad">Unidades que no se cobran (de {perdido})</Label>
              <Input id="nc-cantidad" inputMode="numeric" value={cantidad} onChange={(e) => setCantidad(e.target.value.replace(/\D/g, ""))} />
              {cantidadOk && <p className="text-xs text-muted-foreground">Se dejarían de cobrar {formatCOP(n * m.costo_reposicion)}.</p>}
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="nc-motivo">Motivo *</Label>
              <Textarea id="nc-motivo" rows={3} value={motivo} onChange={(e) => setMotivo(e.target.value)} placeholder="Ej: se rompieron en el montaje de Selecta" />
            </div>
          </div>
          <DialogFooter>
            <Button variant="ghost" onClick={() => setAbierto(false)}>Cancelar</Button>
            <Button disabled={!valida || pedir.isPending} onClick={() => pedir.mutate()}>Pedir aprobación</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

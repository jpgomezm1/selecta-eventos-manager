import { useEffect, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { BadgePercent } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { DropdownMenuItem } from "@/components/ui/dropdown-menu";
import { EstadoPunto } from "@/components/Layout/EstadoPunto";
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

const EVENTO_ABRIR = "selecta:pedir-precio-especial";

function useSolicitudes(versionId: string) {
  const clave = ["aprobaciones-de", "cotizacion_version", versionId];
  const { data: solicitudes = [] } = useQuery({
    queryKey: clave,
    queryFn: () => aprobacionesDe("cotizacion_version", versionId),
  });
  const ultima = solicitudes.find((s) => s.tipo === "override_total");
  return { clave, ultima, pendiente: ultima?.estado === "pendiente" };
}

/**
 * Ítem «Pedir precio especial» para el menú «⋯» de una opción. Solo abre el
 * diálogo: el diálogo y el estado los pinta `SolicitarPrecioEspecial` con
 * `variante="estado"`, que vive fuera del menú (el menú se desmonta al cerrarse).
 */
export function SolicitarPrecioEspecialItem({ versionId }: { versionId: string }) {
  const { pendiente } = useSolicitudes(versionId);
  return (
    <DropdownMenuItem
      disabled={pendiente}
      onSelect={() => window.dispatchEvent(new CustomEvent(EVENTO_ABRIR, { detail: versionId }))}
    >
      <BadgePercent className="mr-2 h-4 w-4" strokeWidth={1.75} />
      {pendiente ? "Precio especial pendiente" : "Pedir precio especial"}
    </DropdownMenuItem>
  );
}

/**
 * Precio especial con aprobación (F0.4.7). Quien no es administración no fija
 * el total a mano: lo pide, y al aprobarse se aplica solo. Mientras esté
 * pendiente se ve el estado y no se puede pedir otra vez.
 *
 * `variante="boton"` (por defecto) pinta estado + botón; `variante="estado"`
 * pinta solo el estado y el diálogo, que se abre desde `SolicitarPrecioEspecialItem`.
 */
export function SolicitarPrecioEspecial({
  versionId,
  nombreOpcion,
  totalActual,
  variante = "boton",
}: {
  versionId: string;
  nombreOpcion: string;
  totalActual: number;
  variante?: "boton" | "estado";
}) {
  const qc = useQueryClient();
  const [abierto, setAbierto] = useState(false);
  const [total, setTotal] = useState("");
  const [motivo, setMotivo] = useState("");
  const { clave, ultima, pendiente } = useSolicitudes(versionId);

  useEffect(() => {
    const abrir = (e: Event) => {
      if ((e as CustomEvent<string>).detail === versionId) setAbierto(true);
    };
    window.addEventListener(EVENTO_ABRIR, abrir);
    return () => window.removeEventListener(EVENTO_ABRIR, abrir);
  }, [versionId]);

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
        <span title={ultima.comentario ?? undefined}>
          <EstadoPunto
            tono={ultima.estado === "pendiente" ? "warning" : ultima.estado === "aprobada" ? "primary" : "destructive"}
          >
            Precio especial {ultima.estado}
          </EstadoPunto>
        </span>
      )}
      {variante === "boton" && !pendiente && (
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
            <Button variant="ghost" onClick={() => setAbierto(false)}>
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

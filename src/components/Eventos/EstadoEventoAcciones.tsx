import { Input } from "@/components/ui/input";
import { CampoFecha } from "@/components/Forms/CampoFecha";
import { useEffect, useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { ReactNode } from "react";
import { Check, ChevronRight, MoreHorizontal } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Textarea } from "@/components/ui/textarea";
import { Label } from "@/components/ui/label";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { supabase } from "@/integrations/supabase/client";
import { rpc } from "@/integrations/supabase/rpc";
import { faltantesReservaEvento } from "@/integrations/supabase/apiMenaje";
import { useCan } from "@/hooks/useCan";
import { confirmar } from "@/lib/confirmar";
import { fetchChecklistData } from "@/integrations/supabase/apiEventoChecklist";
import { avisoCambioEtapa, computeChecklist } from "@/lib/eventoChecklist";
import { formatCOP, hoyISO } from "@/lib/formato";
import { PedirAprobacionDialog } from "@/components/Aprobaciones/PedirAprobacionDialog";
import { bloqueoQueSePide, type PedidoAprobacion } from "@/lib/bloqueosAprobacion";
import { mensajeError } from "@/lib/errores";
import { cn } from "@/lib/utils";
import {
  accionHacia,
  ESTADO_EVENTO_LABEL,
  rolesParaPaso,
  TRANSICIONES,
  type EstadoEvento,
} from "@/lib/estadosEvento";

async function cambiarEstado(eventoId: string, nuevo: EstadoEvento, motivo?: string) {
  const { error } = await supabase.rpc("fn_cambiar_estado_evento", {
    p_evento_id: eventoId,
    p_nuevo: nuevo,
    p_motivo: motivo,
  });
  if (error) throw error;
}

/** Etapas en orden, para la línea de estados del encabezado. */
const ETAPAS: EstadoEvento[] = ["tentativo", "confirmado", "congelado", "en_ejecucion", "cerrado_operativo", "facturado", "pagado"];

/** Línea de estados: dónde va el evento y qué etapas ya pasó. */
export function LineaEstados({ estado }: { estado: EstadoEvento }) {
  // En celular la línea no cabe: se desplaza sola hasta la etapa actual.
  const lista = useRef<HTMLOListElement>(null);
  useEffect(() => {
    const el = lista.current?.querySelector<HTMLElement>('[aria-current="step"]');
    if (el && lista.current) lista.current.scrollLeft = el.offsetLeft - lista.current.clientWidth / 2 + el.clientWidth / 2;
  }, [estado]);
  if (estado === "cancelado") {
    return (
      <p className="rounded-md border border-destructive/30 bg-destructive/5 px-3 py-2 text-sm text-destructive">
        Evento cancelado
      </p>
    );
  }
  const actual = ETAPAS.indexOf(estado);
  return (
    <ol
      ref={lista}
      className="flex items-center gap-1 overflow-x-auto text-[12.5px] [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
      aria-label="Etapas del evento"
    >
      {ETAPAS.map((e, i) => {
        const hecho = i < actual;
        const aqui = i === actual;
        return (
          <li key={e} className="flex shrink-0 items-center gap-1" aria-current={aqui ? "step" : undefined}>
            {i > 0 && <span className={cn("h-px w-4 sm:w-6", i <= actual ? "bg-primary/50" : "bg-border")} aria-hidden />}
            <span
              className={cn(
                "inline-flex items-center gap-1 rounded-full px-2.5 py-1",
                aqui && "bg-primary font-medium text-primary-foreground",
                hecho && "text-primary",
                !aqui && !hecho && "text-muted-foreground"
              )}
            >
              {hecho && <Check className="h-3 w-3" strokeWidth={2.5} aria-hidden />}
              {ESTADO_EVENTO_LABEL[e]}
            </span>
          </li>
        );
      })}
    </ol>
  );
}

/**
 * Acciones del evento (F0.5.1, F0.5.2): una sola acción principal (el siguiente paso) y lo demás
 * (volver atrás, reprogramar, cancelar) en el menú "⋯". `children` va entre las dos (p. ej. "Cambiar el evento").
 */
export function EstadoEventoAcciones({
  eventoId,
  estado,
  fechaEvento,
  children,
}: {
  eventoId: string;
  estado: EstadoEvento;
  fechaEvento?: string;
  children?: ReactNode;
}) {
  const qc = useQueryClient();
  // QA2 #19 · la advertencia de cancelar dice cuánto se retiene (lo trae la cabecera del evento).
  const pagadoCliente = qc.getQueryData<{ pagado?: number }>(["evento-valor", eventoId])?.pagado ?? 0;
  const can = useCan();
  const [cancelando, setCancelando] = useState(false);
  // A5 · si la base bloquea por falta de una aprobación, se ofrece pedirla.
  const [pedido, setPedido] = useState<PedidoAprobacion | null>(null);
  const [motivo, setMotivo] = useState("");
  // F0.5.7 · reprogramar
  const [reprogramando, setReprogramando] = useState(false);
  const [nuevaFecha, setNuevaFecha] = useState("");
  const [motivoRepro, setMotivoRepro] = useState("");
  const reprogramar = useMutation({
    mutationFn: async () => {
      return rpc<"aplicado" | "pendiente" | "sin_cambio">("fn_reprogramar_evento", {
        p_evento_id: eventoId,
        p_nueva_fecha: nuevaFecha,
        p_motivo: motivoRepro,
      });
    },
    onSuccess: (resultado) => {
      qc.invalidateQueries();
      if (resultado === "pendiente") {
        toast.success("Cambio de fecha enviado a aprobación", {
          description: "El evento está congelado: se mueve cuando una aprobadora lo acepte.",
        });
      } else {
        toast.success("Evento reprogramado", {
          description: "Se movieron menaje, pagos, compras y logística, y se avisó a cada área.",
        });
      }
      setReprogramando(false);
      setMotivoRepro("");
    },
    onError: (e) => toast.error("No se pudo reprogramar", { description: mensajeError(e) }),
  });
  // QA2 #4 · antes de reprogramar se ve cuánto cambia el recargo de ley y si alcanza el menaje
  const fechaValida = /^\d{4}-\d{2}-\d{2}$/.test(nuevaFecha) && nuevaFecha !== fechaEvento;
  const { data: impactoRepro } = useQuery({
    queryKey: ["impacto-reprogramar", eventoId, nuevaFecha],
    enabled: reprogramando && fechaValida,
    queryFn: () => rpc<{ menaje: string; recargo_de_ley?: string }>("fn_impacto_reprogramar", { p_evento_id: eventoId, p_nueva_fecha: nuevaFecha }),
  });
  const puedeReprogramar = ["tentativo", "confirmado", "congelado"].includes(estado) && can(["admin", "comercial"]);

  const mut = useMutation({
    mutationFn: ({ nuevo, motivo }: { nuevo: EstadoEvento; motivo?: string }) => cambiarEstado(eventoId, nuevo, motivo),
    onSuccess: (_, { nuevo }) => {
      qc.invalidateQueries();
      toast.success(`Evento ${ESTADO_EVENTO_LABEL[nuevo].toLowerCase()}`);
      // Recorrido #23 · al confirmar se reserva el menaje: si no alcanzó, se dice de una vez.
      if (nuevo === "confirmado") {
        faltantesReservaEvento(eventoId)
          .then((f) => {
            if (!f.length) return;
            const piezas = f.reduce((s, x) => s + Math.max(0, Number(x.requerido) - Number(x.reservado)), 0);
            toast.warning(`La reserva de menaje quedó incompleta: faltan ${piezas} piezas de ${f.length} ${f.length === 1 ? "artículo" : "artículos"}`, {
              description: f.slice(0, 3).map((x) => `${x.nombre}: ${x.reservado} de ${x.requerido}`).join(" · ") + ". Bodega y el comercial ya tienen el aviso; revisa la pestaña Menaje.",
              duration: 12000,
            });
          })
          .catch(() => undefined);
      }
      setCancelando(false);
      setMotivo("");
    },
    onError: (e) => {
      const msg = mensajeError(e);
      const b = bloqueoQueSePide(msg, eventoId);
      if (b) return setPedido({ ...b, bloqueo: msg });
      toast.error("No se pudo cambiar el estado", { description: msg });
    },
  });

  const pasos = (TRANSICIONES[estado] ?? []).filter((p) => can(rolesParaPaso(estado, p)));
  const adelante = pasos.find((p) => p !== "cancelado" && ETAPAS.indexOf(p) > ETAPAS.indexOf(estado));
  const atras = pasos.filter((p) => p !== "cancelado" && p !== adelante);
  const puedeCancelar = pasos.includes("cancelado");
  const hayMenu = atras.length > 0 || puedeReprogramar || puedeCancelar;

  const ir = async (nuevo: EstadoEvento) => {
    if (nuevo === "cancelado") return setCancelando(true);
    if (nuevo === "congelado") {
      const ok = await confirmar({
        title: "¿Congelar el evento?",
        description: "Desde aquí, los cambios de invitados o menú se piden como cambio tardío y necesitan aprobación.",
        confirmText: "Congelar",
      });
      if (!ok) return;
    }
    if (nuevo === "en_ejecucion" || nuevo === "cerrado_operativo") {
      // QA2 #15 · antes pasaba con un clic, sin decir qué faltaba.
      const items = await fetchChecklistData(eventoId).then((d) => computeChecklist(d).items).catch(() => null);
      const ok = await confirmar(avisoCambioEtapa(nuevo, items, fechaEvento, hoyISO()));
      if (!ok) return;
    }
    mut.mutate({ nuevo });
  };

  return (
    <div className="flex flex-wrap items-center gap-2">
      {adelante && (
        <Button size="sm" className="gap-1" disabled={mut.isPending} onClick={() => ir(adelante)}>
          {accionHacia(estado, adelante)}
          <ChevronRight className="h-4 w-4" aria-hidden />
        </Button>
      )}
      {children}
      {hayMenu && (
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button size="sm" variant="ghost" className="h-9 w-9 p-0" aria-label="Más acciones del evento">
              <MoreHorizontal className="h-4 w-4" />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="start" className="w-52">
            {atras.map((p) => (
              <DropdownMenuItem key={p} disabled={mut.isPending} onSelect={() => ir(p)}>
                {accionHacia(estado, p)}
              </DropdownMenuItem>
            ))}
            {puedeReprogramar && (
              <DropdownMenuItem
                onSelect={() => {
                  setNuevaFecha(fechaEvento ?? "");
                  setReprogramando(true);
                }}
              >
                Reprogramar
              </DropdownMenuItem>
            )}
            {puedeCancelar && (
              <>
                {(atras.length > 0 || puedeReprogramar) && <DropdownMenuSeparator />}
                <DropdownMenuItem className="text-destructive focus:text-destructive" onSelect={() => ir("cancelado")}>
                  Cancelar evento
                </DropdownMenuItem>
              </>
            )}
          </DropdownMenuContent>
        </DropdownMenu>
      )}

      <Dialog open={reprogramando} onOpenChange={setReprogramando}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Reprogramar el evento</DialogTitle>
            <DialogDescription>
              Se mueven el menaje, las fechas de pago, las compras pendientes y los tramos de transporte, y se
              avisa a logística, bodega, compras, cocina y personal. Si en la nueva fecha no alcanza el menaje, te
              decimos qué falta.{estado === "congelado" ? " Como el evento está congelado, el cambio pasa por aprobación." : ""}
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-4">
            <div className="space-y-2">
              <Label htmlFor="nueva-fecha">Nueva fecha *</Label>
              <CampoFecha id="nueva-fecha" value={nuevaFecha} onChange={(v) => setNuevaFecha(v)} />
            </div>
            <div className="space-y-2">
              <Label htmlFor="motivo-repro">Motivo *</Label>
              <Textarea id="motivo-repro" rows={2} value={motivoRepro} onChange={(e) => setMotivoRepro(e.target.value)} />
            </div>
            {fechaValida && impactoRepro && (
              <ul className="space-y-1 rounded-md border border-border bg-muted/30 p-3 text-[13px]">
                <li>Menaje: {impactoRepro.menaje}</li>
                {impactoRepro.recargo_de_ley && <li>Recargo de ley del personal: {impactoRepro.recargo_de_ley}</li>}
              </ul>
            )}
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setReprogramando(false)}>
              Volver
            </Button>
            <Button
              disabled={!nuevaFecha || nuevaFecha === fechaEvento || !motivoRepro.trim() || reprogramar.isPending}
              onClick={() => reprogramar.mutate()}
            >
              Reprogramar
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={cancelando} onOpenChange={setCancelando}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>¿Cancelar el evento?</DialogTitle>
            <DialogDescription>
              Se libera el menaje, se cancelan las compras pendientes y los tramos de transporte, sale de las rutas
              y se avisa a cada área. Lo que el cliente ya pagó no se devuelve: queda como ingreso por cancelación
              {pagadoCliente > 0.5 ? ` (${formatCOP(pagadoCliente)})` : ""}. El motivo queda en el historial.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-2">
            <Label htmlFor="motivo-cancelacion">Motivo *</Label>
            <Textarea
              id="motivo-cancelacion"
              rows={3}
              value={motivo}
              onChange={(e) => setMotivo(e.target.value)}
              placeholder="Ej: el cliente aplazó el evento sin fecha"
            />
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setCancelando(false)}>
              Volver
            </Button>
            <Button
              variant="destructive"
              disabled={!motivo.trim() || mut.isPending}
              onClick={() => mut.mutate({ nuevo: "cancelado", motivo })}
            >
              Cancelar evento
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
      <PedirAprobacionDialog pedido={pedido} onClose={() => setPedido(null)} />
    </div>
  );
}

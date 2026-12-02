import { mensajeError } from "@/lib/errores";
import { confirmar } from "@/lib/confirmar";
import { useEffect, useState } from "react";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { useToast } from "@/hooks/use-toast";
import { Clock, FileText, Save, CheckCircle, AlertTriangle, MoreHorizontal } from "lucide-react";
import { getOrCreateTransporteOrden, saveTransporteOrden, setTransporteOrdenEstado } from "@/integrations/supabase/apiTransporte";
import type { TransporteOrden } from "@/types/transporte";
import { VolumenEventoCard } from "@/components/Transporte/VolumenEventoCard";
import { TramosEventoCard } from "@/components/Transporte/TramosEventoCard";

type Props = {
  eventoId: string;
  onChanged?: () => void;
};

export default function TransportePanel({ eventoId, onChanged }: Props) {
  const { toast } = useToast();
  const [orden, setOrden] = useState<TransporteOrden | null>(null);
  const [saving, setSaving] = useState(false);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    const load = async () => {
      try {
        const o = await getOrCreateTransporteOrden(eventoId);
        setOrden(o);
      } catch (err) {
        toast({ title: "Error", description: mensajeError(err), variant: "destructive" });
      } finally {
        setLoading(false);
      }
    };
    load();
  }, [eventoId, toast]);

  const onChange = (patch: Partial<TransporteOrden>) => {
    if (!orden) return;
    setOrden({ ...orden, ...patch });
  };

  const validarRangos = (o: TransporteOrden): string | null => {
    if (o.hora_recepcion_inicio && o.hora_recepcion_fin && o.hora_recepcion_inicio > o.hora_recepcion_fin) {
      return "La ventana de recepción tiene hora de fin anterior al inicio.";
    }
    if (o.hora_recogida_inicio && o.hora_recogida_fin && o.hora_recogida_inicio > o.hora_recogida_fin) {
      return "La ventana de recogida tiene hora de fin anterior al inicio.";
    }
    return null;
  };

  const validarCompletos = (o: TransporteOrden): string | null => {
    if (!o.pickup_nombre || !o.destino_direccion || !o.contacto_nombre) {
      return "Complete nombre de recogida, dirección del evento y contacto antes de programar o finalizar.";
    }
    return null;
  };

  const onSave = async (): Promise<TransporteOrden | null> => {
    if (!orden) return null;
    const errorRango = validarRangos(orden);
    if (errorRango) {
      toast({ title: "Horario inválido", description: errorRango, variant: "destructive" });
      return null;
    }
    setSaving(true);
    try {
      const saved = await saveTransporteOrden(orden);
      setOrden(saved);
      toast({ title: "Orden de transporte guardada" });
      onChanged?.();
      return saved;
    } catch (err) {
      toast({ title: "Error", description: mensajeError(err), variant: "destructive" });
      return null;
    } finally {
      setSaving(false);
    }
  };

  const onEstado = async (estado: TransporteOrden["estado"]) => {
    if (!orden?.id) return;
    if (estado === "cancelado") {
      try {
        const updated = await setTransporteOrdenEstado(orden.id, estado);
        setOrden(updated);
        onChanged?.();
        toast({ title: "Orden cancelada" });
      } catch (err) {
        toast({ title: "Error", description: mensajeError(err), variant: "destructive" });
      }
      return;
    }
    if (estado === "programado" || estado === "finalizado") {
      const errorCompletos = validarCompletos(orden);
      if (errorCompletos) {
        toast({ title: "Información incompleta", description: errorCompletos, variant: "destructive" });
        return;
      }
      const errorRango = validarRangos(orden);
      if (errorRango) {
        toast({ title: "Horario inválido", description: errorRango, variant: "destructive" });
        return;
      }
    }
    try {
      const saved = await saveTransporteOrden(orden);
      const updated = await setTransporteOrdenEstado(saved.id!, estado);
      setOrden(updated);
      onChanged?.();
      toast({ title: "Estado actualizado", description: `Orden ${estado}` });
    } catch (err) {
      toast({ title: "Error", description: mensajeError(err), variant: "destructive" });
    }
  };

  const handleCancelarClick = async () => {
    if (!orden) return;
    if (
      await confirmar({
        title: "¿Cancelar esta orden de transporte?",
        description: "Se puede revertir cambiando el estado a borrador.",
        confirmText: "Cancelar la orden",
        cancelText: "Volver",
        destructive: true,
      })
    ) {
      onEstado("cancelado");
    }
  };

  const estadoBadge = (estado: string) => {
    const tono: Record<string, string> = {
      borrador: "bg-muted-foreground/50",
      programado: "bg-primary",
      finalizado: "bg-primary",
      cancelado: "bg-destructive",
    };
    return (
      <span className="inline-flex items-center gap-1.5 text-[13px] text-muted-foreground">
        <span className={`h-1.5 w-1.5 rounded-full ${tono[estado] ?? tono.borrador}`} aria-hidden />
        {estado.charAt(0).toUpperCase() + estado.slice(1)}
      </span>
    );
  };

  if (loading) {
    return <p className="py-10 text-center text-[13px] text-muted-foreground">Cargando transporte…</p>;
  }

  if (!orden) return null;

  const labelCls = "mb-1 block text-[13px] text-muted-foreground";
  const incompleta = !orden.pickup_nombre || !orden.destino_direccion || !orden.contacto_nombre;

  return (
    <div className="space-y-12">
      {/* F2.4.2 · volumen del evento */}
      <VolumenEventoCard eventoId={eventoId} />
      {/* F2.4.3 · tramos automáticos */}
      <TramosEventoCard eventoId={eventoId} />

      <section className="space-y-8">
        <div className="flex flex-col gap-3 border-b border-border pb-4 sm:flex-row sm:items-end sm:justify-between">
          <div>
            <div className="flex items-center gap-3">
              <h2 className="text-[15px] font-semibold text-foreground">Logística y transporte</h2>
              {estadoBadge(orden.estado)}
            </div>
            <p className="text-[13px] text-muted-foreground">Recepción, recogida, destino y datos del vehículo.</p>
          </div>

          <div className="flex items-center gap-2">
            {orden.estado === "borrador" && (
              <Button variant="outline" size="sm" onClick={() => onEstado("programado")}>
                <Clock className="mr-1.5 h-3.5 w-3.5" /> Programar
              </Button>
            )}
            {orden.estado === "programado" && (
              <Button variant="outline" size="sm" onClick={() => onEstado("finalizado")}>
                <CheckCircle className="mr-1.5 h-3.5 w-3.5" /> Finalizar
              </Button>
            )}
            <Button onClick={onSave} disabled={saving} size="sm">
              {saving ? "Guardando..." : (
                <>
                  <Save className="mr-1.5 h-3.5 w-3.5" /> Guardar Orden
                </>
              )}
            </Button>
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button variant="ghost" size="sm" className="h-9 w-9 p-0" aria-label="Más acciones">
                  <MoreHorizontal className="h-4 w-4" />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end">
                <DropdownMenuItem onClick={() => onEstado("borrador")} disabled={orden.estado === "borrador"}>
                  <FileText className="mr-2 h-3.5 w-3.5" /> Borrador
                </DropdownMenuItem>
                <DropdownMenuItem onClick={() => onEstado("programado")} disabled={orden.estado === "programado"}>
                  <Clock className="mr-2 h-3.5 w-3.5" /> Programar
                </DropdownMenuItem>
                <DropdownMenuItem onClick={() => onEstado("finalizado")} disabled={orden.estado === "finalizado"}>
                  <CheckCircle className="mr-2 h-3.5 w-3.5" /> Finalizar
                </DropdownMenuItem>
                {(orden.estado === "borrador" || orden.estado === "programado") && (
                  <>
                    <DropdownMenuSeparator />
                    <DropdownMenuItem onClick={handleCancelarClick} className="text-destructive focus:text-destructive">
                      Cancelar
                    </DropdownMenuItem>
                  </>
                )}
              </DropdownMenuContent>
            </DropdownMenu>
          </div>
        </div>

        {incompleta && (
          <p className="flex items-start gap-2 text-[13px] text-muted-foreground">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-warning" strokeWidth={1.75} />
            <span>
              <span className="font-medium text-foreground">Información incompleta.</span> Complete los campos para una mejor coordinación.
            </span>
          </p>
        )}

        {/* Pickup */}
        <div className="space-y-3">
          <h3 className="text-[14px] font-semibold text-foreground">Punto de recogida</h3>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className={labelCls}>Nombre del lugar</label>
              <Input
                placeholder="Ej: Bodega principal"
                value={orden.pickup_nombre ?? ""}
                onChange={(e) => onChange({ pickup_nombre: e.target.value })}
              />
            </div>
            <div>
              <label className={labelCls}>Dirección</label>
              <Input
                placeholder="Dirección completa"
                value={orden.pickup_direccion ?? ""}
                onChange={(e) => onChange({ pickup_direccion: e.target.value })}
              />
            </div>
            <div className="sm:col-span-2">
              <label className={labelCls}>Descripción de la carga</label>
              <Textarea
                placeholder="Ej: menaje, decoración, equipos"
                value={orden.descripcion_carga ?? ""}
                onChange={(e) => onChange({ descripcion_carga: e.target.value })}
                rows={2}
              />
            </div>
          </div>
        </div>

        {/* Destination + Time ranges */}
        <div className="space-y-3">
          <h3 className="text-[14px] font-semibold text-foreground">Destino y horarios</h3>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div className="sm:col-span-2">
              <label className={labelCls}>Dirección del evento</label>
              <Input
                placeholder="Dirección completa del evento"
                value={orden.destino_direccion ?? ""}
                onChange={(e) => onChange({ destino_direccion: e.target.value })}
              />
            </div>

            {/* Ventana de recepción */}
            <div>
              <label className={labelCls}>Ventana de recepción</label>
              <div className="flex items-center gap-2">
                <Input
                  type="time"
                  aria-label="Recepción desde"
                  value={orden.hora_recepcion_inicio ?? ""}
                  onChange={(e) => onChange({ hora_recepcion_inicio: e.target.value })}
                />
                <span className="text-muted-foreground">—</span>
                <Input
                  type="time"
                  aria-label="Recepción hasta"
                  value={orden.hora_recepcion_fin ?? ""}
                  onChange={(e) => onChange({ hora_recepcion_fin: e.target.value })}
                />
              </div>
            </div>

            {/* Ventana de recogida */}
            <div>
              <label className={labelCls}>Ventana de recogida</label>
              <div className="flex items-center gap-2">
                <Input
                  type="time"
                  aria-label="Recogida desde"
                  value={orden.hora_recogida_inicio ?? ""}
                  onChange={(e) => onChange({ hora_recogida_inicio: e.target.value })}
                />
                <span className="text-muted-foreground">—</span>
                <Input
                  type="time"
                  aria-label="Recogida hasta"
                  value={orden.hora_recogida_fin ?? ""}
                  onChange={(e) => onChange({ hora_recogida_fin: e.target.value })}
                />
              </div>
            </div>
          </div>
        </div>

        {/* Contact */}
        <div className="space-y-3">
          <h3 className="text-[14px] font-semibold text-foreground">Contacto y vehículo</h3>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className={labelCls}>Nombre contacto</label>
              <Input
                placeholder="Responsable del transporte"
                value={orden.contacto_nombre ?? ""}
                onChange={(e) => onChange({ contacto_nombre: e.target.value })}
              />
            </div>
            <div>
              <label className={labelCls}>Teléfono</label>
              <Input
                placeholder="Número de contacto"
                value={orden.contacto_telefono ?? ""}
                onChange={(e) => onChange({ contacto_telefono: e.target.value })}
              />
            </div>
            <div className="sm:col-span-2">
              <label className={labelCls}>Vehículo</label>
              <Input
                placeholder="Tipo, placa, características"
                value={orden.vehiculo ?? ""}
                onChange={(e) => onChange({ vehiculo: e.target.value })}
              />
            </div>
            <div className="sm:col-span-2">
              <label className={labelCls}>Notas</label>
              <Textarea
                placeholder="Instrucciones especiales"
                value={orden.notas ?? ""}
                onChange={(e) => onChange({ notas: e.target.value })}
                rows={2}
              />
            </div>
          </div>
        </div>
      </section>
    </div>
  );
}

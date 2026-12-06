import { solicitudDeEvento } from "@/integrations/supabase/apiBodega";
import { Link } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { validarDespacho } from "@/integrations/supabase/apiMenaje";
import { confirmar } from "@/lib/confirmar";
import { mensajeError } from "@/lib/errores";
import { useCallback, useEffect, useState } from "react";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { EstadoPunto, type TonoEstado } from "@/components/Layout/EstadoPunto";
import { Input } from "@/components/ui/input";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { useToast } from "@/hooks/use-toast";
import { Package, Truck, RotateCcw, Calendar, AlertTriangle } from "lucide-react";
import {
  readReserva,
  despacharMenajeDesdeReserva,
  registrarDevolucionMenaje,
  getSalidaItemsForReserva,
  reservaTieneSalida,
} from "@/integrations/supabase/apiMenaje";
import type { MenajeReservaCal, MenajeReservaFull } from "@/types/menaje";
import { PedirAprobacionDialog } from "@/components/Aprobaciones/PedirAprobacionDialog";
import { bloqueoQueSePide, type PedidoAprobacion } from "@/lib/bloqueosAprobacion";

type Props = {
  open: boolean;
  onOpenChange: (v: boolean) => void;
  reservaCal: MenajeReservaCal;
  onUpdated: () => void;
};

type DespachoItem = {
  menaje_id: string;
  nombre: string;
  unidad: string;
  cantidad_reservada: number;
  cantidad_despachada: number;
  nota: string;
};

type DevolucionItem = {
  menaje_id: string;
  nombre: string;
  unidad: string;
  cantidad_despachada: number;
  cantidad_devuelta: number;
  merma: number;
  /** Por qué se perdieron unidades. Roto y extraviado se cobran distinto. */
  causa: "roto" | "perdido" | "otro" | "";
  nota: string;
};

export default function ReservaDetalleDialog({ open, onOpenChange, reservaCal, onUpdated }: Props) {
  const { toast } = useToast();
  const [reservaFull, setReservaFull] = useState<MenajeReservaFull | null>(null);
  const [loading, setLoading] = useState(true);
  const [despachado, setDespachado] = useState(false);
  const [estado, setEstado] = useState(reservaCal.estado);

  // F1.3.6 · con solicitud a bodega el despacho va por la remisión firmada
  const { data: solicitud } = useQuery({
    queryKey: ["bodega-solicitud-evento", reservaCal.evento_id],
    queryFn: () => solicitudDeEvento(reservaCal.evento_id),
    enabled: !!reservaCal.evento_id,
  });

  // Despacho
  const [showDespacho, setShowDespacho] = useState(false);
  const [despachoItems, setDespachoItems] = useState<DespachoItem[]>([]);
  const [dispatching, setDispatching] = useState(false);
  // A5 · despacho bloqueado por cartera: se ofrece pedir la aprobación.
  const [pedido, setPedido] = useState<PedidoAprobacion | null>(null);

  // Devolucion
  const [showDevolucion, setShowDevolucion] = useState(false);
  const [devolucionItems, setDevolucionItems] = useState<DevolucionItem[]>([]);
  const [returning, setReturning] = useState(false);

  const loadDetalle = useCallback(async () => {
    setLoading(true);
    setEstado(reservaCal.estado);
    try {
      const rf = await readReserva(reservaCal.reserva_id);
      setReservaFull(rf);

      // Check if dispatched
      setDespachado(await reservaTieneSalida(reservaCal.reserva_id));
    } catch (err) {
      toast({ title: "Error", description: (err as Error)?.message, variant: "destructive" });
    } finally {
      setLoading(false);
    }
  }, [reservaCal.reserva_id, reservaCal.estado, toast]);

  useEffect(() => {
    if (open) {
      setShowDespacho(false);
      setShowDevolucion(false);
      loadDetalle();
    }
  }, [open, loadDetalle]);

  // ---- Despacho ----

  const handleStartDespacho = () => {
    if (!reservaFull) return;
    setDespachoItems(
      reservaFull.items.map((i) => ({
        menaje_id: i.menaje_id,
        nombre: i.menaje?.nombre ?? "",
        unidad: i.menaje?.unidad ?? "und",
        cantidad_reservada: Number(i.cantidad) || 0,
        cantidad_despachada: Number(i.cantidad) || 0,
        nota: "",
      }))
    );
    setShowDespacho(true);
  };

  const despachoNotaRequired = (item: DespachoItem) =>
    item.cantidad_despachada < item.cantidad_reservada;

  const despachoValid = () =>
    despachoItems.every(
      (it) => !despachoNotaRequired(it) || it.nota.trim().length > 0
    );

  const handleConfirmDespacho = async () => {
    if (!despachoValid()) {
      toast({
        title: "Notas requeridas",
        description: "Agrega una nota para cada item con despacho menor al reservado.",
        variant: "destructive",
      });
      return;
    }
    setDispatching(true);
    try {
      // F0.5.6 · si el cliente debe y su control es "avisar", se confirma antes
      // (si es "bloquear", la base lo rechaza con el mensaje para pedir aprobación).
      if ((await validarDespacho(reservaCal.evento_id)) === "alerta") {
        const seguir = await confirmar({
          title: "Este cliente tiene pagos pendientes de este evento",
          description: "Puedes despachar, pero avisa a finanzas o al comercial para que gestionen el cobro.",
          confirmText: "Despachar de todos modos",
        });
        if (!seguir) {
          setDispatching(false);
          return;
        }
      }
      await despacharMenajeDesdeReserva(
        reservaCal.reserva_id,
        reservaCal.evento_id,
        despachoItems.map((it) => ({
          menaje_id: it.menaje_id,
          cantidad_reservada: it.cantidad_reservada,
          cantidad_despachada: it.cantidad_despachada,
          nota: it.nota || undefined,
        }))
      );
      setDespachado(true);
      setShowDespacho(false);
      toast({ title: "Menaje despachado", description: "Se registró la salida de menaje." });
      onUpdated();
    } catch (err) {
      const msg = mensajeError(err);
      const b = bloqueoQueSePide(msg, reservaCal.evento_id);
      if (b) setPedido({ ...b, bloqueo: msg });
      else toast({ title: "Error", description: msg, variant: "destructive" });
    } finally {
      setDispatching(false);
    }
  };

  // ---- Devolucion ----

  const handleStartDevolucion = async () => {
    try {
      const salidaItems = await getSalidaItemsForReserva(reservaCal.reserva_id);
      if (salidaItems.length === 0) {
        toast({ title: "Sin salida", description: "No se encontró despacho para esta reserva.", variant: "destructive" });
        return;
      }
      setDevolucionItems(
        salidaItems.map((i) => ({
          menaje_id: i.menaje_id,
          nombre: i.nombre,
          unidad: i.unidad,
          cantidad_despachada: i.cantidad_despachada,
          cantidad_devuelta: i.cantidad_despachada,
          merma: 0,
          causa: "",
          nota: "",
        }))
      );
      setShowDevolucion(true);
    } catch (err) {
      toast({ title: "Error", description: mensajeError(err), variant: "destructive" });
    }
  };

  const getFaltante = (item: DevolucionItem) =>
    Math.max(0, item.cantidad_despachada - item.cantidad_devuelta - item.merma);

  const devolucionNotaRequired = (item: DevolucionItem) =>
    getFaltante(item) > 0 || item.merma > 0;

  const devolucionValid = () =>
    devolucionItems.every(
      (it) => !devolucionNotaRequired(it) || it.nota.trim().length > 0
    );

  const handleConfirmDevolucion = async () => {
    if (!devolucionValid()) {
      toast({
        title: "Notas requeridas",
        description: "Agrega una nota para cada item con merma o faltante.",
        variant: "destructive",
      });
      return;
    }
    setReturning(true);
    try {
      await registrarDevolucionMenaje(
        reservaCal.reserva_id,
        reservaCal.evento_id,
        devolucionItems.map((it) => ({
          menaje_id: it.menaje_id,
          cantidad_despachada: it.cantidad_despachada,
          cantidad_devuelta: it.cantidad_devuelta,
          merma: it.merma,
          causa: it.causa || undefined,
          nota: it.nota || undefined,
        }))
      );
      setEstado("devuelto");
      setShowDevolucion(false);
      toast({ title: "Devolución registrada", description: "Menaje devuelto y ajustes de stock aplicados." });
      onUpdated();
    } catch (err) {
      toast({ title: "Error", description: mensajeError(err), variant: "destructive" });
    } finally {
      setReturning(false);
    }
  };

  // ---- Render helpers ----

  const estadoBadge = (est: string) => {
    const tono: Record<string, TonoEstado> = { borrador: "warning", confirmado: "primary", devuelto: "muted" };
    return <EstadoPunto tono={tono[est] ?? "muted"}>{est.charAt(0).toUpperCase() + est.slice(1)}</EstadoPunto>;
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-2xl max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Calendar className="h-5 w-5 text-muted-foreground" />
            {reservaCal.nombre_evento}
          </DialogTitle>
        </DialogHeader>

        <div className="space-y-4">
          {/* Info */}
          <div className="flex items-center justify-between">
            <div className="text-sm text-muted-foreground">
              {reservaCal.fecha_inicio === reservaCal.fecha_fin
                ? reservaCal.fecha_inicio
                : `${reservaCal.fecha_inicio} → ${reservaCal.fecha_fin}`}
            </div>
            <div className="flex items-center gap-2">
              {estadoBadge(estado)}
              {despachado && estado !== "devuelto" && (
                <EstadoPunto tono="primary">Despachado</EstadoPunto>
              )}
            </div>
          </div>

          {/* Items table (read-only) */}
          {loading ? (
            <div className="flex justify-center py-6">
              <div className="h-5 w-5 animate-pulse rounded-full bg-muted/70" />
            </div>
          ) : reservaFull && reservaFull.items.length > 0 ? (
            <div>
              <Table>
                <TableHeader>
                  <TableRow className="border-border hover:bg-transparent">
                    <TableHead className="font-medium">Item</TableHead>
                    <TableHead className="font-medium">Unidad</TableHead>
                    <TableHead className="text-right font-medium">Cantidad Reservada</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {reservaFull.items.map((it) => (
                    <TableRow key={it.id}>
                      <TableCell className="font-medium text-foreground">{it.menaje?.nombre ?? it.menaje_id}</TableCell>
                      <TableCell className="text-muted-foreground">{it.menaje?.unidad ?? "und"}</TableCell>
                      <TableCell className="text-right font-medium">{Number(it.cantidad)}</TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          ) : (
            <p className="text-sm text-muted-foreground text-center py-4">Sin items en la reserva</p>
          )}

          {/* Actions */}
          {!showDespacho && !showDevolucion && (
            <div className="flex justify-end gap-2">
              {estado === "confirmado" && !despachado && solicitud && (
                <Button size="sm" asChild>
                  <Link to={`/bodega/alistamiento/${solicitud.id}`}>
                    <Truck className="h-3.5 w-3.5 mr-1" />
                    Alistar y despachar con remisión
                  </Link>
                </Button>
              )}
              {estado === "confirmado" && !despachado && !solicitud && (
                <Button size="sm" onClick={handleStartDespacho}>
                  <Truck className="h-3.5 w-3.5 mr-1" />
                  Aprobar Despacho
                </Button>
              )}
              {despachado && estado !== "devuelto" && solicitud && (
                <Button size="sm" variant="outline" asChild>
                  <Link to={`/bodega/alistamiento/${solicitud.id}`}>
                    <RotateCcw className="h-3.5 w-3.5 mr-1" />
                    Contar al llegar a bodega
                  </Link>
                </Button>
              )}
              {despachado && estado !== "devuelto" && !solicitud && (
                <Button size="sm" variant="outline" onClick={handleStartDevolucion}>
                  <RotateCcw className="h-3.5 w-3.5 mr-1" />
                  Registrar Devolución
                </Button>
              )}
              {estado === "devuelto" && (
                <div className="flex items-center gap-2 text-sm text-primary">
                  <Package className="h-4 w-4" /> Menaje devuelto
                </div>
              )}
            </div>
          )}

          {/* ===== DESPACHO FORM ===== */}
          {showDespacho && (
            <div className="space-y-3 border-t border-border pt-4">
              <h3 className="flex items-center gap-2 text-[15px] font-semibold text-foreground">
                <Truck className="h-4 w-4" /> Confirmar Despacho
              </h3>
              <p className="text-[13px] text-muted-foreground">
                Confirma la cantidad real a despachar. Si es menor a lo reservado, indica el motivo.
              </p>
              <div>
                <Table>
                  <TableHeader>
                    <TableRow className="border-border hover:bg-transparent">
                      <TableHead className="font-medium text-xs">Item</TableHead>
                      <TableHead className="text-center font-medium text-xs">Reservado</TableHead>
                      <TableHead className="text-center font-medium text-xs">A Despachar</TableHead>
                      <TableHead className="font-medium text-xs">Nota</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {despachoItems.map((di, idx) => {
                      const needsNota = despachoNotaRequired(di);
                      return (
                        <TableRow key={di.menaje_id}>
                          <TableCell className="font-medium text-foreground text-sm">
                            {di.nombre}
                            <span className="text-muted-foreground text-xs ml-1">({di.unidad})</span>
                          </TableCell>
                          <TableCell className="text-center text-muted-foreground">{di.cantidad_reservada}</TableCell>
                          <TableCell className="text-center">
                            <Input
                              type="number"
                              min={0}
                              max={di.cantidad_reservada}
                              className="w-20 text-center h-7 mx-auto text-sm"
                              value={di.cantidad_despachada}
                              onChange={(e) => {
                                const val = Math.max(0, Math.min(di.cantidad_reservada, Number(e.target.value) || 0));
                                setDespachoItems((prev) =>
                                  prev.map((p, i) => i === idx ? { ...p, cantidad_despachada: val } : p)
                                );
                              }}
                            />
                          </TableCell>
                          <TableCell>
                            <Input
                              placeholder={needsNota ? "Requerido..." : "Opcional"}
                              className={`h-7 text-sm ${needsNota && !di.nota.trim() ? "border-destructive bg-destructive/5" : ""}`}
                              value={di.nota}
                              onChange={(e) =>
                                setDespachoItems((prev) =>
                                  prev.map((p, i) => i === idx ? { ...p, nota: e.target.value } : p)
                                )
                              }
                            />
                          </TableCell>
                        </TableRow>
                      );
                    })}
                  </TableBody>
                </Table>
              </div>
              <div className="flex justify-end gap-2">
                <Button variant="ghost" size="sm" onClick={() => setShowDespacho(false)}>
                  Cancelar
                </Button>
                <Button size="sm" onClick={handleConfirmDespacho} disabled={dispatching}>
                  {dispatching ? "Despachando..." : "Confirmar Despacho"}
                </Button>
              </div>
            </div>
          )}

          {/* ===== DEVOLUCION FORM ===== */}
          {showDevolucion && (
            <div className="space-y-3 border-t border-border pt-4">
              <h3 className="flex items-center gap-2 text-[15px] font-semibold text-foreground">
                <RotateCcw className="h-4 w-4" /> Registrar Devolución
              </h3>
              <p className="text-[13px] text-muted-foreground">
                Registra lo que regresó. Si hay merma o faltante, indica el motivo.
              </p>
              <div>
                <Table>
                  <TableHeader>
                    <TableRow className="border-border hover:bg-transparent">
                      <TableHead className="font-medium text-xs">Item</TableHead>
                      <TableHead className="text-center font-medium text-xs">Despachado</TableHead>
                      <TableHead className="text-center font-medium text-xs">Devuelto</TableHead>
                      <TableHead className="text-center font-medium text-xs">Merma</TableHead>
                      <TableHead className="text-center font-medium text-xs">Faltante</TableHead>
                      <TableHead className="font-medium text-xs">Causa</TableHead>
                      <TableHead className="font-medium text-xs">Nota</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {devolucionItems.map((di, idx) => {
                      const faltante = getFaltante(di);
                      const needsNota = devolucionNotaRequired(di);
                      return (
                        <TableRow key={di.menaje_id}>
                          <TableCell className="font-medium text-foreground text-sm">
                            {di.nombre}
                            <span className="text-muted-foreground text-xs ml-1">({di.unidad})</span>
                          </TableCell>
                          <TableCell className="text-center text-muted-foreground">{di.cantidad_despachada}</TableCell>
                          <TableCell className="text-center">
                            <Input
                              type="number"
                              min={0}
                              max={di.cantidad_despachada - di.merma}
                              className="w-16 text-center h-7 mx-auto text-sm"
                              value={di.cantidad_devuelta}
                              onChange={(e) => {
                                // Cap: devuelto + merma <= despachado.
                                const limite = di.cantidad_despachada - di.merma;
                                const val = Math.max(0, Math.min(limite, Number(e.target.value) || 0));
                                setDevolucionItems((prev) =>
                                  prev.map((p, i) => i === idx ? { ...p, cantidad_devuelta: val } : p)
                                );
                              }}
                            />
                          </TableCell>
                          <TableCell className="text-center">
                            <Input
                              type="number"
                              min={0}
                              max={di.cantidad_despachada - di.cantidad_devuelta}
                              className="w-16 text-center h-7 mx-auto text-sm"
                              value={di.merma}
                              onChange={(e) => {
                                // Cap: devuelto + merma <= despachado. Si excede, recorta merma.
                                const limite = di.cantidad_despachada - di.cantidad_devuelta;
                                const val = Math.max(0, Math.min(limite, Number(e.target.value) || 0));
                                setDevolucionItems((prev) =>
                                  prev.map((p, i) => i === idx ? { ...p, merma: val } : p)
                                );
                              }}
                            />
                          </TableCell>
                          <TableCell className="text-center">
                            {faltante > 0 ? (
                              <span className="inline-flex items-center gap-1 text-destructive font-semibold text-sm">
                                <AlertTriangle className="h-3.5 w-3.5" />
                                {faltante}
                              </span>
                            ) : (
                              <span className="text-muted-foreground text-sm">0</span>
                            )}
                          </TableCell>
                          {/* La causa solo aplica si algo se perdio; pedirla
                              siempre agrega ruido a la fila que volvio completa. */}
                          <TableCell>
                            {needsNota ? (
                              <select
                                value={di.causa}
                                onChange={(e) =>
                                  setDevolucionItems((prev) =>
                                    prev.map((p, i) =>
                                      i === idx
                                        ? { ...p, causa: e.target.value as DevolucionItem["causa"] }
                                        : p
                                    )
                                  )
                                }
                                className="h-7 rounded-md border border-input bg-background px-1.5 text-sm"
                              >
                                <option value="">—</option>
                                <option value="roto">Roto</option>
                                <option value="perdido">Perdido</option>
                                <option value="otro">Otro</option>
                              </select>
                            ) : (
                              <span className="text-sm text-muted-foreground">—</span>
                            )}
                          </TableCell>
                          <TableCell>
                            <Input
                              placeholder={needsNota ? "Requerido..." : "Opcional"}
                              className={`h-7 text-sm min-w-[120px] ${needsNota && !di.nota.trim() ? "border-destructive bg-destructive/5" : ""}`}
                              value={di.nota}
                              onChange={(e) =>
                                setDevolucionItems((prev) =>
                                  prev.map((p, i) => i === idx ? { ...p, nota: e.target.value } : p)
                                )
                              }
                            />
                          </TableCell>
                        </TableRow>
                      );
                    })}
                  </TableBody>
                </Table>
              </div>
              <div className="flex justify-end gap-2">
                <Button variant="ghost" size="sm" onClick={() => setShowDevolucion(false)}>
                  Cancelar
                </Button>
                <Button size="sm" onClick={handleConfirmDevolucion} disabled={returning}>
                  {returning ? "Registrando..." : "Confirmar Devolución"}
                </Button>
              </div>
            </div>
          )}
        </div>
      </DialogContent>
      <PedirAprobacionDialog pedido={pedido} onClose={() => setPedido(null)} />
    </Dialog>
  );
}

import { formatNumero } from "@/lib/formato";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { CampoFecha } from "@/components/Forms/CampoFecha";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { useEffect, useMemo, useState } from "react";
import { MenajeMovimiento, SalidaConEvento } from "@/types/menaje";
import {
  menajeCatalogoList,
  readReserva,
  getSalidasConfirmadas,
  eventosConReservaMenajeActiva,
} from "@/integrations/supabase/apiMenaje";
import { useQuery } from "@tanstack/react-query";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import {
  Plus,
  Trash2,
  FileText,
  Package,
  AlertTriangle,
  ArrowUp,
  ArrowDown,
  Save,
  X,
  MapPin,
  Info
} from "lucide-react";
import { cn } from "@/lib/utils";

type DialogItem = {
  menaje_id: string;
  cantidad: number;
  merma: number;
  nota: string;
  cantidad_esperada?: number;
};

type Props = {
  open: boolean;
  onOpenChange: (v: boolean) => void;
  movimiento: MenajeMovimiento & { items: Array<{ menaje_id: string; cantidad: number; merma?: number; nota?: string }> };
  onSave: (mov: MenajeMovimiento, items: Array<{ menaje_id: string; cantidad: number; merma?: number; nota?: string }>) => void;
};

export default function MovimientoDialog({ open, onOpenChange, movimiento, onSave }: Props) {
  const [mov, setMov] = useState(movimiento);
  const [items, setItems] = useState<DialogItem[]>([]);
  const [autoPopulated, setAutoPopulated] = useState(false);
  const [selectedSalidaId, setSelectedSalidaId] = useState<string | null>(null);

  const { data: catalogo } = useQuery({ queryKey: ["menaje-catalogo"], queryFn: menajeCatalogoList });

  // Fetch events with confirmed/active menaje reservations (for salida selector)
  const { data: eventosConReserva } = useQuery({
    queryKey: ["eventos-con-reserva-menaje"],
    queryFn: eventosConReservaMenajeActiva,
  });

  // Fetch confirmed salidas for ingreso selector
  const { data: salidasConfirmadas } = useQuery({
    queryKey: ["salidas-confirmadas"],
    queryFn: getSalidasConfirmadas,
    enabled: mov.tipo === "ingreso",
  });

  // Fetch reservation items when salida and reserva_id is set (for auto-populating)
  const { data: reservaData } = useQuery({
    queryKey: ["reserva-for-mov", mov.reserva_id],
    queryFn: () => readReserva(mov.reserva_id!),
    enabled: mov.tipo === "salida" && !!mov.reserva_id && !mov.id,
  });

  // Initialize from prop
  useEffect(() => {
    setMov(movimiento);
    setItems(
      (movimiento.items ?? []).map((i) => ({
        menaje_id: i.menaje_id,
        cantidad: i.cantidad,
        merma: i.merma ?? 0,
        nota: i.nota ?? "",
      }))
    );
    setAutoPopulated(false);
    setSelectedSalidaId(null);
  }, [movimiento]);

  // Auto-populate salida items from reservation
  useEffect(() => {
    if (
      mov.tipo === "salida" &&
      reservaData &&
      reservaData.items.length > 0 &&
      !mov.id && // only for new movements
      !autoPopulated
    ) {
      const newItems: DialogItem[] = reservaData.items.map((ri) => ({
        menaje_id: ri.menaje_id,
        cantidad: ri.cantidad,
        merma: 0,
        nota: "",
        cantidad_esperada: ri.cantidad,
      }));
      setItems(newItems);
      setAutoPopulated(true);
    }
  }, [reservaData, mov.tipo, mov.id, autoPopulated]);

  // Auto-populate ingreso items from selected salida
  const handleSelectSalida = (salidaId: string) => {
    if (salidaId === "__none__") {
      setSelectedSalidaId(null);
      setMov({ ...mov, evento_id: null, reserva_id: null });
      setItems([]);
      setAutoPopulated(false);
      return;
    }
    const salida = salidasConfirmadas?.find((s) => s.movimiento_id === salidaId);
    if (!salida) return;

    setSelectedSalidaId(salidaId);
    setMov({ ...mov, evento_id: salida.evento_id, reserva_id: salida.reserva_id });

    const newItems: DialogItem[] = salida.items.map((si) => ({
      menaje_id: si.menaje_id,
      cantidad: si.cantidad, // default: everything returned
      merma: 0,
      nota: "",
      cantidad_esperada: si.cantidad,
    }));
    setItems(newItems);
    setAutoPopulated(true);
  };

  const catalogForSelect = useMemo(() => {
    const taken = new Set(items.map((i) => i.menaje_id));
    return (catalogo ?? []).filter((c) => !taken.has(c.id));
  }, [catalogo, items]);

  const addItem = (id: string) => {
    setItems((prev) => [...prev, { menaje_id: id, cantidad: 1, merma: 0, nota: "" }]);
  };

  const updateItem = (id: string, patch: Partial<DialogItem>) =>
    setItems((prev) => prev.map((i) => (i.menaje_id === id ? { ...i, ...patch } : i)));

  const removeItem = (id: string) => setItems((prev) => prev.filter((i) => i.menaje_id !== id));

  const totalItems = items.reduce((sum, item) => sum + item.cantidad, 0);
  const totalMerma = items.reduce((sum, item) => sum + (item.merma || 0), 0);

  // Discrepancy calculations
  const itemsConFaltante = items.filter((i) => {
    if (!i.cantidad_esperada) return false;
    const faltante = i.cantidad_esperada - i.cantidad - (i.merma || 0);
    return faltante > 0;
  });

  const itemsConMerma = items.filter((i) => (i.merma || 0) > 0);

  const itemsConDiscrepanciaSalida = items.filter((i) => {
    if (!i.cantidad_esperada) return false;
    return i.cantidad !== i.cantidad_esperada;
  });

  // Validation
  const hasDiscrepancyWithoutNote =
    autoPopulated &&
    items.some((i) => {
      if (!i.cantidad_esperada) return false;
      const faltante = i.cantidad_esperada - i.cantidad - (i.merma || 0);
      const hasDiff =
        mov.tipo === "ingreso"
          ? faltante > 0 || (i.merma || 0) > 0
          : i.cantidad < i.cantidad_esperada;
      return hasDiff && !i.nota.trim();
    });

  // Si se va a guardar como confirmado, la salida no puede exceder el stock
  // disponible (el warning ya existía pero no bloqueaba el submit).
  const stockInsuficienteAlConfirmar =
    mov.tipo === "salida" &&
    mov.estado === "confirmado" &&
    items.some((i) => {
      const c = catalogo?.find((x) => x.id === i.menaje_id);
      return !!c && i.cantidad + (i.merma || 0) > c.stock_total;
    });

  const isValid =
    !!mov.fecha && items.length > 0 && !hasDiscrepancyWithoutNote && !stockInsuficienteAlConfirmar;

  // Find the selected salida's event name for read-only display
  const selectedSalida = salidasConfirmadas?.find((s) => s.movimiento_id === selectedSalidaId);

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-5xl max-h-[90vh] overflow-hidden flex flex-col">
        <DialogHeader className="border-b border-border pb-4">
          <DialogTitle className="flex items-center gap-3">
            {mov.tipo === "ingreso" ? (
              <ArrowUp className="h-4 w-4 text-muted-foreground" />
            ) : (
              <ArrowDown className="h-4 w-4 text-muted-foreground" />
            )}
            <div>
              <h2 className="font-serif text-[22px] font-normal leading-tight text-foreground">
                {mov.id ? "Editar" : "Nuevo"} {mov.tipo === "ingreso" ? "Ingreso" : "Salida"}
              </h2>
              <p className="mt-0.5 font-sans text-[13px] font-normal text-muted-foreground">
                {mov.tipo === "ingreso" ? "Registrar entrada de inventario" : "Registrar salida de inventario"}
              </p>
            </div>
          </DialogTitle>
        </DialogHeader>

        <div className="flex-1 space-y-8 overflow-y-auto p-1">
          {/* Informacion general */}
          <section className="space-y-4">
            <h3 className="text-[15px] font-semibold text-foreground">Información general</h3>
            <div>
              <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                <div className="space-y-2">
                  <label className="text-sm font-medium text-foreground">Fecha</label>
                  <CampoFecha
                    value={mov.fecha}
                    onChange={(v) => setMov({ ...mov, fecha: v })}
                    className="" />
                </div>

                <div className="space-y-2">
                  <label className="text-sm font-medium text-foreground">Estado</label>
                  <Select value={mov.estado} onValueChange={(v) => setMov({ ...mov, estado: v as MenajeMovimiento["estado"] })}>
                    <SelectTrigger className="">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="borrador">
                        <div className="flex items-center space-x-2">
                          <div className="w-2 h-2 bg-warning rounded-full" />
                          <span>Borrador</span>
                        </div>
                      </SelectItem>
                      <SelectItem value="confirmado">
                        <div className="flex items-center space-x-2">
                          <div className="w-2 h-2 bg-primary rounded-full" />
                          <span>Confirmado</span>
                        </div>
                      </SelectItem>
                      <SelectItem value="cancelado">
                        <div className="flex items-center space-x-2">
                          <div className="w-2 h-2 bg-destructive rounded-full" />
                          <span>Cancelado</span>
                        </div>
                      </SelectItem>
                    </SelectContent>
                  </Select>
                </div>

                <div className="space-y-2">
                  <label className="text-sm font-medium text-foreground">Tipo</label>
                  <div className="flex h-10 items-center">
                    <span className="inline-flex items-center gap-1 text-[13px] text-foreground">
                      {mov.tipo === "ingreso" ? (
                  <div className="flex items-start gap-2">
                    <Info className="mt-0.5 h-4 w-4 shrink-0 text-muted-foreground" />
                    <p className="text-sm text-muted-foreground">
                      Este ingreso es para menaje que entra a bodega sin venir de un evento (compra, ajuste).
                      La <strong className="text-foreground">devolución de un evento</strong> se registra desde la
                      reserva: <strong className="text-foreground">Calendario → abrir la reserva → Registrar devolución</strong>,
                      donde se cuenta lo roto y lo perdido y se descuenta del inventario.
                    </p>
                  </div>
                ) : (
                        <ArrowDown className="h-3 w-3" />
                      )}
                      <span className="capitalize">{mov.tipo}</span>
                    </span>
                  </div>
                </div>
              </div>

              {/* Selector: Evento (salida) or Orden de Salida (ingreso) */}
              <div className="mt-4 space-y-2">
                {mov.tipo === "ingreso" ? (
                  <>
                    <label className="text-sm font-medium text-foreground flex items-center space-x-2">
                      <MapPin className="h-4 w-4" />
                      <span>Orden de Salida</span>
                    </label>
                    <Select
                      value={selectedSalidaId ?? "__none__"}
                      onValueChange={handleSelectSalida}
                    >
                      <SelectTrigger className="">
                        <SelectValue placeholder="Seleccionar orden de salida..." />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="__none__">
                          <span className="text-muted-foreground">Sin orden de salida (ingreso manual)</span>
                        </SelectItem>
                        {(salidasConfirmadas ?? []).map((s) => (
                          <SelectItem key={s.movimiento_id} value={s.movimiento_id}>
                            <div className="flex items-center space-x-2">
                              <span className="font-medium">{s.nombre_evento}</span>
                              <span className="text-xs text-muted-foreground">{s.fecha}</span>
                              <span className="text-xs text-muted-foreground">({s.items.length} items)</span>
                            </div>
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                    {selectedSalida && (
                      <div className="mt-2 flex items-center gap-2">
                        <Info className="h-4 w-4 text-primary" />
                        <span className="text-sm text-primary">
                          Evento: <strong>{selectedSalida.nombre_evento}</strong> ({selectedSalida.fecha})
                        </span>
                      </div>
                    )}
                  </>
                ) : (
                  <>
                    <label className="text-sm font-medium text-foreground flex items-center space-x-2">
                      <MapPin className="h-4 w-4" />
                      <span>Evento (Orden de Menaje)</span>
                    </label>
                    <Select
                      value={mov.evento_id ?? "__none__"}
                      onValueChange={(v) => {
                        if (v === "__none__") {
                          setMov({ ...mov, evento_id: null, reserva_id: null });
                          setItems([]);
                          setAutoPopulated(false);
                        } else {
                          const match = eventosConReserva?.find((e) => e.evento_id === v);
                          setMov({ ...mov, evento_id: v, reserva_id: match?.reserva_id ?? null });
                          // Auto-populate will happen via useEffect when reservaData loads
                          setAutoPopulated(false);
                        }
                      }}
                    >
                      <SelectTrigger className="">
                        <SelectValue placeholder="Seleccionar evento..." />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="__none__">
                          <span className="text-muted-foreground">Sin evento asociado</span>
                        </SelectItem>
                        {(eventosConReserva ?? []).map((ev) => (
                          <SelectItem key={ev.evento_id} value={ev.evento_id}>
                            <div className="flex items-center space-x-2">
                              <span className="font-medium">{ev.nombre_evento}</span>
                              <span className="text-xs text-muted-foreground">{ev.fecha_evento}</span>
                            </div>
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </>
                )}
              </div>

              <div className="mt-4 space-y-2">
                <label className="text-sm font-medium text-foreground flex items-center space-x-2">
                  <FileText className="h-4 w-4" />
                  <span>Notas</span>
                </label>
                <Input
                  placeholder="Descripción opcional del movimiento..."
                  value={mov.notas ?? ""}
                  onChange={(e) => setMov({ ...mov, notas: e.target.value })}
                  className=""
                />
              </div>
            </div>
          </section>

          {/* Discrepancy alerts */}
          {autoPopulated && mov.tipo === "ingreso" && itemsConFaltante.length > 0 && (
            <div className="border-l-2 border-destructive py-1 pl-3">
              <div className="flex items-center gap-2">
                <AlertTriangle className="h-4 w-4 text-destructive" />
                <span className="text-[13px] font-medium text-destructive">
                  Hay {itemsConFaltante.length} item(s) con faltante. Se requiere nota por cada diferencia.
                </span>
              </div>
            </div>
          )}

          {autoPopulated && mov.tipo === "ingreso" && itemsConFaltante.length === 0 && itemsConMerma.length > 0 && (
            <div className="border-l-2 border-warning py-1 pl-3">
              <div className="flex items-center gap-2">
                <AlertTriangle className="h-4 w-4 text-warning" />
                <span className="text-[13px] font-medium text-warning">
                  Se registrará merma en {itemsConMerma.length} item(s).
                </span>
              </div>
            </div>
          )}

          {autoPopulated && mov.tipo === "salida" && itemsConDiscrepanciaSalida.length > 0 && (
            <div className="border-l-2 border-warning py-1 pl-3">
              <div className="flex items-center gap-2">
                <Info className="h-4 w-4 text-warning" />
                <span className="text-[13px] font-medium text-warning">
                  {itemsConDiscrepanciaSalida.length} item(s) difieren de la cantidad reservada. Se requiere nota.
                </span>
              </div>
            </div>
          )}

          {/* Agregar elementos */}
          <section className="space-y-4">
            <div>
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <h3 className="text-[15px] font-semibold text-foreground">Elementos del movimiento</h3>
                <p className="text-[13px] tabular-nums text-muted-foreground">
                  {items.length} elementos · {totalItems} unidades
                  {totalMerma > 0 && <span className="text-warning"> · {totalMerma} merma</span>}
                </p>
              </div>
            </div>

            <div>
              <div className="mb-4 flex gap-3">
                <Select onValueChange={(v) => addItem(v)} disabled={catalogForSelect.length === 0}>
                  <SelectTrigger className="flex-1">
                    <SelectValue placeholder={
                      catalogForSelect.length === 0
                        ? "No hay más elementos disponibles"
                        : "Agregar elemento adicional..."
                    } />
                  </SelectTrigger>
                  <SelectContent className="max-h-64">
                    {catalogForSelect.map((c) => (
                      <SelectItem key={c.id} value={c.id} className="py-3">
                        <div className="flex items-center justify-between w-full">
                          <div className="flex items-center space-x-2">
                            <Package className="h-4 w-4 text-muted-foreground" />
                            <span className="font-medium">{c.nombre}</span>
                          </div>
                          <div className="text-xs text-muted-foreground ml-4">
                            Stock: {formatNumero(c.stock_total)} {c.unidad}
                          </div>
                        </div>
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>

              {/* Tabla de elementos */}
              <div className="overflow-x-auto">
                <Table>
                  <TableHeader>
                    <TableRow className="border-border hover:bg-transparent">
                      <TableHead className="h-9 text-[12px] font-medium text-muted-foreground">Elemento</TableHead>
                      {autoPopulated && (
                        <TableHead className="h-9 text-[12px] font-medium text-muted-foreground text-center">
                          {mov.tipo === "salida" ? "Reservado" : "Despachado"}
                        </TableHead>
                      )}
                      <TableHead className="h-9 text-[12px] font-medium text-muted-foreground text-center">Cantidad</TableHead>
                      <TableHead className="h-9 text-[12px] font-medium text-muted-foreground text-center">Merma</TableHead>
                      {autoPopulated && mov.tipo === "ingreso" && (
                        <TableHead className="h-9 text-[12px] font-medium text-muted-foreground text-center">Faltante</TableHead>
                      )}
                      <TableHead className="h-9 text-[12px] font-medium text-muted-foreground">Nota</TableHead>
                      <TableHead className="h-9 text-[12px] font-medium text-muted-foreground text-center">Stock</TableHead>
                      <TableHead className="h-9 text-[12px] font-medium text-muted-foreground text-right">Acciones</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {items.length === 0 ? (
                      <TableRow>
                        <TableCell colSpan={8} className="py-12 text-center">
                          <div className="flex flex-col items-center space-y-3">
                            <Package className="h-8 w-8 text-muted-foreground" />
                            <div>
                              <h3 className="font-medium text-foreground">Sin elementos</h3>
                              <p className="text-sm text-muted-foreground mt-1">
                                {mov.tipo === "ingreso" && !selectedSalidaId
                                  ? "Selecciona una orden de salida o agrega elementos manualmente"
                                  : mov.tipo === "salida" && !mov.evento_id
                                  ? "Selecciona un evento o agrega elementos manualmente"
                                  : "Selecciona elementos para incluir en este movimiento"}
                              </p>
                            </div>
                          </div>
                        </TableCell>
                      </TableRow>
                    ) : (
                      items.map((i) => {
                        const c = catalogo?.find((x) => x.id === i.menaje_id);
                        const stockInsuficiente = mov.tipo === "salida" && c && (i.cantidad + (i.merma || 0)) > c.stock_total;
                        const faltante = i.cantidad_esperada
                          ? Math.max(0, i.cantidad_esperada - i.cantidad - (i.merma || 0))
                          : 0;
                        const hasDiff =
                          mov.tipo === "ingreso"
                            ? faltante > 0 || (i.merma || 0) > 0
                            : i.cantidad_esperada != null && i.cantidad < i.cantidad_esperada;
                        const needsNote = autoPopulated && hasDiff;

                        return (
                          <TableRow key={i.menaje_id} className="hover:bg-muted/40">
                            <TableCell>
                              <div className="flex items-center space-x-2">
                                <Package className="h-4 w-4 text-muted-foreground" />
                                <div>
                                  <div className="font-medium text-foreground">
                                    {c?.nombre ?? "Elemento desconocido"}
                                  </div>
                                  <div className="text-xs text-muted-foreground">
                                    {c?.categoria} • {c?.unidad}
                                  </div>
                                </div>
                              </div>
                            </TableCell>

                            {autoPopulated && (
                              <TableCell className="text-center">
                                <span className="font-medium text-muted-foreground">
                                  {i.cantidad_esperada ?? "—"}
                                </span>
                              </TableCell>
                            )}

                            <TableCell className="text-center">
                              <Input
                                className="w-20 text-center"
                                type="number"
                                min={0}
                                value={i.cantidad}
                                onChange={(e) => updateItem(i.menaje_id, { cantidad: Number(e.target.value) })}
                              />
                            </TableCell>

                            <TableCell className="text-center">
                              <Input
                                className="w-20 text-center"
                                type="number"
                                min={0}
                                value={i.merma}
                                onChange={(e) => updateItem(i.menaje_id, { merma: Number(e.target.value) })}
                              />
                            </TableCell>

                            {autoPopulated && mov.tipo === "ingreso" && (
                              <TableCell className="text-center">
                                <span className={cn(
                                  "font-bold",
                                  faltante > 0 ? "text-destructive" : "text-primary"
                                )}>
                                  {faltante}
                                </span>
                              </TableCell>
                            )}

                            <TableCell>
                              <Input
                                className={cn(
                                  "w-32 text-sm",
                                  needsNote && !i.nota.trim() && "border-destructive ring-1 ring-destructive/40"
                                )}
                                placeholder={needsNote ? "Requerida..." : "Opcional"}
                                value={i.nota}
                                onChange={(e) => updateItem(i.menaje_id, { nota: e.target.value })}
                              />
                            </TableCell>

                            <TableCell className="text-center">
                              <div className="flex items-center justify-center space-x-2">
                                <span className={cn(
                                  "font-medium",
                                  stockInsuficiente ? "text-destructive" : "text-foreground"
                                )}>
                                  {c?.stock_total ?? 0}
                                </span>
                                {stockInsuficiente && (
                                  <AlertTriangle className="h-4 w-4 text-destructive" />
                                )}
                              </div>
                            </TableCell>

                            <TableCell className="text-right">
                              <Button aria-label="Eliminar"
                                variant="ghost"
                                size="sm"
                                onClick={() => removeItem(i.menaje_id)}
                                className="text-muted-foreground hover:bg-destructive/10 hover:text-destructive"
                              >
                                <Trash2 className="h-4 w-4" />
                              </Button>
                            </TableCell>
                          </TableRow>
                        );
                      })
                    )}
                  </TableBody>
                </Table>
              </div>

              {/* Stock alert for salida */}
              {mov.tipo === "salida" && items.some(i => {
                const c = catalogo?.find(x => x.id === i.menaje_id);
                return c && (i.cantidad + (i.merma || 0)) > c.stock_total;
              }) && (
                <div className="mt-4 border-l-2 border-destructive py-1 pl-3">
                  <div className="flex items-center space-x-2">
                    <AlertTriangle className="h-4 w-4 text-destructive" />
                    <span className="text-[13px] font-medium text-destructive">
                      Algunos elementos exceden el stock disponible
                    </span>
                  </div>
                </div>
              )}
            </div>
          </section>
        </div>

        {/* Footer */}
        <div className="border-t border-border pt-4 flex justify-between items-center">
          <div className="text-sm text-muted-foreground">
            {!mov.fecha && "Ingrese una fecha"}
            {mov.fecha && items.length === 0 && "Agregue al menos un elemento"}
            {mov.fecha && items.length > 0 && hasDiscrepancyWithoutNote && "Agregue nota en los items con diferencia"}
            {mov.fecha && items.length > 0 && !hasDiscrepancyWithoutNote && stockInsuficienteAlConfirmar &&
              "No se puede confirmar: algunos elementos exceden el stock. Guarde como borrador o reduzca la cantidad."}
          </div>

          <div className="flex gap-3">
            <Button
              variant="outline"
              onClick={() => onOpenChange(false)}
            >
              <X className="h-4 w-4 mr-2" />
              Cancelar
            </Button>

            <Button
              onClick={() => onSave(mov, items)}
              disabled={!isValid}
              className=""
            >
              <Save className="h-4 w-4 mr-2" />
              Guardar Movimiento
            </Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}

import { useParametro } from "@/hooks/useParametro";
import { ACCESO } from "@/types/roles";
import { mensajeError } from "@/lib/errores";
import { confirmar } from "@/lib/confirmar";
import { useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import {
  inventarioMovimientosList,
  inventarioMovimientoConfirmar,
  inventarioMovimientoDelete,
  inventarioMovimientoDeleteConReversa,
} from "@/integrations/supabase/apiInventario";
import { Button } from "@/components/ui/button";
import { formatCOP, formatFecha, hoyISO } from "@/lib/formato";
import { EstadoPunto, type TonoEstado } from "@/components/Layout/EstadoPunto";
import { MasAcciones } from "@/components/Layout/MasAcciones";
import {
  Table, TableBody, TableCell, TableHead, TableHeader, TableRow,
} from "@/components/ui/table";
import {
  Collapsible, CollapsibleContent, CollapsibleTrigger,
} from "@/components/ui/collapsible";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent,
  AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
  AlertDialogTrigger,
} from "@/components/ui/alert-dialog";
import { useToast } from "@/hooks/use-toast";
import { Plus, ChevronDown, ChevronLeft, ChevronRight, Check, Trash2, Camera, Receipt } from "lucide-react";
import { useCan } from "@/hooks/useCan";
import NuevoMovimientoDialog from "./NuevoMovimientoDialog";
import FacturaIngresoDialog from "./FacturaIngresoDialog";
import { getFacturaSignedUrl } from "@/services/facturaStorage";
import type { InventarioMovimiento } from "@/types/cotizador";

const PAGE_SIZE = 15;

const tipoBadge: Record<string, { label: string; variant: "default" | "secondary" | "destructive" | "outline" }> = {
  compra: { label: "Compra", variant: "default" },
  uso: { label: "Uso", variant: "secondary" },
  ajuste: { label: "Ajuste", variant: "outline" },
  devolucion: { label: "Devolución", variant: "destructive" },
  // QA3 #6 · los registros de cocina salían como "Compra"
  merma: { label: "Merma", variant: "destructive" },
  consumo_interno: { label: "Almuerzo del equipo", variant: "secondary" },
  produccion: { label: "Producción (entra)", variant: "outline" },
};

const estadoBadge: Record<string, { label: string; tono: TonoEstado }> = {
  borrador: { label: "Borrador", tono: "warning" },
  confirmado: { label: "Confirmado", tono: "primary" },
  cancelado: { label: "Cancelado", tono: "muted" },
};

export default function MovimientosPanel() {
  const { toast } = useToast();
  const qc = useQueryClient();
  const can = useCan();
  const puedeGestionar = can(ACCESO.inventario);
  // QA3 #22 · borrar un movimiento (y revertir el stock) es solo de administración y compras.
  const puedeBorrar = can(["admin", "compras"]);
  const [page, setPage] = useState(0);
  const [dialogOpen, setDialogOpen] = useState(false);
  const [facturaDialogOpen, setFacturaDialogOpen] = useState(false);
  const [expanded, setExpanded] = useState<string | null>(null);

  const { data: movimientos = [], isLoading } = useQuery({
    queryKey: ["inventario-movimientos"],
    queryFn: inventarioMovimientosList,
  });

  const confirmarMut = useMutation({
    mutationFn: (mov: (typeof movimientos)[0]) =>
      inventarioMovimientoConfirmar(mov.id),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["inventario-movimientos"] });
      qc.invalidateQueries({ queryKey: ["ingredientes-stock"] });
      toast({ title: "Movimiento confirmado" });
    },
    onError: (err) => {
      toast({ title: "Error", description: mensajeError(err), variant: "destructive" });
    },
  });

  const deleteMut = useMutation({
    mutationFn: async (mov: (typeof movimientos)[0]) => {
      if (mov.estado === "confirmado") {
        return inventarioMovimientoDeleteConReversa(mov.id);
      }
      return inventarioMovimientoDelete(mov.id);
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["inventario-movimientos"] });
      qc.invalidateQueries({ queryKey: ["ingredientes-stock"] });
      toast({ title: "Movimiento eliminado" });
    },
    onError: (err) => {
      toast({ title: "Error", description: mensajeError(err), variant: "destructive" });
    },
  });

  async function openFactura(path: string) {
    try {
      const url = await getFacturaSignedUrl(path);
      window.open(url, "_blank");
    } catch {
      toast({ title: "Error", description: "No se pudo abrir la factura", variant: "destructive" });
    }
  }

  const totalPages = Math.max(1, Math.ceil(movimientos.length / PAGE_SIZE));
  const paginated = movimientos.slice(page * PAGE_SIZE, (page + 1) * PAGE_SIZE);

  const inventarioDesde = useParametro<string>("compras_inventario_desde", "");

  if (isLoading) {
    return (
      <div className="flex flex-col items-center justify-center gap-3 py-12">
        <div className="h-8 w-8 animate-pulse rounded-full bg-muted/70" />
        <p className="text-sm italic text-muted-foreground">Cargando movimientos…</p>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* QA3 #11 · decisión de JP (09-dic): las facturas del correo entran solas al stock desde `compras_inventario_desde`. */}
      {inventarioDesde > hoyISO() && (
        <p className="rounded-md border border-border bg-muted/40 px-3 py-2 text-xs text-muted-foreground">
          Las facturas que llegan al correo de compras entran solas al inventario desde el {formatFecha(inventarioDesde)}. Hasta entonces, lo que se compra entra cuando bodega registra la recepción.
        </p>
      )}
      {puedeGestionar && (
        <div className="flex justify-end gap-2">
          <Button size="sm" onClick={() => setFacturaDialogOpen(true)}>
            <Camera className="mr-1.5 h-4 w-4" strokeWidth={1.75} /> Registrar ingreso
          </Button>
          <MasAcciones acciones={[{ label: "Nuevo movimiento", icon: Plus, onSelect: () => setDialogOpen(true) }]} />
        </div>
      )}

      <div className="overflow-x-auto">
        <Table>
          <TableHeader>
            <TableRow className="border-border hover:bg-transparent">
              <TableHead className="h-9 w-10" />
              <TableHead className="h-9 text-[12px] font-medium text-muted-foreground">Fecha</TableHead>
              <TableHead className="h-9 text-[12px] font-medium text-muted-foreground">Tipo</TableHead>
              <TableHead className="h-9 text-[12px] font-medium text-muted-foreground">Proveedor / Evento</TableHead>
              <TableHead className="h-9 text-[12px] font-medium text-muted-foreground">Estado</TableHead>
              <TableHead className="h-9 text-[12px] font-medium text-muted-foreground text-right"># Items</TableHead>
              <TableHead className="h-9 w-0"><span className="sr-only">Acciones</span></TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {paginated.length === 0 ? (
              <TableRow>
                <TableCell colSpan={7} className="text-center py-8 text-muted-foreground">
                  No hay movimientos registrados
                </TableCell>
              </TableRow>
            ) : (
              paginated.map((mov) => {
                const tb = tipoBadge[mov.tipo] ?? { label: mov.tipo, variant: "outline" as const };
                const eb = estadoBadge[mov.estado] ?? estadoBadge.borrador;
                const isExpanded = expanded === mov.id;

                return (
                  <Collapsible key={mov.id} open={isExpanded} onOpenChange={(o) => setExpanded(o ? mov.id : null)} asChild>
                    <>
                      <CollapsibleTrigger asChild>
                        <TableRow className="cursor-pointer border-border hover:bg-muted/40">
                          <TableCell>
                            <ChevronDown className={`h-4 w-4 transition-transform ${isExpanded ? "rotate-180" : ""}`} />
                          </TableCell>
                          <TableCell>{formatFecha(mov.fecha)}</TableCell>
                          <TableCell className="text-[13px] text-muted-foreground">{tb.label}</TableCell>
                          <TableCell>
                            <span className="inline-flex items-center gap-1.5">
                              {mov.proveedor || (mov as { evento?: { nombre_evento: string } | null }).evento?.nombre_evento || (mov.evento_id ? "Evento vinculado" : mov.notas || "—")}
                              {(mov as { factura_url?: string }).factura_url && (
                                <button
                                  className="text-primary hover:text-primary/80 transition-colors"
                                  title="Ver factura"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    openFactura((mov as { factura_url?: string }).factura_url);
                                  }}
                                >
                                  <Receipt className="h-4 w-4" />
                                </button>
                              )}
                            </span>
                          </TableCell>
                          <TableCell><EstadoPunto tono={eb.tono}>{eb.label}</EstadoPunto></TableCell>
                          <TableCell className="text-right">{mov.items.length}</TableCell>
                          <TableCell className="text-right">
                            <div className="flex justify-end gap-1" onClick={(e) => e.stopPropagation()}>
                              {mov.estado === "borrador" && (
                                <Button
                                  variant="ghost"
                                  size="icon"
                                  className="h-8 w-8 text-primary"
                                  onClick={async () => {
                                    const etiqueta = tipoBadge[mov.tipo]?.label ?? mov.tipo;
                                    if (await confirmar({
                                      title: `¿Confirmar este movimiento (${etiqueta})?`,
                                      description: `Aplica el cambio de stock a ${mov.items.length} ${mov.items.length === 1 ? "insumo" : "insumos"}.`,
                                      confirmText: "Confirmar movimiento",
                                    })) {
                                      confirmarMut.mutate(mov);
                                    }
                                  }}
                                  disabled={confirmarMut.isPending}
                                >
                                  <Check className="h-4 w-4" />
                                </Button>
                              )}
                              {!puedeBorrar ? null : mov.estado === "confirmado" ? (
                                <AlertDialog>
                                  <AlertDialogTrigger asChild>
                                    <Button aria-label="Eliminar"
                                      variant="ghost"
                                      size="icon"
                                      className="h-8 w-8 text-muted-foreground hover:text-destructive"
                                      disabled={deleteMut.isPending}
                                    >
                                      <Trash2 className="h-4 w-4" />
                                    </Button>
                                  </AlertDialogTrigger>
                                  <AlertDialogContent>
                                    <AlertDialogHeader>
                                      <AlertDialogTitle>Eliminar movimiento confirmado</AlertDialogTitle>
                                      <AlertDialogDescription>
                                        Se revertirá el stock de {mov.items.length} ingrediente(s) y se eliminará este movimiento. Esta acción no se puede deshacer.
                                      </AlertDialogDescription>
                                    </AlertDialogHeader>
                                    <AlertDialogFooter>
                                      <AlertDialogCancel>Cancelar</AlertDialogCancel>
                                      <AlertDialogAction
                                        onClick={() => deleteMut.mutate(mov)}
                                        className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
                                      >
                                        Eliminar y revertir stock
                                      </AlertDialogAction>
                                    </AlertDialogFooter>
                                  </AlertDialogContent>
                                </AlertDialog>
                              ) : mov.estado === "borrador" ? (
                                <AlertDialog>
                                  <AlertDialogTrigger asChild>
                                    <Button aria-label="Eliminar"
                                      variant="ghost"
                                      size="icon"
                                      className="h-8 w-8 text-muted-foreground hover:text-destructive"
                                      disabled={deleteMut.isPending}
                                    >
                                      <Trash2 className="h-4 w-4" />
                                    </Button>
                                  </AlertDialogTrigger>
                                  <AlertDialogContent>
                                    <AlertDialogHeader>
                                      <AlertDialogTitle>Eliminar borrador</AlertDialogTitle>
                                      <AlertDialogDescription>
                                        Se eliminará este movimiento en borrador. No afecta el stock.
                                      </AlertDialogDescription>
                                    </AlertDialogHeader>
                                    <AlertDialogFooter>
                                      <AlertDialogCancel>Cancelar</AlertDialogCancel>
                                      <AlertDialogAction
                                        onClick={() => deleteMut.mutate(mov)}
                                        className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
                                      >
                                        Eliminar
                                      </AlertDialogAction>
                                    </AlertDialogFooter>
                                  </AlertDialogContent>
                                </AlertDialog>
                              ) : null}
                            </div>
                          </TableCell>
                        </TableRow>
                      </CollapsibleTrigger>
                      <CollapsibleContent asChild>
                        <TableRow>
                          <TableCell colSpan={7} className="bg-muted/30 px-4 py-3">
                            {mov.notas && <p className="text-sm text-muted-foreground mb-3">{mov.notas}</p>}
                            <Table>
                              <TableHeader>
                                <TableRow>
                                  <TableHead>Ingrediente</TableHead>
                                  <TableHead className="text-right">Cantidad</TableHead>
                                  <TableHead className="text-right">Costo unit.</TableHead>
                                </TableRow>
                              </TableHeader>
                              <TableBody>
                                {mov.items.map((item) => (
                                  <TableRow key={item.id}>
                                    <TableCell>{item.ingrediente?.nombre ?? item.ingrediente_id}</TableCell>
                                    <TableCell className="text-right">{item.cantidad}</TableCell>
                                    <TableCell className="text-right">
                                      {formatCOP(item.costo_unitario)}
                                    </TableCell>
                                  </TableRow>
                                ))}
                              </TableBody>
                            </Table>
                          </TableCell>
                        </TableRow>
                      </CollapsibleContent>
                    </>
                  </Collapsible>
                );
              })
            )}
          </TableBody>
        </Table>
      </div>

      {/* Pagination */}
      {totalPages > 1 && (
        <div className="flex items-center justify-between">
          <p className="text-sm text-muted-foreground">
            Mostrando {page * PAGE_SIZE + 1}-{Math.min((page + 1) * PAGE_SIZE, movimientos.length)} de {movimientos.length}
          </p>
          <div className="flex gap-2">
            <Button aria-label="Anterior" variant="ghost" size="sm" disabled={page === 0} onClick={() => setPage(page - 1)}>
              <ChevronLeft className="h-4 w-4" />
            </Button>
            <Button aria-label="Siguiente" variant="ghost" size="sm" disabled={page >= totalPages - 1} onClick={() => setPage(page + 1)}>
              <ChevronRight className="h-4 w-4" />
            </Button>
          </div>
        </div>
      )}

      <NuevoMovimientoDialog open={dialogOpen} onOpenChange={setDialogOpen} />
      <FacturaIngresoDialog open={facturaDialogOpen} onOpenChange={setFacturaDialogOpen} />
    </div>
  );
}

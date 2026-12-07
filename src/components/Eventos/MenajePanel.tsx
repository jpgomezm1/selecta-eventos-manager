import { mensajeError } from "@/lib/errores";
import { confirmar } from "@/lib/confirmar";
import { useCallback, useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { useToast } from "@/hooks/use-toast";
import { formatCOP, formatNumero } from "@/lib/formato";
import {
  UtensilsCrossed, RefreshCw, CheckCircle, Package, FileDown, MoreHorizontal,
} from "lucide-react";
import {
  getOrdenMenaje,
  generateOrdenMenaje,
  regenerateOrdenMenaje,
  reintentarReservaMenaje,
  saveReservaItems,
  setReservaEstado,
} from "@/integrations/supabase/apiMenaje";
import { generateOrdenMenajePDF } from "@/lib/orden-menaje-pdf";
import { TrasladosPanel } from "@/components/Eventos/TrasladosPanel";
import type { MenajeReserva, OrdenMenajeItem } from "@/types/menaje";

type Props = {
  eventoId: string;
  fechaEvento: string;
  eventoInfo?: {
    nombre_evento: string;
    fecha_evento: string;
    ubicacion: string;
    comercial_encargado?: string | null;
  };
  onChanged?: () => void;
};

export default function MenajePanel({ eventoId, fechaEvento, eventoInfo, onChanged }: Props) {
  const { toast } = useToast();
  const [reserva, setReserva] = useState<MenajeReserva | null>(null);
  const [items, setItems] = useState<OrdenMenajeItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [generating, setGenerating] = useState(false);
  const [saving, setSaving] = useState(false);
  const [downloadingPdf, setDownloadingPdf] = useState(false);

  const loadOrden = useCallback(async (silencioso = false) => {
    if (!silencioso) setLoading(true);
    try {
      const result = await getOrdenMenaje(eventoId, fechaEvento);
      if (result) {
        setReserva(result.reserva);
        setItems(result.items);
      } else {
        setReserva(null);
        setItems([]);
      }
    } catch (err) {
      toast({ title: "Error", description: (err as Error)?.message, variant: "destructive" });
    } finally {
      setLoading(false);
    }
  }, [eventoId, fechaEvento, toast]);

  useEffect(() => {
    loadOrden();
  }, [loadOrden]);

  const handleGenerate = async () => {
    setGenerating(true);
    try {
      const result = await generateOrdenMenaje(eventoId, fechaEvento);
      setReserva(result.reserva);
      setItems(result.items);
      toast({ title: "Orden generada", description: "La orden de menaje fue creada desde el requerimiento." });
      onChanged?.();
    } catch (err) {
      toast({ title: "Error", description: mensajeError(err), variant: "destructive" });
    } finally {
      setGenerating(false);
    }
  };

  const handleRegenerate = async () => {
    setGenerating(true);
    try {
      const result = await regenerateOrdenMenaje(eventoId, fechaEvento);
      setReserva(result.reserva);
      setItems(result.items);
      toast({ title: "Orden regenerada" });
      onChanged?.();
    } catch (err) {
      toast({ title: "Error", description: mensajeError(err), variant: "destructive" });
    } finally {
      setGenerating(false);
    }
  };

  const handleReintentar = async () => {
    setGenerating(true);
    try {
      const faltan = await reintentarReservaMenaje(eventoId);
      await loadOrden(true);
      toast(
        (faltan ?? []).length === 0
          ? { title: "Reserva completa", description: "Ya está reservado todo lo cotizado." }
          : { title: "Sigue faltando menaje", description: `${faltan.length} ${faltan.length === 1 ? "artículo" : "artículos"} sin completar.` }
      );
      onChanged?.();
    } catch (err) {
      toast({ title: "Error", description: mensajeError(err), variant: "destructive" });
    } finally {
      setGenerating(false);
    }
  };

  const handleItemUpdate = (menaje_id: string, field: "cantidad_reservar" | "precio_alquiler", value: number) => {
    setItems((prev) =>
      prev.map((i) => {
        if (i.menaje_id !== menaje_id) return i;
        if (field === "cantidad_reservar") {
          const clamped = Math.max(0, Math.min(value, i.disponible));
          if (value > i.disponible) {
            toast({
              title: "Stock insuficiente",
              description: `${i.nombre}: solo hay ${i.disponible} disponibles.`,
              variant: "destructive",
            });
          }
          return { ...i, cantidad_reservar: clamped };
        }
        return { ...i, [field]: Math.max(0, value) };
      })
    );
  };

  const handleSave = async () => {
    if (!reserva) return;
    setSaving(true);
    try {
      await saveReservaItems(
        reserva.id,
        items.filter((i) => i.cantidad_reservar > 0).map((i) => ({ menaje_id: i.menaje_id, cantidad: i.cantidad_reservar }))
      );
      toast({ title: "Reserva guardada" });
    } catch (err) {
      toast({ title: "Error", description: mensajeError(err), variant: "destructive" });
    } finally {
      setSaving(false);
    }
  };

  const handleConfirmar = async () => {
    if (!reserva) return;
    const insuficientes = items.filter((i) => i.cantidad_reservar < i.cantidad_requerida);
    if (insuficientes.length > 0) {
      const resumen = insuficientes
        .map((i) => `${i.nombre}: ${i.cantidad_reservar}/${i.cantidad_requerida}`)
        .join("\n");
      const ok = await confirmar({
        title: `Hay ${insuficientes.length} ${insuficientes.length === 1 ? "artículo" : "artículos"} por debajo de lo cotizado`,
        description: `${resumen}\n\nEl evento saldrá con menos menaje del que se le cobró al cliente.`,
        confirmText: "Confirmar de todos modos",
      });
      if (!ok) return;
    }
    setSaving(true);
    try {
      await saveReservaItems(
        reserva.id,
        items.filter((i) => i.cantidad_reservar > 0).map((i) => ({ menaje_id: i.menaje_id, cantidad: i.cantidad_reservar }))
      );
      await setReservaEstado(reserva.id, "confirmado");
      setReserva({ ...reserva, estado: "confirmado" });
      toast({ title: "Orden confirmada", description: "El menaje quedó reservado y visible en el calendario de Bodega." });
      onChanged?.();
    } catch (err) {
      toast({ title: "Error", description: mensajeError(err), variant: "destructive" });
    } finally {
      setSaving(false);
    }
  };

  const handleCancelar = async () => {
    if (!reserva) return;
    const ok = await confirmar({
      title: "¿Cancelar la orden de menaje?",
      description: "El menaje reservado se libera y otros eventos pueden tomarlo.",
      confirmText: "Cancelar la orden",
      cancelText: "Volver",
      destructive: true,
    });
    if (!ok) return;
    try {
      await setReservaEstado(reserva.id, "cancelado");
      setReserva(null);
      setItems([]);
      toast({ title: "Orden cancelada" });
      onChanged?.();
    } catch (err) {
      toast({ title: "Error", description: mensajeError(err), variant: "destructive" });
    }
  };

  const handleDownloadPDF = async () => {
    if (!eventoInfo) return;
    setDownloadingPdf(true);
    try {
      await generateOrdenMenajePDF({ items, evento: eventoInfo });
      toast({ title: "PDF generado" });
    } catch (err) {
      toast({ title: "Error al generar PDF", description: mensajeError(err), variant: "destructive" });
    } finally {
      setDownloadingPdf(false);
    }
  };

  const estadoBadge = (estado: string) => {
    const tono: Record<string, string> = {
      borrador: "bg-muted-foreground/50",
      confirmado: "bg-primary",
      devuelto: "bg-primary",
    };
    return (
      <span className="inline-flex items-center gap-1.5 text-[13px] text-muted-foreground">
        <span className={`h-1.5 w-1.5 rounded-full ${tono[estado] ?? tono.borrador}`} aria-hidden />
        {estado.charAt(0).toUpperCase() + estado.slice(1)}
      </span>
    );
  };

  const totalCalculado = items.reduce((a, i) => a + i.cantidad_reservar * i.precio_alquiler, 0);

  if (loading) {
    return <p className="py-10 text-center text-[13px] text-muted-foreground">Cargando menaje…</p>;
  }

  if (!reserva) {
    return (
      <div className="flex flex-col items-center justify-center py-14 text-center">
        <UtensilsCrossed className="mx-auto mb-3 h-5 w-5 text-muted-foreground" strokeWidth={1.5} />
        <p className="text-[15px] font-semibold text-foreground">Sin orden de menaje</p>
        <p className="mb-4 mt-0.5 max-w-xs text-[13px] text-muted-foreground">
          Se reserva sola cuando el evento se confirma. También puedes generarla ahora desde el requerimiento del evento.
        </p>
        <Button onClick={handleGenerate} disabled={generating} size="sm">
          <UtensilsCrossed className="mr-1.5 h-4 w-4" />
          {generating ? "Generando..." : "Generar Orden de Menaje"}
        </Button>
      </div>
    );
  }

  const esBorrador = reserva.estado === "borrador";
  const puedePdf = items.length > 0 && !!eventoInfo;

  return (
    <section className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <div className="flex items-center gap-3">
            <h2 className="text-[15px] font-semibold text-foreground">Reserva de menaje</h2>
            {estadoBadge(reserva.estado)}
          </div>
          <p className="text-[13px] text-muted-foreground">Items reservados, ajustes y orden para bodega.</p>
        </div>

        <div className="flex items-center gap-2">
          {esBorrador && (
            <>
              <Button variant="outline" size="sm" onClick={handleSave} disabled={saving}>
                {saving ? "Guardando..." : "Guardar"}
              </Button>
              <Button size="sm" onClick={handleConfirmar} disabled={saving}>
                <CheckCircle className="mr-1.5 h-3.5 w-3.5" />
                Confirmar
              </Button>
            </>
          )}
          {!esBorrador && puedePdf && (
            <Button variant="outline" size="sm" onClick={handleDownloadPDF} disabled={downloadingPdf}>
              <FileDown className="mr-1.5 h-3.5 w-3.5" />
              {downloadingPdf ? "Generando..." : "Descargar PDF"}
            </Button>
          )}
          {esBorrador && (
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button variant="ghost" size="sm" className="h-9 w-9 p-0" aria-label="Más acciones">
                  <MoreHorizontal className="h-4 w-4" />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end">
                <DropdownMenuItem onClick={handleRegenerate} disabled={generating}>
                  <RefreshCw className={`mr-2 h-3.5 w-3.5 ${generating ? "animate-spin" : ""}`} />
                  Regenerar
                </DropdownMenuItem>
                {puedePdf && (
                  <DropdownMenuItem onClick={handleDownloadPDF} disabled={downloadingPdf}>
                    <FileDown className="mr-2 h-3.5 w-3.5" />
                    {downloadingPdf ? "Generando..." : "Descargar PDF"}
                  </DropdownMenuItem>
                )}
                <DropdownMenuSeparator />
                <DropdownMenuItem onClick={handleCancelar} className="text-destructive focus:text-destructive">
                  Cancelar
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          )}
        </div>
      </div>

      {(reserva.faltantes ?? []).length > 0 && (
        <div role="alert" className="space-y-2 rounded-md border border-destructive/40 bg-destructive/5 p-3 text-[13px]">
          <p className="font-medium text-foreground">La reserva quedó incompleta: no alcanza el menaje para estas fechas.</p>
          <ul className="space-y-0.5 text-muted-foreground">
            {(reserva.faltantes ?? []).map((f) => (
              <li key={f.menaje_id}>
                {f.nombre}: reservados {formatNumero(f.reservado)} de {formatNumero(f.requerido)} (faltan{" "}
                {formatNumero(f.requerido - f.reservado)})
              </li>
            ))}
          </ul>
          <p className="text-muted-foreground">
            Consigue lo que falta (traslado desde otro evento o subalquiler) o habla con el cliente. Bodega y el comercial recibieron el aviso.
          </p>
          <Button variant="outline" size="sm" onClick={handleReintentar} disabled={generating}>
            <RefreshCw className={`mr-1.5 h-3.5 w-3.5 ${generating ? "animate-spin" : ""}`} />
            Volver a intentar con lo que haya libre
          </Button>
        </div>
      )}

      {/* Table */}
      {items.length === 0 ? (
        <p className="flex items-center gap-2 py-4 text-[13px] text-muted-foreground">
          <Package className="h-4 w-4" strokeWidth={1.75} />
          No se generaron items (sin menaje en el requerimiento)
        </p>
      ) : (
        <Table>
          <TableHeader>
            <TableRow className="border-border hover:bg-transparent">
              <TableHead className="h-9 text-[12px] font-medium text-muted-foreground">Item</TableHead>
              <TableHead className="hidden h-9 text-[12px] font-medium text-muted-foreground sm:table-cell">Unidad</TableHead>
              <TableHead className="h-9 text-right text-[12px] font-medium text-muted-foreground">Requerido</TableHead>
              <TableHead className="h-9 text-right text-[12px] font-medium text-muted-foreground">Disponible</TableHead>
              <TableHead className="h-9 text-right text-[12px] font-medium text-muted-foreground">A reservar</TableHead>
              <TableHead className="hidden h-9 text-right text-[12px] font-medium text-muted-foreground md:table-cell">Precio alq.</TableHead>
              <TableHead className="h-9 text-right text-[12px] font-medium text-muted-foreground">Subtotal</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {items.map((item) => {
              const subtotal = item.cantidad_reservar * item.precio_alquiler;
              const insuficiente = item.disponible < item.cantidad_requerida;
              return (
                <TableRow key={item.menaje_id} className="border-border">
                  <TableCell className="py-2.5 text-[13.5px] font-medium text-foreground">{item.nombre}</TableCell>
                  <TableCell className="hidden py-2.5 text-[13px] text-muted-foreground sm:table-cell">{item.unidad}</TableCell>
                  <TableCell className="py-2.5 text-right tabular-nums text-muted-foreground">
                    {formatNumero(item.cantidad_requerida)}
                  </TableCell>
                  <TableCell className={`py-2.5 text-right tabular-nums ${insuficiente ? "font-medium text-destructive" : "text-muted-foreground"}`}>
                    {formatNumero(item.disponible)}
                  </TableCell>
                  <TableCell className="py-2 text-right">
                    {esBorrador ? (
                      <Input
                        type="number"
                        min={0}
                        step={1}
                        className="ml-auto h-8 w-20 text-right tabular-nums"
                        value={item.cantidad_reservar}
                        onChange={(e) => handleItemUpdate(item.menaje_id, "cantidad_reservar", Number(e.target.value))}
                      />
                    ) : (
                      <span className="tabular-nums text-foreground">{formatNumero(item.cantidad_reservar)}</span>
                    )}
                  </TableCell>
                  <TableCell className="hidden py-2.5 text-right tabular-nums text-muted-foreground md:table-cell">
                    {formatCOP(item.precio_alquiler)}
                  </TableCell>
                  <TableCell className="py-2.5 text-right font-medium tabular-nums text-foreground">
                    {formatCOP(subtotal)}
                  </TableCell>
                </TableRow>
              );
            })}
          </TableBody>
        </Table>
      )}

      {/* Total */}
      {items.length > 0 && (
        <div className="flex items-baseline justify-between border-t border-border pt-4">
          <span className="text-[13px] font-medium text-foreground">Total estimado alquiler</span>
          <span className="text-[17px] font-semibold tabular-nums text-foreground">{formatCOP(totalCalculado)}</span>
        </div>
      )}

      {/* Read-only status indicators for non-borrador states */}
      {reserva.estado === "confirmado" && (
        <p className="flex items-center gap-2 text-[13px] text-muted-foreground">
          <CheckCircle className="h-4 w-4 text-primary" strokeWidth={1.75} /> Orden confirmada — pendiente despacho desde Bodega
        </p>
      )}
      {reserva.estado === "devuelto" && (
        <p className="flex items-center gap-2 text-[13px] text-muted-foreground">
          <Package className="h-4 w-4 text-primary" strokeWidth={1.75} /> Menaje devuelto
        </p>
      )}

      {reserva.estado !== "devuelto" && (
        <TrasladosPanel
          eventoId={eventoId}
          faltan={Object.fromEntries(items.map((i) => [i.menaje_id, Math.max(0, i.cantidad_requerida - i.disponible)]))}
          onCambio={() => loadOrden(true)}
        />
      )}
    </section>
  );
}

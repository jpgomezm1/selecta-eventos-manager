import { useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { AlertTriangle, FileUp, Loader2, Sparkles } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { registrarRecepcion, subirFacturaCompra, type PedidoCompra } from "@/integrations/supabase/apiCompras";
import { parsearFacturaDian, normalizarNit } from "../../../supabase/functions/_shared/facturaDian";
import { scanInvoice } from "@/services/invoiceScanner";
import { mensajeError } from "@/lib/errores";
import { formatCOP, formatNumero } from "@/lib/formato";
import { factorUnidad } from "@/lib/pedidoCompra";

interface Fila {
  pedido_item_id: string;
  insumo: string;
  unidad: string | null;
  pendiente: number;
  cantidad: string;
  costo: string;
  estimadoUnitario: number;
}

const hoyISO = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
};
const aNumero = (s: string) => Number(s.replace(/\./g, "").replace(",", ".")) || 0;
const redondear = (n: number) => String(Math.round(n * 1000) / 1000).replace(".", ",");

/**
 * Recepción contra el pedido (F2.2.6): cantidad recibida y costo real por insumo.
 * La factura XML DIAN llena número, fecha y total (y compara el NIT); una foto o
 * PDF se puede leer con IA para prellenar cantidades y costos.
 */
export function RecepcionDialog({ pedido, onClose }: { pedido: PedidoCompra; onClose: () => void }) {
  const qc = useQueryClient();
  const [filas, setFilas] = useState<Fila[]>(() =>
    pedido.items
      .map((i) => {
        const pendiente = Math.max(0, i.cantidad_pedida - (i.cantidad_recibida ?? 0));
        const unit = i.cantidad_pedida > 0 ? i.costo_estimado / i.cantidad_pedida : 0;
        return {
          pedido_item_id: i.id,
          insumo: i.insumo,
          unidad: i.unidad,
          pendiente,
          cantidad: pendiente > 0 ? redondear(pendiente) : "",
          costo: pendiente > 0 ? String(Math.round(pendiente * unit)) : "",
          estimadoUnitario: unit,
        };
      })
      .filter((f) => f.pendiente > 0)
  );
  const [fecha, setFecha] = useState(hoyISO());
  const [numero, setNumero] = useState("");
  const [totalFactura, setTotalFactura] = useState("");
  const [notas, setNotas] = useState("");
  const [archivo, setArchivo] = useState<File | null>(null);
  const [avisoNit, setAvisoNit] = useState<string | null>(null);
  const [actualizarCostos, setActualizarCostos] = useState(false);

  const set = (id: string, k: "cantidad" | "costo", v: string) => setFilas((fs) => fs.map((f) => (f.pedido_item_id === id ? { ...f, [k]: v } : f)));

  const elegirArchivo = async (f: File | null) => {
    setArchivo(f);
    setAvisoNit(null);
    if (!f) return;
    if (f.name.toLowerCase().endsWith(".xml") || f.type.includes("xml")) {
      try {
        const x = parsearFacturaDian(await f.text());
        if (x.numero) setNumero(x.numero);
        if (x.fecha) setFecha(x.fecha);
        if (x.total != null) setTotalFactura(String(Math.round(x.total)));
        if (pedido.nit && x.emisorNit && normalizarNit(pedido.nit) !== normalizarNit(x.emisorNit)) {
          setAvisoNit(`La factura es de NIT ${x.emisorNit} (${x.emisorNombre ?? "otro emisor"}), no de ${pedido.proveedor} (NIT ${pedido.nit}).`);
        }
        toast.success("Datos de la factura cargados desde el XML");
      } catch {
        toast.error("No se pudo leer el XML como factura DIAN");
      }
    }
  };

  const leerIA = useMutation({
    mutationFn: async () => {
      if (!archivo) throw new Error("Primero adjunta la factura");
      const catalogo = pedido.items.map((i) => ({ id: i.ingrediente_id, nombre: i.insumo, unidad: i.unidad ?? "und", costo_por_unidad: 0, proveedor: null }));
      return scanInvoice(archivo, catalogo);
    },
    onSuccess: (r) => {
      if (r.numero_factura) setNumero(r.numero_factura);
      if (r.fecha) setFecha(r.fecha);
      if (r.total_factura != null) setTotalFactura(String(Math.round(r.total_factura)));
      let n = 0;
      setFilas((fs) =>
        fs.map((f) => {
          const item = pedido.items.find((i) => i.id === f.pedido_item_id);
          const m = r.items.find((x) => x.ingrediente_id === item?.ingrediente_id);
          if (!m) return f;
          const factor = factorUnidad(m.unidad, f.unidad);
          n += 1;
          return {
            ...f,
            cantidad: factor != null ? redondear(m.cantidad * factor) : f.cantidad,
            costo: String(Math.round(m.costo_total)),
          };
        })
      );
      toast.success(n ? `${n} insumos leídos de la factura: revísalos` : "La IA no encontró insumos de este pedido en la factura");
    },
    onError: (e) => toast.error("No se pudo leer la factura", { description: mensajeError(e) }),
  });

  const guardar = useMutation({
    mutationFn: async () => {
      const items = filas
        .map((f) => ({ pedido_item_id: f.pedido_item_id, cantidad: aNumero(f.cantidad), costo_total: aNumero(f.costo) }))
        .filter((i) => i.cantidad > 0);
      if (items.length === 0) throw new Error("Escribe la cantidad recibida de al menos un insumo.");
      const path = archivo ? await subirFacturaCompra(pedido.id, archivo) : null;
      return registrarRecepcion({
        pedidoId: pedido.id,
        fecha,
        numeroFactura: numero,
        totalFactura: totalFactura ? aNumero(totalFactura) : null,
        facturaPath: path,
        items,
        actualizarCostos,
        notas,
      });
    },
    onSuccess: () => {
      toast.success("Recepción registrada: entró al inventario");
      ["pedidos-compra", "bandeja-compras", "ingredientes-stock", "stock-comprometido"].forEach((k) => qc.invalidateQueries({ queryKey: [k] }));
      onClose();
    },
    onError: (e) => toast.error("No se pudo registrar", { description: mensajeError(e) }),
  });

  const sumaReal = filas.reduce((s, f) => s + (aNumero(f.cantidad) > 0 ? aNumero(f.costo) : 0), 0);
  const total = totalFactura ? aNumero(totalFactura) : null;
  const esImagen = archivo && !archivo.name.toLowerCase().endsWith(".xml");

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-h-[90vh] max-w-2xl overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Recibir {pedido.numero} · {pedido.proveedor}</DialogTitle>
        </DialogHeader>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
          <div className="space-y-1">
            <Label htmlFor="rc-fecha" className="text-xs">Fecha</Label>
            <Input id="rc-fecha" type="date" value={fecha} onChange={(e) => setFecha(e.target.value)} />
          </div>
          <div className="space-y-1">
            <Label htmlFor="rc-num" className="text-xs">N.º de factura</Label>
            <Input id="rc-num" value={numero} onChange={(e) => setNumero(e.target.value)} />
          </div>
          <div className="space-y-1">
            <Label htmlFor="rc-total" className="text-xs">Total de la factura</Label>
            <Input id="rc-total" inputMode="numeric" value={totalFactura} onChange={(e) => setTotalFactura(e.target.value)} />
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <label className="inline-flex cursor-pointer items-center gap-2 rounded-md border border-input px-3 py-2 text-sm hover:bg-muted/40">
            <FileUp className="h-4 w-4" />
            {archivo ? archivo.name : "Adjuntar factura (foto, PDF o XML)"}
            <input type="file" accept="image/*,application/pdf,.xml,text/xml,application/xml" className="hidden" onChange={(e) => elegirArchivo(e.target.files?.[0] ?? null)} />
          </label>
          {esImagen && (
            <Button size="sm" variant="outline" disabled={leerIA.isPending} onClick={() => leerIA.mutate()}>
              {leerIA.isPending ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Sparkles className="mr-2 h-4 w-4" />}Leer con IA
            </Button>
          )}
        </div>
        {avisoNit && <p className="flex items-center gap-1 text-xs text-warning"><AlertTriangle className="h-3 w-3" />{avisoNit}</p>}

        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="text-left text-xs text-muted-foreground">
                <th className="py-1 font-medium">Insumo</th>
                <th className="py-1 text-right font-medium">Pendiente</th>
                <th className="py-1 font-medium">Llegó</th>
                <th className="py-1 font-medium">Costo real (total)</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {filas.map((f) => {
                const cant = aNumero(f.cantidad);
                const unit = cant > 0 ? aNumero(f.costo) / cant : 0;
                const desvio = f.estimadoUnitario > 0 && cant > 0 ? unit / f.estimadoUnitario - 1 : 0;
                return (
                  <tr key={f.pedido_item_id}>
                    <td className="py-2 pr-2">{f.insumo}</td>
                    <td className="py-2 pr-2 text-right tabular-nums text-muted-foreground">{formatNumero(f.pendiente)} {f.unidad}</td>
                    <td className="py-2 pr-2">
                      <span className="inline-flex items-center gap-1">
                        <Input className="h-8 w-24 text-right" inputMode="decimal" value={f.cantidad} aria-label={`Cantidad recibida de ${f.insumo}`} onChange={(e) => set(f.pedido_item_id, "cantidad", e.target.value)} />
                        <span className="text-xs text-muted-foreground">{f.unidad}</span>
                      </span>
                    </td>
                    <td className="py-2">
                      <Input className="h-8 w-32 text-right" inputMode="numeric" value={f.costo} aria-label={`Costo real de ${f.insumo}`} onChange={(e) => set(f.pedido_item_id, "costo", e.target.value)} />
                      {Math.abs(desvio) >= 0.15 && (
                        <span className={desvio > 0 ? "block text-xs text-warning" : "block text-xs text-muted-foreground"}>
                          {desvio > 0 ? "+" : ""}{Math.round(desvio * 100)}% vs. estimado
                        </span>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        <p className="text-sm">
          Suma de lo recibido: <span className="font-medium tabular-nums">{formatCOP(sumaReal)}</span>
          {total != null && Math.abs(total - sumaReal) > 1 && (
            <span className="text-xs text-muted-foreground"> · la factura dice {formatCOP(total)} (diferencia {formatCOP(total - sumaReal)}: IVA, fletes u otros)</span>
          )}
        </p>
        <div className="flex items-center gap-2">
          <Switch id="rc-costos" checked={actualizarCostos} onCheckedChange={setActualizarCostos} />
          <Label htmlFor="rc-costos" className="text-sm">Actualizar el costo por unidad del catálogo con este precio real</Label>
        </div>
        <Textarea rows={2} placeholder="Notas (opcional): faltantes, calidad, cambios…" value={notas} onChange={(e) => setNotas(e.target.value)} />
        <DialogFooter>
          <Button variant="ghost" onClick={onClose}>Cancelar</Button>
          <Button disabled={guardar.isPending} onClick={() => guardar.mutate()}>
            {guardar.isPending && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}Registrar recepción
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

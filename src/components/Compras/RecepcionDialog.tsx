import { useState } from "react";
import { CampoFecha } from "@/components/Forms/CampoFecha";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { AlertTriangle, Camera, CheckCheck, FileUp, Loader2, Mail, Sparkles } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { facturasCorreoPedido, registrarRecepcion, subirFacturaCompra, type FacturaCorreo, type PedidoCompra } from "@/integrations/supabase/apiCompras";
import { parsearFacturaDian, normalizarNit } from "../../../supabase/functions/_shared/facturaDian";
import { scanInvoice } from "@/services/invoiceScanner";
import { mensajeError } from "@/lib/errores";
import { formatCOP, formatFecha, formatNumero } from "@/lib/formato";
import { cruzarFactura, itemsDesdeCorreo, notaExtras, type EstadoRenglon, type ItemFactura } from "@/lib/recepcionFactura";
import { cn } from "@/lib/utils";
import { useCan } from "@/hooks/useCan";
import { getIngredientesCatalogo } from "@/integrations/supabase/apiCotizador";

interface Fila {
  pedido_item_id: string;
  insumo: string;
  unidad: string | null;
  pendiente: number;
  cantidad: string;
  costo: string;
  estimadoUnitario: number;
  ingrediente_id: string;
  estado: EstadoRenglon;
  comoViene: string | null;
  /** Insumo que llegó en lugar del pedido (sustituto); vacío = el mismo. */
  sustituto: string;
}

const ESTADO_RENGLON: Record<EstadoRenglon, { texto: string; clase: string } | null> = {
  coincide: { texto: "✓ Coincide con el pedido", clase: "text-success" },
  distinta: { texto: "⚠ Llegó otra cantidad", clase: "text-warning" },
  unidad: { texto: "⚠ Revisa la cantidad: la factura usa otra unidad", clase: "text-warning" },
  no_viene: { texto: "✗ No viene en la factura", clase: "text-destructive" },
  sin_leer: null,
};

const hoyISO = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
};
const aNumero = (s: string) => Number(s.replace(/\./g, "").replace(",", ".")) || 0;
const redondear = (n: number) => String(Math.round(n * 1000) / 1000).replace(".", ",");

/**
 * Recepción contra el pedido (F2.2.6): cantidad recibida y costo real por insumo.
 * La hace la bodega de alimentos o compras (2026-12-05). Con la foto o el PDF de la factura la IA la lee
 * sola y cruza cada renglón con el pedido; la persona valida cantidades y precios.
 * Si la factura electrónica ya llegó al Gmail de compras, se elige y llena todo sin foto ni IA
 * (las líneas ya vienen asociadas a su insumo); la recepción y la factura quedan en una sola cuenta por pagar.
 * Nada entra como "llegó" sin factura o sin que la persona lo escriba. El XML DIAN llena
 * número, fecha y total (y compara el NIT).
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
          ingrediente_id: i.ingrediente_id,
          insumo: i.insumo,
          unidad: i.unidad,
          pendiente,
          cantidad: "",
          costo: "",
          estimadoUnitario: unit,
          estado: "sin_leer" as EstadoRenglon,
          comoViene: null,
          sustituto: "",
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
  const can = useCan();
  // El costo del catálogo lo decide compras; la bodega de alimentos solo registra lo que llegó.
  const puedeTocarCatalogo = can(["admin", "compras"]);
  const [actualizarCostos, setActualizarCostos] = useState(false);
  const [extras, setExtras] = useState<ItemFactura[]>([]);
  const [leida, setLeida] = useState(false);
  const [delCorreo, setDelCorreo] = useState<FacturaCorreo | null>(null);
  const correo = useQuery({ queryKey: ["facturas-correo-pedido", pedido.id], queryFn: () => facturasCorreoPedido(pedido.id) });

  const catalogo = useQuery({ queryKey: ["ingredientes-catalogo"], queryFn: getIngredientesCatalogo, staleTime: 5 * 60_000 });
  const unidadDe = (id: string) => catalogo.data?.find((i) => i.id === id)?.unidad ?? null;
  const set = (id: string, k: "cantidad" | "costo" | "sustituto", v: string) => setFilas((fs) => fs.map((f) => (f.pedido_item_id === id ? { ...f, [k]: v } : f)));

  const elegirArchivo = async (f: File | null) => {
    setArchivo(f);
    setAvisoNit(null);
    if (f) setDelCorreo(null);
    if (!f) return;
    const esXml = f.name.toLowerCase().endsWith(".xml") || f.type.includes("xml");
    // Foto o PDF: la IA la lee de una vez; la persona solo valida.
    if (!esXml) leerIA.mutate(f);
    if (esXml) {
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

  /** Aplica el resultado del cruce a las filas (lo usan la IA y la factura del correo). */
  const aplicarCruce = (items: ItemFactura[]) => {
    const cruce = cruzarFactura(
      filas.map((f) => ({ ingrediente_id: f.ingrediente_id, unidad: f.unidad, pendiente: f.pendiente })),
      items
    );
    setFilas((fs) =>
      fs.map((f) => {
        const c = cruce.renglones.get(f.ingrediente_id);
        if (!c) return f;
        return {
          ...f,
          estado: c.estado,
          comoViene: c.comoViene,
          cantidad: c.cantidad != null ? redondear(c.cantidad) : c.estado === "no_viene" ? "" : f.cantidad,
          costo: c.costo != null ? String(Math.round(c.costo)) : f.costo,
        };
      })
    );
    setExtras(cruce.extras);
    setLeida(true);
    return [...cruce.renglones.values()].filter((c) => c.estado !== "no_viene").length;
  };

  const usarCorreo = (fc: FacturaCorreo) => {
    setDelCorreo(fc);
    setArchivo(null);
    setAvisoNit(null);
    if (fc.numero) setNumero(fc.numero);
    if (fc.fecha) setFecha(fc.fecha);
    if (fc.total != null) setTotalFactura(String(Math.round(fc.total)));
    const unidades = new Map(filas.map((f) => [f.ingrediente_id, f.unidad]));
    const encontrados = aplicarCruce(itemsDesdeCorreo(fc.lineas, (id) => (unidades.has(id) ? unidades.get(id) : undefined)));
    toast.success(
      encontrados ? `Factura ${fc.numero}: ${encontrados} de ${filas.length} insumos llenos. Revisa contra lo que llegó y confirma.` : `La factura ${fc.numero} no trae insumos de este pedido`
    );
  };

  const leerIA = useMutation({
    mutationFn: async (f: File) => {
      const catalogo = pedido.items.map((i) => ({ id: i.ingrediente_id, nombre: i.insumo, unidad: i.unidad ?? "und", costo_por_unidad: 0, proveedor: null }));
      return scanInvoice(f, catalogo);
    },
    onSuccess: (r) => {
      if (r.numero_factura) setNumero(r.numero_factura);
      if (r.fecha) setFecha(r.fecha);
      if (r.total_factura != null) setTotalFactura(String(Math.round(r.total_factura)));
      const encontrados = aplicarCruce(r.items);
      toast.success(
        encontrados ? `Factura leída: ${encontrados} de ${filas.length} insumos. Revisa y confirma.` : "La IA no encontró insumos de este pedido en la factura"
      );
    },
    onError: (e) => toast.error("No se pudo leer la factura", { description: mensajeError(e) }),
  });

  /** Sin factura (o si llegó completo): llena lo que falta con lo pedido, explícitamente. */
  const llegoTodo = () =>
    setFilas((fs) =>
      fs.map((f) =>
        f.cantidad.trim()
          ? f
          : { ...f, cantidad: redondear(f.pendiente), costo: f.costo.trim() ? f.costo : String(Math.round(f.pendiente * f.estimadoUnitario)) }
      )
    );

  const guardar = useMutation({
    mutationFn: async () => {
      const items = filas
        .map((f) => ({
          pedido_item_id: f.pedido_item_id,
          cantidad: aNumero(f.cantidad),
          costo_total: aNumero(f.costo),
          ...(f.sustituto ? { ingrediente_id: f.sustituto } : {}),
        }))
        .filter((i) => i.cantidad > 0);
      if (items.length === 0) throw new Error("Escribe la cantidad recibida de al menos un insumo.");
      const path = archivo ? await subirFacturaCompra(pedido.id, archivo) : delCorreo?.archivo ?? null;
      return registrarRecepcion({
        pedidoId: pedido.id,
        fecha,
        numeroFactura: numero,
        totalFactura: totalFactura ? aNumero(totalFactura) : null,
        facturaPath: path,
        items,
        actualizarCostos: puedeTocarCatalogo && actualizarCostos,
        notas: [notas.trim(), notaExtras(extras)].filter(Boolean).join("\n"),
      });
    },
    onSuccess: () => {
      toast.success("Recepción registrada: entró al inventario");
      ["pedidos-compra", "facturas-correo-pedido", "facturas-compra", "cuentas-por-pagar", "bandeja-compras", "ingredientes-stock", "stock-comprometido", "seguimiento-compras", "inventario-movimientos"].forEach((k) => qc.invalidateQueries({ queryKey: [k] }));
      onClose();
    },
    onError: (e) => toast.error("No se pudo registrar", { description: mensajeError(e) }),
  });

  const sumaReal = filas.reduce((s, f) => s + (aNumero(f.cantidad) > 0 ? aNumero(f.costo) : 0), 0);
  const total = totalFactura ? aNumero(totalFactura) : null;
  const esImagen = archivo && !archivo.name.toLowerCase().endsWith(".xml");
  const conCantidad = filas.filter((f) => aNumero(f.cantidad) > 0).length;
  const vacias = filas.length - conCantidad;

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-h-[90vh] max-w-2xl overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Recibir {pedido.numero} · {pedido.proveedor}</DialogTitle>
        </DialogHeader>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
          <div className="space-y-1">
            <Label htmlFor="rc-fecha" className="text-xs">Fecha</Label>
            <CampoFecha id="rc-fecha" value={fecha} onChange={(v) => setFecha(v)} />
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

        {(correo.data?.length ?? 0) > 0 && (
          <div className="space-y-2 rounded-md border border-primary/30 bg-primary/5 p-3">
            <p className="flex items-center gap-2 text-sm font-medium">
              <Mail className="h-4 w-4" />La factura ya llegó al correo: elígela y no hay que tomar foto
            </p>
            <div className="flex flex-wrap gap-2">
              {correo.data!.map((fc) => (
                <Button key={fc.id} size="sm" variant={delCorreo?.id === fc.id ? "default" : "outline"} className="h-auto min-h-[44px] flex-col items-start py-1.5" onClick={() => usarCorreo(fc)}>
                  <span>{fc.numero} · {formatCOP(fc.total ?? 0)}</span>
                  <span className="text-[11px] font-normal opacity-80">
                    {fc.fecha ? formatFecha(fc.fecha) : "—"} · {fc.coinciden > 0 ? `trae ${fc.coinciden} de ${filas.length} insumos` : "no trae insumos del pedido"}
                  </span>
                </Button>
              ))}
            </div>
            <p className="text-xs text-muted-foreground">Si no es ninguna, toma la foto como siempre.</p>
          </div>
        )}

        <div className="flex flex-wrap items-center gap-2">
          <label className="inline-flex min-h-[44px] cursor-pointer items-center gap-2 rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground hover:bg-primary/90">
            <Camera className="h-4 w-4" />
            Tomar foto de la factura
            <input type="file" accept="image/*" capture="environment" className="hidden" onChange={(e) => elegirArchivo(e.target.files?.[0] ?? null)} />
          </label>
          <label className="inline-flex min-h-[44px] cursor-pointer items-center gap-2 rounded-md border border-input px-3 py-2 text-sm hover:bg-muted/40">
            <FileUp className="h-4 w-4" />
            {archivo ? archivo.name : "Subir archivo (foto, PDF o XML)"}
            <input type="file" accept="image/*,application/pdf,.xml,text/xml,application/xml" className="hidden" onChange={(e) => elegirArchivo(e.target.files?.[0] ?? null)} />
          </label>
          {esImagen && !leerIA.isPending && (
            <Button size="sm" variant="ghost" onClick={() => archivo && leerIA.mutate(archivo)}>
              <Sparkles className="mr-2 h-4 w-4" />{leida ? "Leer de nuevo" : "Leer con IA"}
            </Button>
          )}
        </div>
        {leerIA.isPending && (
          <p className="flex items-center gap-2 rounded-md bg-muted/50 px-3 py-2 text-sm">
            <Loader2 className="h-4 w-4 animate-spin" />Leyendo la factura y cruzándola con el pedido… (puede tardar hasta un minuto)
          </p>
        )}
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
                const desvio = !f.sustituto && f.estimadoUnitario > 0 && cant > 0 ? unit / f.estimadoUnitario - 1 : 0;
                return (
                  <tr key={f.pedido_item_id}>
                    <td className="py-2 pr-2">
                      {f.insumo}
                      {ESTADO_RENGLON[f.estado] && (
                        <span className={cn("block text-xs", ESTADO_RENGLON[f.estado]!.clase)}>{ESTADO_RENGLON[f.estado]!.texto}</span>
                      )}
                      {f.comoViene && <span className="block text-[11px] text-muted-foreground">Factura: {f.comoViene}</span>}
                      <select
                        className="mt-1 block h-7 max-w-[14rem] rounded-md border border-input bg-background px-1 text-[12px]"
                        aria-label={`Qué llegó en lugar de ${f.insumo}`}
                        value={f.sustituto}
                        onChange={(e) => set(f.pedido_item_id, "sustituto", e.target.value)}
                      >
                        <option value="">Llegó este insumo</option>
                        {(catalogo.data ?? [])
                          .filter((i) => i.id !== f.ingrediente_id)
                          .map((i) => (
                            <option key={i.id} value={i.id}>Llegó otro: {i.nombre}</option>
                          ))}
                      </select>
                      {f.sustituto && <span className="block text-[11px] text-muted-foreground">Cubre el renglón; el costo del evento queda en {f.insumo}.</span>}
                    </td>
                    <td className="py-2 pr-2 text-right tabular-nums text-muted-foreground">{formatNumero(f.pendiente)} {f.unidad}</td>
                    <td className="py-2 pr-2">
                      <span className="inline-flex items-center gap-1">
                        <Input className="h-8 w-24 text-right" inputMode="decimal" value={f.cantidad} aria-label={`Cantidad recibida de ${f.insumo}`} onChange={(e) => set(f.pedido_item_id, "cantidad", e.target.value)} />
                        <span className="text-xs text-muted-foreground">{f.sustituto ? unidadDe(f.sustituto) : f.unidad}</span>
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
        {extras.length > 0 && (
          <div className="rounded-md border border-warning/40 bg-warning/5 p-3 text-sm">
            <p className="font-medium">En la factura pero no en este pedido</p>
            <ul className="mt-1 space-y-0.5 text-xs text-muted-foreground">
              {extras.map((e, k) => (
                <li key={k}>{e.nombre_factura} · {formatNumero(e.cantidad)} {e.unidad} · {formatCOP(e.costo_total)}</li>
              ))}
            </ul>
            <p className="mt-1 text-xs text-muted-foreground">No entran al inventario con este pedido; quedan anotados en la recepción para que compras los revise.</p>
          </div>
        )}
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="text-xs text-muted-foreground">
            {vacias > 0 ? `${vacias} ${vacias === 1 ? "insumo queda" : "insumos quedan"} sin registrar (siguen pendientes por llegar).` : "Todos los insumos tienen cantidad."}
          </p>
          {vacias > 0 && (
            <Button size="sm" variant="outline" onClick={llegoTodo}>
              <CheckCheck className="mr-2 h-4 w-4" />Llegó todo lo que falta
            </Button>
          )}
        </div>
        <p className="text-sm">
          Suma de lo recibido: <span className="font-medium tabular-nums">{formatCOP(sumaReal)}</span>
          {total != null && Math.abs(total - sumaReal) > 1 && (
            <span className="text-xs text-muted-foreground"> · la factura dice {formatCOP(total)} (diferencia {formatCOP(total - sumaReal)}: IVA, fletes u otros)</span>
          )}
        </p>
        {puedeTocarCatalogo && (
        <div className="flex items-center gap-2">
          <Switch id="rc-costos" checked={actualizarCostos} onCheckedChange={setActualizarCostos} />
          <Label htmlFor="rc-costos" className="text-sm">Actualizar el costo por unidad del catálogo con este precio real</Label>
        </div>
        )}
        <Textarea rows={2} placeholder="Notas (opcional): faltantes, calidad, cambios…" value={notas} onChange={(e) => setNotas(e.target.value)} />
        <DialogFooter>
          <Button variant="ghost" onClick={onClose}>Cancelar</Button>
          <Button disabled={guardar.isPending || leerIA.isPending || conCantidad === 0} onClick={() => guardar.mutate()}>
            {guardar.isPending && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}Confirmar y cargar al inventario
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

import { useMemo, useState } from "react";
import { CampoFecha } from "@/components/Forms/CampoFecha";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { AlertTriangle, Camera, CheckCheck, CheckCircle2, ChevronsUpDown, FileUp, Loader2, Repeat, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Command, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList } from "@/components/ui/command";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { facturasCorreoPedido, registrarRecepcion, subirFacturaCompra, type FacturaCorreo, type PedidoCompra } from "@/integrations/supabase/apiCompras";
import { parsearFacturaDian, normalizarNit } from "../../../supabase/functions/_shared/facturaDian";
import { scanInvoice } from "@/services/invoiceScanner";
import { mensajeError } from "@/lib/errores";
import { formatCantidad, formatCOP, formatFecha } from "@/lib/formato";
import { cruzarFactura, itemsDesdeCorreo, mismoNumeroDocumento, notaExtras, type EstadoRenglon, type ItemFactura } from "@/lib/recepcionFactura";
import { cn } from "@/lib/utils";
import { useCan } from "@/hooks/useCan";
import { getIngredientesCatalogo } from "@/integrations/supabase/apiCotizador";

interface Fila {
  pedido_item_id: string;
  insumo: string;
  unidad: string | null;
  pendiente: number;
  cantidad: string;
  /** Costo total del renglón: del documento, de la factura del correo o, si no hay, el estimado del pedido. */
  costo: string;
  estimadoUnitario: number;
  ingrediente_id: string;
  estado: EstadoRenglon;
  comoViene: string | null;
  /** Insumo que llegó en lugar del pedido (sustituto); vacío = el mismo. */
  sustituto: string;
  /** QA2 #30 · cuánto trae cada unidad del proveedor, en la unidad del insumo (330 ml por botella). */
  porPaquete: number | null;
  etiquetaPaquete: string | null;
  paquetesTxt: string;
}

const ESTADO_RENGLON: Record<EstadoRenglon, { texto: string; clase: string } | null> = {
  coincide: { texto: "Coincide con el pedido", clase: "text-success" },
  distinta: { texto: "El documento trae otra cantidad", clase: "text-warning" },
  unidad: { texto: "Revisa la cantidad: el documento usa otra unidad", clase: "text-warning" },
  no_viene: { texto: "No viene en el documento", clase: "text-destructive" },
  sin_leer: null,
};

const hoyISO = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
};
const aNumero = (s: string) => Number(s.replace(/\./g, "").replace(",", ".")) || 0;
const redondear = (n: number) => String(Math.round(n * 1000) / 1000).replace(".", ",");

/** Recorrido #38 · sustituto con buscador; solo insumos que se compran (las preparaciones propias no llegan de un proveedor). */
function SelectorSustituto({
  fila,
  opciones,
  onChange,
}: {
  fila: Fila;
  opciones: { id: string; nombre: string; unidad: string }[];
  onChange: (id: string) => void;
}) {
  const [abierto, setAbierto] = useState(false);
  const elegido = opciones.find((o) => o.id === fila.sustituto);
  if (elegido) {
    return (
      <span className="mt-1 flex flex-wrap items-center gap-1 text-[12.5px] text-foreground">
        <Repeat className="h-3.5 w-3.5 text-warning" />Llegó {elegido.nombre} en su lugar
        <Button size="icon" variant="ghost" className="h-6 w-6" aria-label="Quitar el sustituto" onClick={() => onChange("")}>
          <X className="h-3.5 w-3.5" />
        </Button>
      </span>
    );
  }
  return (
    <Popover modal open={abierto} onOpenChange={setAbierto}>
      <PopoverTrigger asChild>
        <button type="button" className="mt-1 inline-flex items-center gap-1 text-[12.5px] text-primary hover:underline" aria-label={`Llegó otro insumo en lugar de ${fila.insumo}`}>
          Llegó otro insumo <ChevronsUpDown className="h-3 w-3" />
        </button>
      </PopoverTrigger>
      <PopoverContent className="w-[360px] p-0" align="start">
        <Command>
          <CommandInput placeholder="Buscar el insumo que llegó…" />
          <CommandList className="max-h-72">
            <CommandEmpty>No hay insumos con ese nombre.</CommandEmpty>
            <CommandGroup>
              {opciones
                .filter((o) => o.id !== fila.ingrediente_id)
                .map((o) => (
                  <CommandItem
                    key={o.id}
                    value={o.nombre}
                    onSelect={() => {
                      onChange(o.id);
                      setAbierto(false);
                    }}
                  >
                    {o.nombre}
                    <span className="ml-auto text-xs text-muted-foreground">{o.unidad}</span>
                  </CommandItem>
                ))}
            </CommandGroup>
          </CommandList>
        </Command>
      </PopoverContent>
    </Popover>
  );
}

/**
 * Recepción contra el pedido. Rediseño del recorrido (R5, 2026-12-08, decisiones de JP):
 * - Se arranca SIEMPRE por el documento que entrega quien trae el insumo (remisión o factura en papel):
 *   foto → la IA lo lee y prellena las cantidades contra el pedido (#36).
 * - Con el número del documento se busca por detrás la factura electrónica del correo; si coincide, los precios
 *   salen de ella y la recepción queda ligada a esa cuenta por pagar. Nadie en bodega elige facturas.
 * - Pantalla completa, un renglón por insumo con el nombre entero, sin tabla que haya que correr de lado (#37).
 * - La bodega de alimentos solo escribe cantidades; los precios los ve y corrige compras (#39).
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
          porPaquete: i.paquetes && i.paquetes > 0 && i.cantidad_pedida / i.paquetes > 1 ? i.cantidad_pedida / i.paquetes : null,
          etiquetaPaquete:
            i.presentacion_cantidad && i.presentacion_unidad ? `${formatCantidad(i.presentacion_cantidad, i.presentacion_unidad)} ${i.presentacion_unidad}` : null,
          paquetesTxt: "",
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
  // Recorrido #39 · la bodega de alimentos solo registra lo que entró; los precios son de compras.
  const vePrecios = can(["admin", "compras"]);
  const [actualizarCostos, setActualizarCostos] = useState(false);
  const [extras, setExtras] = useState<ItemFactura[]>([]);
  const [leida, setLeida] = useState(false);
  const [delCorreo, setDelCorreo] = useState<FacturaCorreo | null>(null);
  const correo = useQuery({ queryKey: ["facturas-correo-pedido", pedido.id], queryFn: () => facturasCorreoPedido(pedido.id) });

  const catalogo = useQuery({ queryKey: ["ingredientes-catalogo"], queryFn: getIngredientesCatalogo, staleTime: 5 * 60_000 });
  const comprables = useMemo(
    () => (catalogo.data ?? []).filter((i) => !(i as { receta_id?: string | null }).receta_id).map((i) => ({ id: i.id, nombre: i.nombre, unidad: i.unidad })),
    [catalogo.data]
  );
  const unidadDe = (id: string) => catalogo.data?.find((i) => i.id === id)?.unidad ?? null;
  const set = (id: string, k: "cantidad" | "costo" | "sustituto", v: string) =>
    setFilas((fs) => fs.map((f) => (f.pedido_item_id === id ? { ...f, [k]: v, ...(k === "cantidad" ? { paquetesTxt: "" } : {}) } : f)));
  // QA2 #30 · contar botellas o paquetes: la cantidad en ml o g se calcula sola.
  const setPaquetes = (id: string, v: string) =>
    setFilas((fs) =>
      fs.map((f) =>
        f.pedido_item_id === id && f.porPaquete
          ? { ...f, paquetesTxt: v, cantidad: v.trim() ? redondear(aNumero(v) * f.porPaquete) : "" }
          : f
      )
    );

  /** Aplica el resultado del cruce a las filas. `conCantidades` = el documento físico manda en las cantidades. */
  const aplicarCruce = (items: ItemFactura[], conCantidades: boolean) => {
    const cruce = cruzarFactura(
      filas.map((f) => ({ ingrediente_id: f.ingrediente_id, unidad: f.unidad, pendiente: f.pendiente })),
      items
    );
    setFilas((fs) =>
      fs.map((f) => {
        const c = cruce.renglones.get(f.ingrediente_id);
        if (!c) return f;
        if (!conCantidades) return { ...f, costo: c.costo != null ? String(Math.round(c.costo)) : f.costo };
        return {
          ...f,
          estado: c.estado,
          comoViene: c.comoViene,
          cantidad: c.cantidad != null ? redondear(c.cantidad) : c.estado === "no_viene" ? "" : f.cantidad,
          costo: c.costo != null ? String(Math.round(c.costo)) : f.costo,
        };
      })
    );
    if (conCantidades) {
      setExtras(cruce.extras);
      setLeida(true);
    }
    return [...cruce.renglones.values()].filter((c) => c.estado !== "no_viene").length;
  };

  /** Por detrás: si el número del documento es el de una factura del correo, los precios salen de ella. */
  const cruzarConCorreo = (num: string, conCantidades: boolean) => {
    const fc = (correo.data ?? []).find((f) => mismoNumeroDocumento(f.numero, num));
    if (!fc) return false;
    setDelCorreo(fc);
    if (fc.total != null) setTotalFactura(String(Math.round(fc.total)));
    const unidades = new Map(filas.map((f) => [f.ingrediente_id, f.unidad]));
    aplicarCruce(itemsDesdeCorreo(fc.lineas, (id) => (unidades.has(id) ? unidades.get(id) : undefined)), conCantidades);
    return true;
  };

  const elegirArchivo = async (f: File | null) => {
    setArchivo(f);
    setAvisoNit(null);
    if (!f) return;
    const esXml = f.name.toLowerCase().endsWith(".xml") || f.type.includes("xml");
    if (!esXml) {
      leerIA.mutate(f);
      return;
    }
    try {
      const x = parsearFacturaDian(await f.text());
      if (x.numero) setNumero(x.numero);
      if (x.fecha) setFecha(x.fecha);
      if (x.total != null) setTotalFactura(String(Math.round(x.total)));
      if (pedido.nit && x.emisorNit && normalizarNit(pedido.nit) !== normalizarNit(x.emisorNit)) {
        setAvisoNit(`El documento es de NIT ${x.emisorNit} (${x.emisorNombre ?? "otro emisor"}), no de ${pedido.proveedor} (NIT ${pedido.nit}).`);
      }
      if (x.numero) cruzarConCorreo(x.numero, false);
      toast.success("Datos del documento cargados");
    } catch {
      toast.error("No se pudo leer el XML como factura DIAN");
    }
  };

  const leerIA = useMutation({
    mutationFn: async (f: File) => {
      const cat = pedido.items.map((i) => ({ id: i.ingrediente_id, nombre: i.insumo, unidad: i.unidad ?? "und", costo_por_unidad: 0, proveedor: null }));
      return scanInvoice(f, cat);
    },
    onSuccess: (r) => {
      if (r.numero_factura) setNumero(r.numero_factura);
      if (r.fecha) setFecha(r.fecha);
      if (r.total_factura != null) setTotalFactura(String(Math.round(r.total_factura)));
      const encontrados = aplicarCruce(r.items, true);
      // Las cantidades las manda el documento físico; los precios, la factura electrónica si existe.
      const cruzada = r.numero_factura ? cruzarConCorreo(r.numero_factura, false) : false;
      toast.success(
        encontrados
          ? `Documento leído: ${encontrados} de ${filas.length} insumos.${cruzada ? " Cruzado con la factura del correo." : ""} Revisa contra lo que llegó y confirma.`
          : "No se encontraron insumos de este pedido en el documento: escribe las cantidades"
      );
    },
    onError: (e) => toast.error("No se pudo leer el documento", { description: mensajeError(e) }),
  });

  /** Llegó completo: llena lo que falta con lo pedido, explícitamente. */
  const llegoTodo = () => setFilas((fs) => fs.map((f) => (f.cantidad.trim() ? f : { ...f, cantidad: redondear(f.pendiente) })));

  const costoDe = (f: Fila) => (f.costo.trim() ? aNumero(f.costo) : Math.round(aNumero(f.cantidad) * f.estimadoUnitario));

  const guardar = useMutation({
    mutationFn: async () => {
      const items = filas
        .map((f) => ({
          pedido_item_id: f.pedido_item_id,
          cantidad: aNumero(f.cantidad),
          costo_total: costoDe(f),
          ...(f.sustituto ? { ingrediente_id: f.sustituto } : {}),
        }))
        .filter((i) => i.cantidad > 0);
      if (items.length === 0) throw new Error("Escribe la cantidad que llegó de al menos un insumo.");
      const path = archivo ? await subirFacturaCompra(pedido.id, archivo) : delCorreo?.archivo ?? null;
      return registrarRecepcion({
        pedidoId: pedido.id,
        fecha,
        numeroFactura: numero,
        totalFactura: totalFactura ? aNumero(totalFactura) : null,
        facturaPath: path,
        items,
        actualizarCostos: vePrecios && actualizarCostos,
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

  const sumaReal = filas.reduce((s, f) => s + (aNumero(f.cantidad) > 0 ? costoDe(f) : 0), 0);
  const total = totalFactura ? aNumero(totalFactura) : null;
  const esImagen = archivo && !archivo.name.toLowerCase().endsWith(".xml");
  const conCantidad = filas.filter((f) => aNumero(f.cantidad) > 0).length;
  const vacias = filas.length - conCantidad;

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="flex h-[100dvh] max-h-[100dvh] w-screen max-w-none flex-col gap-0 rounded-none p-0 sm:rounded-none">
        <DialogHeader className="border-b border-border px-5 py-4 text-left">
          <DialogTitle>Recibir {pedido.numero} · {pedido.proveedor}</DialogTitle>
          <DialogDescription>Toma la foto del documento que trae quien entrega (remisión o factura) y revisa lo que llegó.</DialogDescription>
        </DialogHeader>

        <div className="flex-1 space-y-5 overflow-y-auto px-5 py-4">
          <section className="space-y-3">
            <div className="flex flex-wrap items-center gap-2">
              <label className="inline-flex min-h-[48px] cursor-pointer items-center gap-2 rounded-md bg-primary px-5 py-2 text-[15px] font-medium text-primary-foreground hover:bg-primary/90">
                <Camera className="h-5 w-5" />
                {archivo ? "Tomar otra foto" : "Foto del documento"}
                <input type="file" accept="image/*" capture="environment" className="hidden" onChange={(e) => elegirArchivo(e.target.files?.[0] ?? null)} />
              </label>
              <label className="inline-flex min-h-[48px] cursor-pointer items-center gap-2 rounded-md border border-input px-4 py-2 text-sm hover:bg-muted/40">
                <FileUp className="h-4 w-4" />
                {archivo ? archivo.name : "Subir archivo (foto, PDF o XML)"}
                <input type="file" accept="image/*,application/pdf,.xml,text/xml,application/xml" className="hidden" onChange={(e) => elegirArchivo(e.target.files?.[0] ?? null)} />
              </label>
              {esImagen && leida && !leerIA.isPending && (
                <Button size="sm" variant="ghost" onClick={() => archivo && leerIA.mutate(archivo)}>Leer de nuevo</Button>
              )}
            </div>
            {leerIA.isPending && (
              <p className="flex items-center gap-2 text-sm text-muted-foreground">
                <Loader2 className="h-4 w-4 animate-spin" />Leyendo el documento y cruzándolo con el pedido… (puede tardar hasta un minuto)
              </p>
            )}
            {avisoNit && <p className="flex items-center gap-1 text-[13px] text-warning"><AlertTriangle className="h-3.5 w-3.5" />{avisoNit}</p>}
            <div className="grid max-w-2xl grid-cols-1 gap-3 sm:grid-cols-3">
              <div className="space-y-1">
                <Label htmlFor="rc-num" className="text-xs">N.º del documento</Label>
                <Input
                  id="rc-num"
                  value={numero}
                  onChange={(e) => setNumero(e.target.value)}
                  onBlur={() => numero.trim() && !delCorreo && cruzarConCorreo(numero, false)}
                  placeholder="Remisión o factura"
                />
              </div>
              <div className="space-y-1">
                <Label htmlFor="rc-fecha" className="text-xs">Fecha</Label>
                <CampoFecha id="rc-fecha" value={fecha} onChange={(v) => setFecha(v)} />
              </div>
              {vePrecios && (
                <div className="space-y-1">
                  <Label htmlFor="rc-total" className="text-xs">Total del documento</Label>
                  <Input id="rc-total" inputMode="numeric" value={totalFactura} onChange={(e) => setTotalFactura(e.target.value)} />
                </div>
              )}
            </div>
            {delCorreo ? (
              <p className="flex items-center gap-1.5 text-[13px] text-success">
                <CheckCircle2 className="h-4 w-4" />Cruzado con la factura electrónica {delCorreo.numero} del correo{vePrecios ? `: los precios salen de ahí (${formatCOP(delCorreo.total ?? 0)})` : ""}.
              </p>
            ) : (
              vePrecios &&
              (correo.data?.length ?? 0) > 0 && (
                <div className="flex flex-wrap items-center gap-2 text-[13px] text-muted-foreground">
                  Si el documento no trae número, compras puede elegir la factura del correo:
                  <Select
                    value=""
                    onValueChange={(id) => {
                      const fc = correo.data!.find((x) => x.id === id);
                      if (!fc) return;
                      if (fc.numero) setNumero(fc.numero);
                      if (fc.fecha) setFecha(fc.fecha);
                      cruzarConCorreo(fc.numero ?? "", !leida);
                    }}
                  >
                    <SelectTrigger className="h-8 w-auto min-w-[220px] text-[13px]" aria-label="Factura del correo"><SelectValue placeholder="Factura del correo" /></SelectTrigger>
                    <SelectContent>
                      {correo.data!.map((fc) => (
                        <SelectItem key={fc.id} value={fc.id}>
                          {fc.numero} · {formatCOP(fc.total ?? 0)} · {fc.fecha ? formatFecha(fc.fecha) : "—"} · {fc.coinciden} de {filas.length} insumos
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
              )
            )}
          </section>

          <section className="space-y-1">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border pb-2">
              <h3 className="text-[15px] font-semibold text-foreground">Lo que llegó</h3>
              {vacias > 0 && (
                <Button size="sm" variant="outline" onClick={llegoTodo}>
                  <CheckCheck className="mr-2 h-4 w-4" />Llegó completo lo que falta
                </Button>
              )}
            </div>
            <ul className="divide-y divide-border">
              {filas.map((f) => {
                const cant = aNumero(f.cantidad);
                const unit = cant > 0 && f.costo.trim() ? aNumero(f.costo) / cant : 0;
                const desvio = !f.sustituto && f.estimadoUnitario > 0 && unit > 0 ? unit / f.estimadoUnitario - 1 : 0;
                const unidad = f.sustituto ? unidadDe(f.sustituto) : f.unidad;
                return (
                  <li key={f.pedido_item_id} className="grid grid-cols-1 gap-x-6 gap-y-2 py-3 sm:grid-cols-[minmax(0,1fr)_auto_auto]">
                    <div className="min-w-0">
                      <p className="text-[15px] font-medium text-foreground">{f.insumo}</p>
                      <p className="text-[13px] text-muted-foreground">Pedido pendiente: {formatCantidad(f.pendiente, f.unidad)} {f.unidad}</p>
                      {ESTADO_RENGLON[f.estado] && <p className={cn("text-[13px]", ESTADO_RENGLON[f.estado]!.clase)}>{ESTADO_RENGLON[f.estado]!.texto}</p>}
                      {f.comoViene && <p className="text-[12px] text-muted-foreground">En el documento: {f.comoViene}</p>}
                      <SelectorSustituto fila={f} opciones={comprables} onChange={(v) => set(f.pedido_item_id, "sustituto", v)} />
                    </div>
                    <div className="flex items-center gap-2 sm:justify-end">
                      <Label htmlFor={`rc-c-${f.pedido_item_id}`} className="text-[13px] text-muted-foreground sm:hidden">Llegó</Label>
                      <Input
                        id={`rc-c-${f.pedido_item_id}`}
                        className="h-11 w-32 text-right text-[15px] tabular-nums"
                        inputMode="decimal"
                        value={f.cantidad}
                        aria-label={`Cantidad que llegó de ${f.insumo}`}
                        onChange={(e) => set(f.pedido_item_id, "cantidad", e.target.value)}
                      />
                      <span className="w-10 text-[13px] text-muted-foreground">{unidad}</span>
                    </div>
                    {f.porPaquete && !f.sustituto && (
                      <div className="flex items-center gap-2 sm:col-start-2 sm:justify-end">
                        <Label htmlFor={`rc-p-${f.pedido_item_id}`} className="text-[13px] text-muted-foreground">o en unidades</Label>
                        <Input
                          id={`rc-p-${f.pedido_item_id}`}
                          className="h-11 w-24 text-right text-[15px] tabular-nums"
                          inputMode="decimal"
                          value={f.paquetesTxt}
                          aria-label={`Unidades que llegaron de ${f.insumo}`}
                          onChange={(e) => setPaquetes(f.pedido_item_id, e.target.value)}
                        />
                        <span className="text-[12px] text-muted-foreground">
                          de {f.etiquetaPaquete ?? `${formatCantidad(f.porPaquete, f.unidad)} ${f.unidad ?? ""}`}
                        </span>
                      </div>
                    )}
                    {vePrecios && (
                      <div className="sm:text-right">
                        <Input
                          className="h-11 w-36 text-right tabular-nums"
                          inputMode="numeric"
                          value={f.costo}
                          placeholder={cant > 0 ? String(Math.round(cant * f.estimadoUnitario)) : "Costo total"}
                          aria-label={`Costo total de ${f.insumo}`}
                          onChange={(e) => set(f.pedido_item_id, "costo", e.target.value)}
                        />
                        {Math.abs(desvio) >= 0.1 && (
                          <span className={cn("block text-xs", desvio > 0 ? "text-warning" : "text-muted-foreground")}>
                            {desvio > 0 ? "+" : ""}{Math.round(desvio * 100)} % vs. el pedido
                          </span>
                        )}
                      </div>
                    )}
                  </li>
                );
              })}
            </ul>
          </section>

          {extras.length > 0 && (
            <section className="border-l-2 border-warning pl-3 text-sm">
              <p className="font-medium">En el documento pero no en este pedido</p>
              <ul className="mt-1 space-y-0.5 text-[13px] text-muted-foreground">
                {extras.map((e, k) => (
                  <li key={k}>{e.nombre_factura} · {formatCantidad(e.cantidad, e.unidad)} {e.unidad}{vePrecios ? ` · ${formatCOP(e.costo_total)}` : ""}</li>
                ))}
              </ul>
              <p className="mt-1 text-[13px] text-muted-foreground">No entran al inventario con este pedido; quedan anotados para que compras los revise.</p>
            </section>
          )}

          <Textarea rows={2} className="max-w-2xl" placeholder="Notas (opcional): calidad, faltantes, cambios…" value={notas} onChange={(e) => setNotas(e.target.value)} />
          {vePrecios && (
            <div className="flex items-center gap-2">
              <Switch id="rc-costos" checked={actualizarCostos} onCheckedChange={setActualizarCostos} />
              <Label htmlFor="rc-costos" className="text-sm">Actualizar el costo por unidad del catálogo con este precio</Label>
            </div>
          )}
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-border px-5 py-3">
          <p className="text-[13px] text-muted-foreground">
            {vacias > 0 ? `${vacias} ${vacias === 1 ? "insumo queda" : "insumos quedan"} sin registrar: siguen pendientes por llegar.` : "Todos los insumos tienen cantidad."}
            {vePrecios && (
              <>
                {" "}Suma: <span className="font-medium tabular-nums text-foreground">{formatCOP(sumaReal)}</span>
                {total != null && Math.abs(total - sumaReal) > 1 && ` · el documento dice ${formatCOP(total)} (IVA, fletes u otros)`}
              </>
            )}
          </p>
          <div className="flex gap-2">
            <Button variant="ghost" onClick={onClose}>Cancelar</Button>
            <Button className="min-h-[44px]" disabled={guardar.isPending || leerIA.isPending || conCantidad === 0} onClick={() => guardar.mutate()}>
              {guardar.isPending && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}Confirmar y cargar al inventario
            </Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}

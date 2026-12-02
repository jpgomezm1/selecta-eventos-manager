import { useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { AlertTriangle, CalendarClock, Copy, FileDown, FileText, Mail, MessageCircle, PackageCheck, PackagePlus, Send, Trash2, X } from "lucide-react";
import { RecepcionDialog } from "@/components/Compras/RecepcionDialog";
import { PageHeader } from "@/components/Layout/PageHeader";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { Label } from "@/components/ui/label";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { EstadoError } from "@/components/EstadoError";
import {
  ajustarItemPedido,
  asignarProveedorBandeja,
  cerrarPedidoParcial,
  recepcionesPedido,
  urlFacturaCompra,
  bandejaCompras,
  estadoPedido,
  generarPedidos,
  pedidosCompra,
  quitarItemPedido,
  setMermaInsumo,
  type LineaBandeja,
  type PedidoCompra,
} from "@/integrations/supabase/apiCompras";
import { listProveedores } from "@/integrations/supabase/apiProveedores";
import { useCan } from "@/hooks/useCan";
import { confirmar } from "@/lib/confirmar";
import { mensajeError } from "@/lib/errores";
import { formatCOP, formatFecha, formatNumero } from "@/lib/formato";
import { enlaceCorreo, lineaPedido, textoPedido } from "@/lib/pedidoCompra";
import { enlaceWhatsApp } from "@/lib/turno";
import { generarPedidoCompraPDF } from "@/lib/pedido-compra-pdf";
import { cn } from "@/lib/utils";

const cantidadTxt = (l: { paquetes: number | null; presentacion_cantidad: number | null; presentacion_unidad: string | null; cantidad_pedida: number; unidad: string | null; insumo: string }) =>
  lineaPedido({ ...l });

function Merma({ l, editable }: { l: LineaBandeja; editable: boolean }) {
  const qc = useQueryClient();
  const [v, setV] = useState(String(l.merma_pct));
  const guardar = useMutation({
    mutationFn: (m: number) => setMermaInsumo(l.ingrediente_id, m),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["bandeja-compras"] }),
    onError: (e) => toast.error("No se pudo guardar la merma", { description: mensajeError(e) }),
  });
  if (!editable) return <span className="tabular-nums">{formatNumero(l.merma_pct)}%</span>;
  return (
    <span className="inline-flex items-center gap-1">
      <Input
        className="h-7 w-14 px-1 text-right text-xs tabular-nums"
        inputMode="decimal"
        value={v}
        aria-label={`Merma de ${l.insumo}`}
        onChange={(e) => setV(e.target.value)}
        onBlur={() => {
          const m = Number(v.replace(",", "."));
          if (Number.isFinite(m) && m !== l.merma_pct) guardar.mutate(m);
        }}
      />
      <span className="text-xs text-muted-foreground">%</span>
    </span>
  );
}

function SinProveedor({ l }: { l: LineaBandeja }) {
  const qc = useQueryClient();
  const proveedores = useQuery({ queryKey: ["proveedores"], queryFn: listProveedores });
  const [prov, setProv] = useState("");
  const [principal, setPrincipal] = useState(true);
  const asignar = useMutation({
    mutationFn: () => asignarProveedorBandeja(l.ingrediente_id, prov, principal),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["bandeja-compras"] }),
    onError: (e) => toast.error("No se pudo asignar", { description: mensajeError(e) }),
  });
  return (
    <div className="flex flex-wrap items-center gap-2">
      <Select value={prov} onValueChange={setProv}>
        <SelectTrigger className="h-8 w-48 text-xs"><SelectValue placeholder="Elegir proveedor" /></SelectTrigger>
        <SelectContent>{(proveedores.data ?? []).filter((p) => p.activo).map((p) => <SelectItem key={p.id} value={p.id}>{p.nombre}</SelectItem>)}</SelectContent>
      </Select>
      <label className="flex items-center gap-1 text-xs text-muted-foreground">
        <Switch checked={principal} onCheckedChange={setPrincipal} className="scale-75" />principal
      </label>
      <Button size="sm" className="h-8" disabled={!prov || asignar.isPending} onClick={() => asignar.mutate()}>Asignar</Button>
    </div>
  );
}

function Bandeja({ puedeGestionar }: { puedeGestionar: boolean }) {
  const qc = useQueryClient();
  const { data = [], isLoading, error, refetch } = useQuery({ queryKey: ["bandeja-compras"], queryFn: bandejaCompras });
  const grupos = useMemo(() => {
    const m = new Map<string, { id: string | null; nombre: string; canal: string | null; dias: number | null; lineas: LineaBandeja[] }>();
    for (const l of data) {
      const k = l.proveedor_id ?? "__sin__";
      const g = m.get(k) ?? { id: l.proveedor_id, nombre: l.proveedor ?? "Sin proveedor", canal: l.canal_pedido, dias: l.dias_entrega, lineas: [] };
      g.lineas.push(l);
      m.set(k, g);
    }
    return [...m.values()].sort((a, b) => (a.id ? 1 : 0) - (b.id ? 1 : 0) || a.nombre.localeCompare(b.nombre));
  }, [data]);
  const generar = useMutation({
    mutationFn: (ids: string[] | null) => generarPedidos(ids),
    onSuccess: (n) => {
      toast.success(n === 1 ? "Pedido creado en borrador" : `${n} pedidos creados en borrador`);
      qc.invalidateQueries({ queryKey: ["bandeja-compras"] });
      qc.invalidateQueries({ queryKey: ["pedidos-compra"] });
    },
    onError: (e) => toast.error("No se pudo generar", { description: mensajeError(e) }),
  });

  if (error) return <EstadoError titulo="No se pudo cargar la bandeja" error={error} onRetry={() => refetch()} />;
  if (isLoading) return <p className="py-10 text-center text-sm text-muted-foreground">Cargando…</p>;
  if (data.length === 0) return <Card className="py-12 text-center text-sm text-muted-foreground">Nada por pedir: todas las solicitudes de los eventos ya están en pedidos.</Card>;

  const conProveedor = grupos.filter((g) => g.id);
  const hoy = new Date().toISOString().slice(0, 10);
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm text-muted-foreground">
          Lo que piden las solicitudes de todos los eventos, con la merma del insumo y redondeado al empaque del proveedor.
        </p>
        {puedeGestionar && conProveedor.length > 1 && (
          <Button size="sm" disabled={generar.isPending} onClick={() => generar.mutate(null)}>
            <PackagePlus className="mr-2 h-4 w-4" />Generar los {conProveedor.length} pedidos
          </Button>
        )}
      </div>
      {grupos.map((g) => {
        const total = g.lineas.reduce((s, l) => s + l.costo_estimado, 0);
        const fecha = g.lineas.reduce((m, l) => (l.fecha_requerida < m ? l.fecha_requerida : m), g.lineas[0].fecha_requerida);
        const pedirHoy = g.dias != null && g.id ? new Date(new Date(fecha).getTime() - g.dias * 86400000).toISOString().slice(0, 10) <= hoy : false;
        return (
          <Card key={g.id ?? "sin"} className={cn("overflow-hidden", !g.id && "border-warning/40")}>
            <div className="flex flex-wrap items-center gap-3 border-b border-border bg-muted/30 px-4 py-3">
              <span className="font-medium">{g.nombre}</span>
              {!g.id && <span className="flex items-center gap-1 text-xs text-warning"><AlertTriangle className="h-3 w-3" />Asigna un proveedor para poder pedirlos</span>}
              {g.id && (
                <span className="flex items-center gap-1 text-xs text-muted-foreground">
                  <CalendarClock className="h-3.5 w-3.5" />Se necesita el {formatFecha(fecha)}{g.dias != null ? ` · entrega en ${g.dias} ${g.dias === 1 ? "día" : "días"}` : ""}
                </span>
              )}
              {pedirHoy && <Badge variant="outline" className="border-destructive/40 font-normal text-destructive">Pedir hoy</Badge>}
              <span className="flex-1" />
              <span className="text-sm tabular-nums">{formatCOP(total)}</span>
              {puedeGestionar && g.id && (
                <Button size="sm" variant="outline" disabled={generar.isPending} onClick={() => generar.mutate([g.id!])}>
                  <PackagePlus className="mr-1 h-4 w-4" />Generar pedido
                </Button>
              )}
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="text-left text-xs text-muted-foreground">
                    <th className="px-4 py-2 font-medium">Insumo</th>
                    <th className="px-4 py-2 text-right font-medium">Necesidad</th>
                    <th className="px-4 py-2 text-right font-medium">Merma</th>
                    <th className="px-4 py-2 font-medium">A pedir</th>
                    <th className="px-4 py-2 text-right font-medium">Estimado</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {g.lineas.map((l) => (
                    <tr key={`${l.ingrediente_id}-${l.proveedor_id}`}>
                      <td className="px-4 py-2">
                        {l.insumo}
                        <span className="block text-xs text-muted-foreground">{l.eventos.map((e) => e.evento).join(" · ")}</span>
                      </td>
                      <td className="px-4 py-2 text-right tabular-nums">{formatNumero(l.necesidad)} {l.unidad}</td>
                      <td className="px-4 py-2 text-right"><Merma l={l} editable={puedeGestionar} /></td>
                      <td className="px-4 py-2">
                        {g.id ? cantidadTxt(l) : puedeGestionar ? <SinProveedor l={l} /> : `${formatNumero(l.cantidad)} ${l.unidad ?? ""}`}
                        {g.id && l.presentacion_cantidad == null && <span className="block text-xs text-muted-foreground">sin empaque cargado: a granel</span>}
                      </td>
                      <td className="px-4 py-2 text-right tabular-nums">{formatCOP(l.costo_estimado)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Card>
        );
      })}
    </div>
  );
}

const ESTADO_PEDIDO: Record<PedidoCompra["estado"], string> = {
  borrador: "Borrador",
  enviado: "Enviado",
  recibido_parcial: "Recibido en parte",
  recibido: "Recibido",
  cancelado: "Cancelado",
};

function Recepciones({ pedidoId }: { pedidoId: string }) {
  const { data = [] } = useQuery({ queryKey: ["recepciones-pedido", pedidoId], queryFn: () => recepcionesPedido(pedidoId) });
  if (data.length === 0) return null;
  const abrir = async (path: string) => {
    try {
      window.open(await urlFacturaCompra(path), "_blank", "noopener");
    } catch (e) {
      toast.error("No se pudo abrir la factura", { description: mensajeError(e) });
    }
  };
  return (
    <div className="space-y-1 rounded-md border border-border p-3 text-xs">
      <p className="font-medium">Recepciones</p>
      {data.map((r) => (
        <div key={r.id} className="flex flex-wrap items-center gap-2 text-muted-foreground">
          <span>{formatFecha(r.fecha)}{r.numero_factura ? ` · factura ${r.numero_factura}` : ""} · {r.items.length} insumos · {formatCOP(r.total)}</span>
          {r.factura_path && (
            <Button size="sm" variant="link" className="h-auto p-0 text-xs" onClick={() => abrir(r.factura_path!)}>
              <FileText className="mr-1 h-3 w-3" />Ver factura
            </Button>
          )}
        </div>
      ))}
    </div>
  );
}

function Pedido({ p, puedeGestionar }: { p: PedidoCompra; puedeGestionar: boolean }) {
  const qc = useQueryClient();
  const [recibiendo, setRecibiendo] = useState(false);
  const refrescar = () => {
    qc.invalidateQueries({ queryKey: ["pedidos-compra"] });
    qc.invalidateQueries({ queryKey: ["bandeja-compras"] });
  };
  const estado = useMutation({
    mutationFn: (e: PedidoCompra["estado"]) => estadoPedido(p.id, e),
    onSuccess: refrescar,
    onError: (e) => toast.error("No se pudo cambiar el estado", { description: mensajeError(e) }),
  });
  const ajustar = useMutation({
    mutationFn: (a: { id: string; paquetes: number | null; cantidad: number | null }) => ajustarItemPedido(a.id, a.paquetes, a.cantidad),
    onSuccess: refrescar,
    onError: (e) => toast.error("No se pudo ajustar", { description: mensajeError(e) }),
  });
  const quitar = useMutation({
    mutationFn: quitarItemPedido,
    onSuccess: refrescar,
    onError: (e) => toast.error("No se pudo quitar", { description: mensajeError(e) }),
  });
  const borrador = p.estado === "borrador";
  const cerrar = useMutation({
    mutationFn: () => cerrarPedidoParcial(p.id),
    onSuccess: refrescar,
    onError: (e) => toast.error("No se pudo cerrar", { description: mensajeError(e) }),
  });
  const datosTexto = { numero: p.numero, proveedor: p.proveedor, contacto: p.contacto, fecha_requerida: p.fecha_requerida, items: p.items, notas: p.notas };
  const texto = textoPedido(datosTexto);
  const copiar = async () => {
    try {
      await navigator.clipboard.writeText(texto);
      toast.success("Pedido copiado");
    } catch {
      toast.error("No se pudo copiar");
    }
  };
  const marcarEnviado = async () => {
    if (await confirmar({ title: `¿Ya le enviaste el pedido ${p.numero} a ${p.proveedor}?`, confirmText: "Sí, enviado" })) estado.mutate("enviado");
  };

  return (
    <Card className={cn("space-y-3 p-4", p.estado === "cancelado" && "opacity-60")}>
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <p className="font-medium">{p.numero} · {p.proveedor}</p>
          <p className="text-xs text-muted-foreground">
            {p.fecha_requerida ? `Para el ${formatFecha(p.fecha_requerida)}` : "Sin fecha"} · {p.items.length} insumos · {formatCOP(p.total)} estimado
            {p.enviado_at && ` · enviado ${formatFecha(p.enviado_at)}`}
            {p.recibido > 0 && ` · recibido ${formatCOP(p.recibido)}`}
          </p>
        </div>
        <Badge variant="outline" className={cn("font-normal", borrador && "border-warning/40", p.estado === "enviado" && "border-primary/40 text-primary")}>{ESTADO_PEDIDO[p.estado]}</Badge>
      </div>
      <div className="divide-y divide-border text-sm">
        {p.items.map((i) => (
          <div key={i.id} className="flex flex-wrap items-center gap-2 py-1.5">
            <span className="min-w-0 flex-1">
              {lineaPedido(i)}
              {i.cantidad_recibida != null && (
                <span className={cn("block text-xs", i.cantidad_recibida < i.cantidad_pedida * 0.98 ? "text-warning" : "text-muted-foreground")}>
                  Llegó {formatNumero(i.cantidad_recibida)} de {formatNumero(i.cantidad_pedida)} {i.unidad ?? ""}
                  {i.precio_real != null && ` · real ${formatCOP(i.precio_real * i.cantidad_recibida)}`}
                </span>
              )}
            </span>
            {borrador && puedeGestionar && (
              <>
                {i.paquetes != null ? (
                  <span className="inline-flex items-center gap-1">
                    <Button size="icon" variant="outline" className="h-7 w-7" aria-label="Un paquete menos" disabled={i.paquetes <= 1 || ajustar.isPending}
                      onClick={() => ajustar.mutate({ id: i.id, paquetes: i.paquetes! - 1, cantidad: null })}>−</Button>
                    <Button size="icon" variant="outline" className="h-7 w-7" aria-label="Un paquete más" disabled={ajustar.isPending}
                      onClick={() => ajustar.mutate({ id: i.id, paquetes: i.paquetes! + 1, cantidad: null })}>+</Button>
                  </span>
                ) : null}
                <Button size="icon" variant="ghost" className="h-7 w-7" aria-label={`Quitar ${i.insumo} (vuelve a la bandeja)`} disabled={quitar.isPending} onClick={() => quitar.mutate(i.id)}>
                  <X className="h-4 w-4" />
                </Button>
              </>
            )}
            <span className="w-24 text-right tabular-nums text-muted-foreground">{formatCOP(i.costo_estimado)}</span>
          </div>
        ))}
      </div>
      <Recepciones pedidoId={p.id} />
      {(borrador || p.estado === "enviado") && (
        <details className="rounded-md bg-muted/40 p-3 text-sm">
          <summary className="cursor-pointer text-xs text-muted-foreground">Ver el mensaje del pedido</summary>
          <pre className="mt-2 whitespace-pre-wrap font-sans text-sm">{texto}</pre>
        </details>
      )}
      {puedeGestionar && (borrador || p.estado === "enviado") && (
        <div className="flex flex-wrap justify-end gap-2">
          {borrador && (
            <Button size="sm" variant="ghost" disabled={estado.isPending}
              onClick={async () => { if (await confirmar({ title: `¿Cancelar el pedido ${p.numero}?`, description: "Sus insumos vuelven a la bandeja.", confirmText: "Cancelar pedido", destructive: true })) estado.mutate("cancelado"); }}>
              <Trash2 className="mr-1 h-4 w-4" />Cancelar
            </Button>
          )}
          <Button size="sm" variant="outline"
            onClick={() => generarPedidoCompraPDF(p).catch((e) => toast.error("No se pudo generar el PDF", { description: mensajeError(e) }))}>
            <FileDown className="mr-1 h-4 w-4" />PDF
          </Button>
          <Button size="sm" variant="outline" onClick={copiar}><Copy className="mr-1 h-4 w-4" />Copiar</Button>
          {p.correo && (
            <Button asChild size="sm" variant="outline"><a href={enlaceCorreo(p.correo, datosTexto)}><Mail className="mr-1 h-4 w-4" />Correo</a></Button>
          )}
          <Button asChild size="sm" variant="outline">
            <a href={enlaceWhatsApp(p.telefono, texto)} target="_blank" rel="noreferrer"><MessageCircle className="mr-1 h-4 w-4" />WhatsApp</a>
          </Button>
          {borrador && <Button size="sm" disabled={estado.isPending} onClick={marcarEnviado}><Send className="mr-1 h-4 w-4" />Marcar enviado</Button>}
          {p.estado === "enviado" && (
            <Button size="sm" variant="ghost" disabled={estado.isPending}
              onClick={async () => { if (await confirmar({ title: `¿Cancelar el pedido ${p.numero}?`, description: "Avísale al proveedor. Sus insumos vuelven a la bandeja.", confirmText: "Cancelar pedido", destructive: true })) estado.mutate("cancelado"); }}>
              Cancelar
            </Button>
          )}
        </div>
      )}
      {puedeGestionar && ["enviado", "recibido_parcial", "borrador"].includes(p.estado) && (
        <div className="flex flex-wrap justify-end gap-2 border-t border-border pt-3">
          {p.estado === "recibido_parcial" && (
            <Button size="sm" variant="ghost" disabled={cerrar.isPending}
              onClick={async () => { if (await confirmar({ title: `¿Cerrar ${p.numero} con lo que llegó?`, description: "Lo que falta no se volverá a esperar de este pedido.", confirmText: "Cerrar pedido" })) cerrar.mutate(); }}>
              Cerrar con faltantes
            </Button>
          )}
          <Button size="sm" variant={p.estado === "borrador" ? "outline" : "default"} onClick={() => setRecibiendo(true)}>
            <PackageCheck className="mr-1 h-4 w-4" />{p.estado === "borrador" ? "Recibir sin enviar (compra directa)" : "Registrar recepción"}
          </Button>
        </div>
      )}
      {recibiendo && <RecepcionDialog pedido={p} onClose={() => setRecibiendo(false)} />}
      {puedeGestionar && borrador && !p.telefono && !p.correo && (
        <p className="text-xs text-muted-foreground">
          {p.proveedor} no tiene teléfono ni correo: complétalos en <Link to="/proveedores" className="underline">Proveedores</Link>.
        </p>
      )}
    </Card>
  );
}

function Pedidos({ puedeGestionar }: { puedeGestionar: boolean }) {
  const [cerrados, setCerrados] = useState(false);
  const { data = [], isLoading, error, refetch } = useQuery({ queryKey: ["pedidos-compra", cerrados], queryFn: () => pedidosCompra(cerrados) });
  if (error) return <EstadoError titulo="No se pudieron cargar los pedidos" error={error} onRetry={() => refetch()} />;
  return (
    <div className="space-y-4">
      <div className="flex items-center gap-2">
        <Switch id="ped-cerrados" checked={cerrados} onCheckedChange={setCerrados} />
        <Label htmlFor="ped-cerrados" className="text-sm">Ver también recibidos y cancelados</Label>
      </div>
      {isLoading ? (
        <p className="py-10 text-center text-sm text-muted-foreground">Cargando…</p>
      ) : data.length === 0 ? (
        <Card className="py-12 text-center text-sm text-muted-foreground">No hay pedidos abiertos. Se generan desde la bandeja.</Card>
      ) : (
        data.map((p) => <Pedido key={p.id} p={p} puedeGestionar={puedeGestionar} />)
      )}
    </div>
  );
}

/**
 * Compras (F2.2.4–F2.2.5): bandeja consolidada de las solicitudes de todos los
 * eventos y pedidos por proveedor listos para enviar por WhatsApp o correo.
 */
export default function ComprasPage() {
  const can = useCan();
  const puedeGestionar = can(["admin", "compras"]);
  return (
    <div className="space-y-6">
      <PageHeader kicker="Compras" title="Compras" description="Lo que hay que comprar para los eventos, agrupado por proveedor." />
      <Tabs defaultValue="bandeja">
        <TabsList>
          <TabsTrigger value="bandeja">Por pedir</TabsTrigger>
          <TabsTrigger value="pedidos">Pedidos</TabsTrigger>
        </TabsList>
        <TabsContent value="bandeja" className="mt-5"><Bandeja puedeGestionar={puedeGestionar} /></TabsContent>
        <TabsContent value="pedidos" className="mt-5"><Pedidos puedeGestionar={puedeGestionar} /></TabsContent>
      </Tabs>
    </div>
  );
}

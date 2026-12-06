import { useEffect, useMemo, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { AlertTriangle, CalendarClock, Copy, FileDown, FileText, Mail, MessageCircle, PackageCheck, PackagePlus, Send, Trash2, X } from "lucide-react";
import { RecepcionDialog } from "@/components/Compras/RecepcionDialog";
import { SeguimientoCompras } from "@/components/Compras/SeguimientoCompras";
import { FacturasCompra } from "@/components/Compras/FacturasCompra";
import { PageHeader } from "@/components/Layout/PageHeader";
import { Button } from "@/components/ui/button";
import { EstadoPunto, type TonoEstado } from "@/components/Layout/EstadoPunto";
import { MasAcciones } from "@/components/Layout/MasAcciones";
import { PestanasLista, Pestana } from "@/components/Layout/PestanasSubrayadas";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { Label } from "@/components/ui/label";
import { Tabs, TabsContent } from "@/components/ui/tabs";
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
  if (data.length === 0) return <p className="border-y border-border py-10 text-center text-sm text-muted-foreground">Nada por pedir: todas las solicitudes de los eventos ya están en pedidos.</p>;

  const conProveedor = grupos.filter((g) => g.id);
  const hoy = new Date().toISOString().slice(0, 10);
  return (
    <div className="space-y-8">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-[13px] text-muted-foreground">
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
          <section key={g.id ?? "sin"} className="space-y-2">
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
              <h2 className="text-[15px] font-semibold text-foreground">{g.nombre}</h2>
              {!g.id && <span className="flex items-center gap-1 text-[12.5px] text-warning"><AlertTriangle className="h-3 w-3" />Asigna un proveedor para poder pedirlos</span>}
              {g.id && (
                <span className="flex items-center gap-1 text-[12.5px] text-muted-foreground">
                  <CalendarClock className="h-3.5 w-3.5" />Se necesita el {formatFecha(fecha)}{g.dias != null ? ` · entrega en ${g.dias} ${g.dias === 1 ? "día" : "días"}` : ""}
                </span>
              )}
              {pedirHoy && <EstadoPunto tono="destructive">Pedir hoy</EstadoPunto>}
              <span className="flex-1" />
              <span className="text-[13.5px] tabular-nums text-foreground">{formatCOP(total)}</span>
              {puedeGestionar && g.id && (
                <Button size="sm" variant="ghost" className="text-primary" disabled={generar.isPending} onClick={() => generar.mutate([g.id!])}>
                  <PackagePlus className="mr-1 h-4 w-4" />Generar pedido
                </Button>
              )}
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-[13px]">
                <thead>
                  <tr className="border-y border-border text-left text-[12px] text-muted-foreground">
                    <th className="px-2 py-2 font-medium">Insumo</th>
                    <th className="px-2 py-2 text-right font-medium">Necesidad</th>
                    <th className="px-2 py-2 text-right font-medium">Merma</th>
                    <th className="px-2 py-2 font-medium">A pedir</th>
                    <th className="px-2 py-2 text-right font-medium">Estimado</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border border-b border-border">
                  {g.lineas.map((l) => (
                    <tr key={`${l.ingrediente_id}-${l.proveedor_id}`}>
                      <td className="px-2 py-2.5">
                        {l.insumo}
                        <span className="block text-xs text-muted-foreground">{l.eventos.map((e) => e.evento).join(" · ")}</span>
                      </td>
                      <td className="px-2 py-2.5 text-right tabular-nums">{formatNumero(l.necesidad)} {l.unidad}</td>
                      <td className="px-2 py-2.5 text-right"><Merma l={l} editable={puedeGestionar} /></td>
                      <td className="px-2 py-2.5">
                        {g.id ? cantidadTxt(l) : puedeGestionar ? <SinProveedor l={l} /> : `${formatNumero(l.cantidad)} ${l.unidad ?? ""}`}
                        {g.id && l.presentacion_cantidad == null && <span className="block text-xs text-muted-foreground">sin empaque cargado: a granel</span>}
                      </td>
                      <td className="px-2 py-2.5 text-right tabular-nums">{formatCOP(l.costo_estimado)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        );
      })}
    </div>
  );
}

const TONO_PEDIDO: Record<PedidoCompra["estado"], TonoEstado> = {
  borrador: "warning",
  enviado: "primary",
  recibido_parcial: "warning",
  recibido: "muted",
  cancelado: "muted",
};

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
    <div className="space-y-1 text-[12.5px]">
      <p className="font-medium text-foreground">Recepciones</p>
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
    mutationFn: (repedir: boolean) => cerrarPedidoParcial(p.id, repedir),
    onSuccess: (n, repedir) => {
      if (repedir) toast.success(n ? `Lo que faltó volvió a la bandeja (${n} ${n === 1 ? "insumo" : "insumos"})` : "Pedido cerrado: no faltaba nada");
      refrescar();
    },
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
    <section className={cn("space-y-3 border-b border-border py-5", p.estado === "cancelado" && "opacity-60")}>
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <h2 className="text-[15px] font-semibold text-foreground">{p.numero} · {p.proveedor}</h2>
          <p className="text-[12.5px] text-muted-foreground">
            {p.fecha_requerida ? `Para el ${formatFecha(p.fecha_requerida)}` : "Sin fecha"} · {p.items.length} insumos · {formatCOP(p.total)} estimado
            {p.enviado_at && ` · enviado ${formatFecha(p.enviado_at)}`}
            {p.recibido > 0 && ` · recibido ${formatCOP(p.recibido)}`}
          </p>
        </div>
        <EstadoPunto tono={TONO_PEDIDO[p.estado]}>{ESTADO_PEDIDO[p.estado]}</EstadoPunto>
      </div>
      <div className="divide-y divide-border border-y border-border text-sm">
        {p.items.map((i) => (
          <div key={i.id} className="flex flex-wrap items-center gap-2 py-2">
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
        <details className="text-sm">
          <summary className="cursor-pointer text-[12.5px] text-muted-foreground hover:text-foreground">Ver el mensaje del pedido</summary>
          <pre className="mt-2 whitespace-pre-wrap border-l-2 border-border pl-3 font-sans text-[13px] text-foreground">{texto}</pre>
        </details>
      )}
      {puedeGestionar && ["enviado", "recibido_parcial", "borrador"].includes(p.estado) && (
        <div className="flex flex-wrap items-center justify-end gap-2">
          {borrador && (
            <Button asChild size="sm" variant="ghost" className="text-primary">
              <a href={enlaceWhatsApp(p.telefono, texto)} target="_blank" rel="noreferrer"><MessageCircle className="mr-1 h-4 w-4" />WhatsApp</a>
            </Button>
          )}
          {borrador ? (
            <Button size="sm" disabled={estado.isPending} onClick={marcarEnviado}><Send className="mr-1 h-4 w-4" />Marcar enviado</Button>
          ) : (
            <Button size="sm" onClick={() => setRecibiendo(true)}>
              <PackageCheck className="mr-1 h-4 w-4" />Registrar recepción
            </Button>
          )}
          <MasAcciones
            acciones={[
              p.estado === "enviado" && { label: "WhatsApp", icon: MessageCircle, onSelect: () => window.open(enlaceWhatsApp(p.telefono, texto), "_blank", "noreferrer") },
              (borrador || p.estado === "enviado") && !!p.correo && { label: "Correo", icon: Mail, onSelect: () => { window.location.href = enlaceCorreo(p.correo!, datosTexto); } },
              (borrador || p.estado === "enviado") && { label: "Copiar el mensaje", icon: Copy, onSelect: copiar },
              (borrador || p.estado === "enviado") && {
                label: "Descargar PDF",
                icon: FileDown,
                onSelect: () => generarPedidoCompraPDF(p).catch((e) => toast.error("No se pudo generar el PDF", { description: mensajeError(e) })),
              },
              borrador && { label: "Recibir sin enviar (compra directa)", icon: PackageCheck, onSelect: () => setRecibiendo(true) },
              p.estado === "recibido_parcial" && {
                label: "Cerrar y volver a pedir lo que falta",
                disabled: cerrar.isPending,
                onSelect: async () => { if (await confirmar({ title: `¿Cerrar ${p.numero} y volver a pedir lo que falta?`, description: "Lo que no llegó vuelve a la bandeja de compras para los mismos eventos.", confirmText: "Cerrar y volver a pedir" })) cerrar.mutate(true); },
              },
              p.estado === "recibido_parcial" && {
                label: "Cerrar con faltantes",
                disabled: cerrar.isPending,
                onSelect: async () => { if (await confirmar({ title: `¿Cerrar ${p.numero} con lo que llegó?`, description: "Lo que falta no se volverá a esperar ni a pedir.", confirmText: "Cerrar pedido" })) cerrar.mutate(false); },
              },
              borrador && {
                label: "Cancelar pedido",
                icon: Trash2,
                destructive: true,
                disabled: estado.isPending,
                onSelect: async () => { if (await confirmar({ title: `¿Cancelar el pedido ${p.numero}?`, description: "Sus insumos vuelven a la bandeja.", confirmText: "Cancelar pedido", destructive: true })) estado.mutate("cancelado"); },
              },
              p.estado === "enviado" && {
                label: "Cancelar pedido",
                icon: Trash2,
                destructive: true,
                disabled: estado.isPending,
                onSelect: async () => { if (await confirmar({ title: `¿Cancelar el pedido ${p.numero}?`, description: "Avísale al proveedor. Sus insumos vuelven a la bandeja.", confirmText: "Cancelar pedido", destructive: true })) estado.mutate("cancelado"); },
              },
            ]}
          />
        </div>
      )}
      {recibiendo && <RecepcionDialog pedido={p} onClose={() => setRecibiendo(false)} />}
      {puedeGestionar && borrador && !p.telefono && !p.correo && (
        <p className="text-[12.5px] text-muted-foreground">
          {p.proveedor} no tiene teléfono ni correo: complétalos en <Link to="/proveedores" className="underline">Proveedores</Link>.
        </p>
      )}
    </section>
  );
}

function Pedidos({ puedeGestionar }: { puedeGestionar: boolean }) {
  const [cerrados, setCerrados] = useState(false);
  const { data = [], isLoading, error, refetch } = useQuery({ queryKey: ["pedidos-compra", cerrados], queryFn: () => pedidosCompra(cerrados) });
  if (error) return <EstadoError titulo="No se pudieron cargar los pedidos" error={error} onRetry={() => refetch()} />;
  return (
    <div>
      <div className="flex items-center gap-2 pb-2">
        <Switch id="ped-cerrados" checked={cerrados} onCheckedChange={setCerrados} />
        <Label htmlFor="ped-cerrados" className="text-sm">Ver también recibidos y cancelados</Label>
      </div>
      {isLoading ? (
        <p className="py-10 text-center text-sm text-muted-foreground">Cargando…</p>
      ) : data.length === 0 ? (
        <p className="border-y border-border py-10 text-center text-sm text-muted-foreground">No hay pedidos abiertos. Se generan desde la bandeja.</p>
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
  const [params, setParams] = useSearchParams();
  const [tab, setTab] = useState(params.get("tab") ?? "bandeja");
  // Vuelta de Google al conectar el Gmail de compras.
  useEffect(() => {
    const g = params.get("gmail");
    if (!g) return;
    if (g === "ok") toast.success("Gmail conectado", { description: "Ya se están trayendo las facturas de los últimos 3 meses." });
    else toast.error("No se pudo conectar el Gmail", { description: params.get("motivo") ?? undefined });
    setParams({ tab: "facturas" }, { replace: true });
  }, [params, setParams]);
  return (
    <div className="space-y-6">
      <PageHeader title="Compras" description="Lo que hay que comprar para los eventos, agrupado por proveedor." />
      <Tabs value={tab} onValueChange={setTab}>
        <PestanasLista>
          <Pestana value="bandeja">Por pedir</Pestana>
          <Pestana value="pedidos">Pedidos</Pestana>
          <Pestana value="seguimiento">Seguimiento</Pestana>
          <Pestana value="facturas">Facturas</Pestana>
        </PestanasLista>
        <TabsContent value="bandeja" className="mt-6"><Bandeja puedeGestionar={puedeGestionar} /></TabsContent>
        <TabsContent value="pedidos" className="mt-6"><Pedidos puedeGestionar={puedeGestionar} /></TabsContent>
        <TabsContent value="seguimiento" className="mt-6"><SeguimientoCompras /></TabsContent>
        <TabsContent value="facturas" className="mt-6"><FacturasCompra /></TabsContent>
      </Tabs>
    </div>
  );
}

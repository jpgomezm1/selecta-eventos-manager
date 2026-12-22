import { useEffect, useMemo, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { AlertTriangle, CalendarClock, ChevronDown, Copy, FileDown, FileText, Mail, MessageCircle, PackageCheck, PackagePlus, Plus, Send, Trash2, X } from "lucide-react";
import { RecepcionDialog } from "@/components/Compras/RecepcionDialog";
import { SeguimientoCompras } from "@/components/Compras/SeguimientoCompras";
import { FacturasCompra } from "@/components/Compras/FacturasCompra";
import { OrigenInsumo } from "@/components/Compras/OrigenInsumo";
import { CompraGeneralDialog } from "@/components/Compras/CompraGeneralDialog";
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
  cambiarProveedorLinea,
  cerrarPedidoParcial,
  recepcionesPedido,
  urlFacturaCompra,
  bandejaCompras,
  estadoPedido,
  generarPedidos,
  pedidosCompra,
  quitarItemPedido,
  type LineaBandeja,
  type PedidoCompra,
} from "@/integrations/supabase/apiCompras";
import { useCan } from "@/hooks/useCan";
import { confirmar } from "@/lib/confirmar";
import { mensajeError } from "@/lib/errores";
import { contar, formatCantidad, formatCOP, formatFecha } from "@/lib/formato";
import { enlaceCorreo, lineaPedido, textoPedido } from "@/lib/pedidoCompra";
import { enlaceWhatsApp } from "@/lib/turno";
import { generarPedidoCompraPDF } from "@/lib/pedido-compra-pdf";
import { cn } from "@/lib/utils";

const cantidadTxt = (l: { paquetes: number | null; presentacion_cantidad: number | null; presentacion_unidad: string | null; cantidad_pedida: number; unidad: string | null; insumo: string }) =>
  lineaPedido({ ...l });

/** Recorrido #31 · el renglón se puede pasar a otro proveedor que también vende el insumo. */
function ProveedorLinea({ l, editable }: { l: LineaBandeja; editable: boolean }) {
  const qc = useQueryClient();
  const cambiar = useMutation({
    mutationFn: (a: string) => cambiarProveedorLinea(l.ingrediente_id, l.proveedor_id, a),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["bandeja-compras"] }),
    onError: (e) => toast.error("No se pudo cambiar el proveedor", { description: mensajeError(e) }),
  });
  const otros = l.alternos.filter((a) => a.proveedor_id !== l.proveedor_id);
  if (!editable || otros.length === 0) return null;
  return (
    <Select value="" onValueChange={(v) => cambiar.mutate(v)} disabled={cambiar.isPending}>
      <SelectTrigger className="h-7 w-auto gap-1 border-0 px-1 text-xs text-primary shadow-none" aria-label={`Pedir ${l.insumo} a otro proveedor`}>
        <SelectValue placeholder={l.proveedor_id ? `Otro proveedor (${otros.length})` : "Elegir proveedor"} />
      </SelectTrigger>
      <SelectContent>
        {otros.map((a) => (
          <SelectItem key={a.proveedor_id} value={a.proveedor_id}>
            {a.proveedor}
            {a.precio_presentacion != null && a.presentacion_cantidad ? ` · ${formatCOP(a.precio_presentacion)} × ${formatCantidad(a.presentacion_cantidad, a.presentacion_unidad)} ${a.presentacion_unidad ?? ""}` : ""}
            {a.es_principal ? " · principal" : ""}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}

type Grupo = { id: string | null; nombre: string; canal: string | null; dias: number | null; lineas: LineaBandeja[] };

function agrupar(lineas: LineaBandeja[]): Grupo[] {
  const m = new Map<string, Grupo>();
  for (const l of lineas) {
    const k = l.proveedor_id ?? "__sin__";
    const g = m.get(k) ?? { id: l.proveedor_id, nombre: l.proveedor ?? "Elige el proveedor", canal: l.canal_pedido, dias: l.dias_entrega, lineas: [] };
    g.lineas.push(l);
    m.set(k, g);
  }
  return [...m.values()].sort((a, b) => (a.id ? 1 : 0) - (b.id ? 1 : 0) || a.nombre.localeCompare(b.nombre));
}

function GrupoProveedor({ g, puedeGestionar, despues, generar }: { g: Grupo; puedeGestionar: boolean; despues: boolean; generar: (ids: string[], incluirDespues: boolean) => void }) {
  const total = g.lineas.reduce((s, l) => s + l.costo_estimado, 0);
  const fecha = g.lineas.reduce((m, l) => (l.fecha_requerida < m ? l.fecha_requerida : m), g.lineas[0].fecha_requerida);
  const hoy = new Date().toISOString().slice(0, 10);
  const pedirHoy = !despues && g.dias != null && g.id ? new Date(new Date(fecha).getTime() - g.dias * 86400000).toISOString().slice(0, 10) <= hoy : false;
  return (
    <section className="space-y-2">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
        <h3 className="text-[15px] font-semibold text-foreground">{g.nombre}</h3>
        {!g.id && <span className="flex items-center gap-1 text-[12.5px] text-warning"><AlertTriangle className="h-3 w-3" />Estos insumos tienen varios proveedores: elige a quién pedirlos</span>}
        {g.id && (
          <span className="flex items-center gap-1 text-[12.5px] text-muted-foreground">
            <CalendarClock className="h-3.5 w-3.5" />Se necesita desde el {formatFecha(fecha)}{g.dias != null ? ` · entrega en ${g.dias} ${g.dias === 1 ? "día" : "días"}` : ""}
          </span>
        )}
        {pedirHoy && <EstadoPunto tono="destructive">Pedir hoy</EstadoPunto>}
        <span className="flex-1" />
        <span className="text-[13.5px] tabular-nums text-foreground">{formatCOP(total)}</span>
        {puedeGestionar && g.id && (
          <Button
            size="sm"
            variant="ghost"
            className="text-primary"
            onClick={async () => {
              // QA2 #29 · confirma con el proveedor y el total: la lista se mueve al generar.
              const ok = await confirmar({
                title: `¿Generar el pedido a ${g.nombre}?`,
                description: `${contar(g.lineas.length, "renglón", "renglones")} por ${formatCOP(total)}${fecha < hoy ? `. Se necesitaba desde el ${formatFecha(fecha)}: el pedido sale para hoy` : `, para el ${formatFecha(fecha)}`}.`,
                confirmText: "Generar pedido",
              });
              if (ok) generar([g.id!], despues);
            }}
          >
            <PackagePlus className="mr-1 h-4 w-4" />{despues ? "Pedir ya" : "Generar pedido"}
          </Button>
        )}
      </div>
      <div className="overflow-x-auto">
        <table className="w-full text-[13px]">
          <thead>
            <tr className="border-y border-border text-left text-[12px] text-muted-foreground">
              <th className="px-2 py-2 font-medium">Insumo</th>
              <th className="px-2 py-2 text-right font-medium">Se necesita</th>
              <th className="px-2 py-2 font-medium">A pedir</th>
              <th className="px-2 py-2 text-right font-medium">Estimado</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-border border-b border-border">
            {g.lineas.map((l) => (
              <tr key={`${l.ingrediente_id}-${l.proveedor_id}-${l.ventana}`}>
                <td className="px-2 py-2.5">
                  <span className="flex items-center gap-1">
                    {l.insumo}
                    <OrigenInsumo ingredienteId={l.ingrediente_id} insumo={l.insumo} proveedorId={l.proveedor_id} />
                  </span>
                  <span className="block text-xs text-muted-foreground">{l.eventos.map((e) => e.evento).join(" · ")}</span>
                </td>
                <td className="px-2 py-2.5 text-right tabular-nums">
                  {formatCantidad(l.necesidad, l.unidad)} {l.unidad}
                  {l.merma_pct > 0 && (
                    <span className="block text-xs text-muted-foreground" title={l.merma_origen === "tenor" ? "Merma típica del insumo; se ajusta con lo que mida cocina" : undefined}>
                      + {l.merma_pct} % merma{l.merma_origen === "tenor" ? " (típica)" : l.merma_origen === "medida" ? " (medida)" : ""}
                    </span>
                  )}
                </td>
                <td className="px-2 py-2.5">
                  {g.id ? cantidadTxt(l) : `${formatCantidad(l.cantidad, l.unidad)} ${l.unidad ?? ""}`}
                  {g.id && l.presentacion_cantidad == null && <span className="block text-xs text-muted-foreground">sin empaque cargado: a granel</span>}
                  <ProveedorLinea l={l} editable={puedeGestionar} />
                </td>
                <td className="px-2 py-2.5 text-right tabular-nums">{formatCOP(l.costo_estimado)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}

function Bandeja({ puedeGestionar }: { puedeGestionar: boolean }) {
  const qc = useQueryClient();
  const [verDespues, setVerDespues] = useState(false);
  const [compraGeneral, setCompraGeneral] = useState(false);
  const { data = [], isLoading, error, refetch } = useQuery({ queryKey: ["bandeja-compras"], queryFn: bandejaCompras });
  // Recorrido #30 · lo que no tiene ningún proveedor se resuelve en Insumos → Sin proveedor.
  const sinNinguno = data.filter((l) => !l.proveedor_id && l.alternos.length === 0);
  const visibles = data.filter((l) => l.proveedor_id || l.alternos.length > 0);
  const ahora = useMemo(() => agrupar(visibles.filter((l) => l.ventana === "ahora")), [visibles]);
  const despues = useMemo(() => agrupar(visibles.filter((l) => l.ventana === "despues")), [visibles]);
  const generar = useMutation({
    mutationFn: (a: { ids: string[] | null; incluirDespues: boolean }) => generarPedidos(a.ids, a.incluirDespues),
    onSuccess: (n) => {
      toast.success(n === 1 ? "Pedido creado: está en Por enviar" : `${n} pedidos creados: están en Por enviar`);
      qc.invalidateQueries({ queryKey: ["bandeja-compras"] });
      qc.invalidateQueries({ queryKey: ["pedidos-compra"] });
    },
    onError: (e) => toast.error("No se pudo generar", { description: mensajeError(e) }),
  });
  const pedir = (ids: string[], incluirDespues: boolean) => generar.mutate({ ids, incluirDespues });

  if (error) return <EstadoError titulo="No se pudo cargar la bandeja" error={error} onRetry={() => refetch()} />;
  if (isLoading) return <p className="py-10 text-center text-sm text-muted-foreground">Cargando…</p>;

  const conProveedor = ahora.filter((g) => g.id);
  const unidadesDespues = despues.reduce((s, g) => s + g.lineas.length, 0);
  return (
    <div className="space-y-8">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="max-w-2xl text-[13px] text-muted-foreground">
          Lo que hay que pedir esta semana para los eventos, por proveedor y redondeado al empaque. Lo que se necesita más adelante queda abajo para no comprar perecederos con semanas de anticipación.
        </p>
        <div className="flex flex-wrap gap-2">
          {puedeGestionar && (
            <Button size="sm" variant="outline" onClick={() => setCompraGeneral(true)}>
              <Plus className="mr-1 h-4 w-4" />Compra general
            </Button>
          )}
          {puedeGestionar && conProveedor.length > 1 && (
            <Button size="sm" disabled={generar.isPending} onClick={() => generar.mutate({ ids: null, incluirDespues: false })}>
              <PackagePlus className="mr-2 h-4 w-4" />Generar los {conProveedor.length} pedidos
            </Button>
          )}
        </div>
      </div>

      {sinNinguno.length > 0 && (
        <p className="flex flex-wrap items-center gap-1 border-l-2 border-warning pl-3 text-[13px] text-foreground">
          {sinNinguno.length} {sinNinguno.length === 1 ? "insumo pedido no tiene" : "insumos pedidos no tienen"} proveedor ({sinNinguno.map((l) => l.insumo).slice(0, 4).join(", ")}{sinNinguno.length > 4 ? "…" : ""}):
          <Link to="/inventario?tab=sin-proveedor" className="text-primary underline">asígnalos en Insumos → Sin proveedor</Link>
        </p>
      )}

      {ahora.length === 0 ? (
        <p className="border-y border-border py-10 text-center text-sm text-muted-foreground">Nada por pedir esta semana.</p>
      ) : (
        ahora.map((g) => <GrupoProveedor key={g.id ?? "sin"} g={g} puedeGestionar={puedeGestionar && !generar.isPending} despues={false} generar={pedir} />)
      )}

      {despues.length > 0 && (
        <div className="space-y-6">
          <button
            type="button"
            className="flex items-center gap-1.5 text-[14px] font-semibold text-foreground"
            onClick={() => setVerDespues((v) => !v)}
            aria-expanded={verDespues}
          >
            <ChevronDown className={cn("h-4 w-4 transition-transform", !verDespues && "-rotate-90")} />
            Más adelante · {unidadesDespues} {unidadesDespues === 1 ? "insumo" : "insumos"}
          </button>
          {verDespues && despues.map((g) => <GrupoProveedor key={`d-${g.id ?? "sin"}`} g={g} puedeGestionar={puedeGestionar && !generar.isPending} despues generar={pedir} />)}
        </div>
      )}
      <CompraGeneralDialog abierto={compraGeneral} onClose={() => setCompraGeneral(false)} />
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
          <span>{formatFecha(r.fecha)}{r.numero_factura ? ` · factura ${r.numero_factura}` : ""} · {contar(r.items.length, "insumo")} · {formatCOP(r.total)}</span>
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
  // Recorrido #34 · el PDF del pedido para mandarle al proveedor, a la vista (antes estaba en "Más").
  const descargarPDF = () => generarPedidoCompraPDF(p).catch((e) => toast.error("No se pudo generar el PDF", { description: mensajeError(e) }));
  const marcarEnviado = async () => {
    if (await confirmar({ title: `¿Ya le enviaste el pedido ${p.numero} a ${p.proveedor}?`, confirmText: "Sí, enviado" })) estado.mutate("enviado");
  };

  return (
    <section className={cn("space-y-3 border-b border-border py-5", p.estado === "cancelado" && "opacity-60")}>
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <h2 className="text-[15px] font-semibold text-foreground">{p.numero} · {p.proveedor}</h2>
          <p className="text-[12.5px] text-muted-foreground">
            {p.fecha_requerida ? `Para el ${formatFecha(p.fecha_requerida)}` : "Sin fecha"} · {contar(p.items.length, "insumo")} · {formatCOP(p.total)} estimado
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
              <span className="inline-flex items-center gap-1">
                {lineaPedido(i)}
                <OrigenInsumo ingredienteId={i.ingrediente_id} insumo={i.insumo} pedidoId={p.id} />
              </span>
              {i.cantidad_recibida != null && (
                <span className={cn("block text-xs", i.cantidad_recibida < i.cantidad_pedida * 0.98 ? "text-warning" : "text-muted-foreground")}>
                  Llegó {formatCantidad(i.cantidad_recibida, i.unidad)} de {formatCantidad(i.cantidad_pedida, i.unidad)} {i.unidad ?? ""}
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
          {(borrador || p.estado === "enviado") && (
            <Button size="sm" variant="ghost" className="text-primary" onClick={descargarPDF}>
              <FileDown className="mr-1 h-4 w-4" />PDF del pedido
            </Button>
          )}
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

const VACIO: Record<string, string> = {
  borrador: "No hay pedidos por enviar. Se generan desde Por pedir.",
  enviado: "No hay pedidos esperando entrega.",
  historial: "Todavía no hay pedidos recibidos o cancelados.",
};

/** Recorrido #35 · cada pestaña muestra los pedidos de una etapa: por enviar, por llegar o el historial. */
function Pedidos({ puedeGestionar, etapa }: { puedeGestionar: boolean; etapa: "borrador" | "enviado" | "historial" }) {
  const [porInsumo, setPorInsumo] = useState(false);
  const historial = etapa === "historial";
  const { data = [], isLoading, error, refetch } = useQuery({ queryKey: ["pedidos-compra", historial], queryFn: () => pedidosCompra(historial) });
  if (error) return <EstadoError titulo="No se pudieron cargar los pedidos" error={error} onRetry={() => refetch()} />;
  const lista = data.filter((p) =>
    etapa === "borrador" ? p.estado === "borrador" : etapa === "enviado" ? p.estado === "enviado" || p.estado === "recibido_parcial" : p.estado === "recibido" || p.estado === "cancelado"
  );
  return (
    <div>
      {etapa === "enviado" && (
        <div className="flex items-center gap-2 pb-2">
          <Switch id="ped-insumo" checked={porInsumo} onCheckedChange={setPorInsumo} />
          <Label htmlFor="ped-insumo" className="text-sm">Ver por insumo (qué falta por llegar)</Label>
        </div>
      )}
      {etapa === "enviado" && porInsumo ? (
        <SeguimientoCompras />
      ) : isLoading ? (
        <p className="py-10 text-center text-sm text-muted-foreground">Cargando…</p>
      ) : lista.length === 0 ? (
        <p className="border-y border-border py-10 text-center text-sm text-muted-foreground">{VACIO[etapa]}</p>
      ) : (
        lista.map((p) => <Pedido key={p.id} p={p} puedeGestionar={puedeGestionar} />)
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
  const [tab, setTab] = useState(() => {
    const t = params.get("tab") ?? "bandeja";
    return t === "pedidos" ? "por-enviar" : t === "seguimiento" ? "por-llegar" : t;
  });
  // Vuelta de Google al conectar el Gmail de compras.
  useEffect(() => {
    const g = params.get("gmail");
    if (!g) return;
    if (g === "ok") toast.success("Gmail conectado", { description: "Ya se están trayendo las facturas de los últimos 3 meses." });
    else toast.error("No se pudo conectar el Gmail", { description: params.get("motivo") ?? undefined });
    setParams({ tab: "facturas" }, { replace: true });
  }, [params, setParams]);
  // Recorrido #35 · contadores para ver de un vistazo qué hay que pedir, qué falta enviar y qué falta que llegue.
  const bandeja = useQuery({ queryKey: ["bandeja-compras"], queryFn: bandejaCompras });
  const abiertos = useQuery({ queryKey: ["pedidos-compra", false], queryFn: () => pedidosCompra(false) });
  const nPorPedir = new Set((bandeja.data ?? []).filter((l) => l.ventana === "ahora" && (l.proveedor_id || l.alternos.length > 0)).map((l) => l.ingrediente_id)).size;
  const nPorEnviar = (abiertos.data ?? []).filter((p) => p.estado === "borrador").length;
  const nPorLlegar = (abiertos.data ?? []).filter((p) => p.estado === "enviado" || p.estado === "recibido_parcial").length;
  return (
    <div className="space-y-6">
      <PageHeader title="Compras" description="Qué hay que pedir, qué falta enviar al proveedor y qué falta que llegue." />
      <Tabs value={tab} onValueChange={setTab}>
        <PestanasLista>
          <Pestana value="bandeja" contador={nPorPedir}>Por pedir</Pestana>
          <Pestana value="por-enviar" contador={nPorEnviar}>Por enviar</Pestana>
          <Pestana value="por-llegar" contador={nPorLlegar}>Por llegar</Pestana>
          <Pestana value="historial">Historial</Pestana>
          <Pestana value="facturas">Facturas</Pestana>
        </PestanasLista>
        <TabsContent value="bandeja" className="mt-6"><Bandeja puedeGestionar={puedeGestionar} /></TabsContent>
        <TabsContent value="por-enviar" className="mt-6"><Pedidos puedeGestionar={puedeGestionar} etapa="borrador" /></TabsContent>
        <TabsContent value="por-llegar" className="mt-6"><Pedidos puedeGestionar={puedeGestionar} etapa="enviado" /></TabsContent>
        <TabsContent value="historial" className="mt-6"><Pedidos puedeGestionar={puedeGestionar} etapa="historial" /></TabsContent>
        <TabsContent value="facturas" className="mt-6"><FacturasCompra /></TabsContent>
      </Tabs>
    </div>
  );
}

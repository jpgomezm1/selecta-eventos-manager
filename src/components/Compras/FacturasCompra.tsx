import { useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { AlertTriangle, Check, ChevronsUpDown, FileText, Mail, RefreshCw, TrendingDown, TrendingUp } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Command, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList } from "@/components/ui/command";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { EstadoError } from "@/components/EstadoError";
import { EstadoPunto, type TonoEstado } from "@/components/Layout/EstadoPunto";
import {
  asociarItemCompra,
  CATEGORIAS_COMPRA,
  categoriaProveedorCompra,
  clasificarItemCompra,
  estadoGmail,
  facturasCompra,
  itemsFacturaCompra,
  sincronizarGmailAhora,
  subidasPrecio,
  urlConectarGmail,
  type FacturaCompra,
  type ItemFacturaCompra,
} from "@/integrations/supabase/apiFacturasCompra";
import { urlFacturaCompra } from "@/integrations/supabase/apiCompras";
import { ingredientesConStock } from "@/integrations/supabase/apiInventario";
import { useCan } from "@/hooks/useCan";
import { mensajeError } from "@/lib/errores";
import { formatCOP, formatFecha, formatNumero } from "@/lib/formato";
import { cn } from "@/lib/utils";
import { unidadUbl } from "@/lib/recepcionFactura";

const unidadTxt = unidadUbl;

const ESTADO_CXP: Record<string, { txt: string; tono: TonoEstado }> = {
  pendiente: { txt: "Por pagar", tono: "warning" },
  pagada: { txt: "Pagada", tono: "primary" },
  anulada: { txt: "Anulada", tono: "muted" },
};

function hace(iso: string | null) {
  if (!iso) return "nunca";
  const min = Math.round((Date.now() - new Date(iso).getTime()) / 60_000);
  if (min < 1) return "hace un momento";
  if (min < 60) return `hace ${min} min`;
  if (min < 48 * 60) return `hace ${Math.round(min / 60)} h`;
  return formatFecha(iso.slice(0, 10));
}

function Conexion() {
  const can = useCan();
  const puedeConectar = can(["admin", "finanzas"]);
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ["gmail-estado"], queryFn: estadoGmail, refetchInterval: 30_000 });
  const conectar = useMutation({
    mutationFn: urlConectarGmail,
    onSuccess: (url) => window.location.assign(url),
    onError: (e) => toast.error("No se pudo iniciar la conexión", { description: mensajeError(e) }),
  });
  const sync = useMutation({
    mutationFn: sincronizarGmailAhora,
    onSuccess: () => {
      toast.success("Revisando el correo", { description: "Las facturas nuevas aparecen en un par de minutos." });
      setTimeout(() => qc.invalidateQueries({ queryKey: ["gmail-estado"] }), 20_000);
    },
    onError: (e) => toast.error("No se pudo sincronizar", { description: mensajeError(e) }),
  });

  if (q.isError) return <EstadoError error={q.error} onRetry={() => q.refetch()} />;
  const e = q.data;
  if (!e) return null;

  if (!e.conectado) {
    return (
      <div className="rounded-lg border p-4 flex flex-col sm:flex-row sm:items-center gap-3 justify-between">
        <div className="flex gap-3">
          <Mail className="h-5 w-5 mt-0.5 text-muted-foreground shrink-0" />
          <div>
            <p className="font-medium">El Gmail de compras no está conectado</p>
            <p className="text-sm text-muted-foreground">
              Al conectarlo, la app lee (solo lectura) las facturas electrónicas que llegan: proveedor, productos, precios y vencimiento.
              Trae los últimos 3 meses y desde ahí revisa cada 10 minutos.
            </p>
          </div>
        </div>
        {puedeConectar && (
          <Button onClick={() => conectar.mutate()} disabled={conectar.isPending}>
            <Mail className="h-4 w-4 mr-2" /> Conectar Gmail
          </Button>
        )}
      </div>
    );
  }

  return (
    <div className="rounded-lg border p-4 space-y-2">
      <div className="flex flex-col sm:flex-row sm:items-center gap-3 justify-between">
        <div className="flex gap-3">
          <Mail className="h-5 w-5 mt-0.5 text-muted-foreground shrink-0" />
          <div>
            <p className="font-medium">Conectado a {e.correo}</p>
            <p className="text-sm text-muted-foreground">
              Última revisión {hace(e.ultimo_ok_at)} · {formatNumero(e.facturas)} facturas
              {e.por_asociar > 0 && ` · ${formatNumero(e.por_asociar)} productos por asociar`}
              {!e.historial_completo && " · trayendo el historial de 3 meses…"}
            </p>
          </div>
        </div>
        <div className="flex gap-2">
          <Button variant="outline" onClick={() => sync.mutate()} disabled={sync.isPending}>
            <RefreshCw className={cn("h-4 w-4 mr-2", sync.isPending && "animate-spin")} /> Revisar ahora
          </Button>
          {puedeConectar && (
            <Button variant="ghost" onClick={() => conectar.mutate()} disabled={conectar.isPending}>
              Reconectar
            </Button>
          )}
        </div>
      </div>
      {e.ultimo_error && <p className="text-sm text-destructive">{e.ultimo_error}</p>}
    </div>
  );
}

function SelectorInsumo({ valor, onChange }: { valor: { id: string; nombre: string; unidad: string } | null; onChange: (v: { id: string; nombre: string; unidad: string }) => void }) {
  const [abierto, setAbierto] = useState(false);
  const q = useQuery({ queryKey: ["ingredientes-catalogo"], queryFn: ingredientesConStock, staleTime: 5 * 60_000 });
  return (
    <Popover modal open={abierto} onOpenChange={setAbierto}>
      <PopoverTrigger asChild>
        <Button variant="outline" role="combobox" className="w-full justify-between font-normal">
          <span className="truncate">{valor ? `${valor.nombre} (${valor.unidad})` : "Otro insumo…"}</span>
          <ChevronsUpDown className="h-4 w-4 opacity-50 shrink-0" />
        </Button>
      </PopoverTrigger>
      <PopoverContent className="p-0 w-[320px]" align="start">
        <Command>
          <CommandInput placeholder="Buscar insumo…" />
          <CommandList>
            <CommandEmpty>Sin resultados.</CommandEmpty>
            <CommandGroup>
              {(q.data ?? []).map((i) => (
                <CommandItem
                  key={i.id}
                  value={`${i.nombre} ${i.id}`}
                  onSelect={() => {
                    onChange({ id: i.id, nombre: i.nombre, unidad: String(i.unidad ?? "und") });
                    setAbierto(false);
                  }}
                >
                  <Check className={cn("h-4 w-4 mr-2", valor?.id === i.id ? "opacity-100" : "opacity-0")} />
                  {i.nombre} <span className="ml-auto text-xs text-muted-foreground">{i.unidad}</span>
                </CommandItem>
              ))}
            </CommandGroup>
          </CommandList>
        </Command>
      </PopoverContent>
    </Popover>
  );
}

function ItemCompra({ it, facturaId }: { it: ItemFacturaCompra; facturaId: string }) {
  const qc = useQueryClient();
  const [editando, setEditando] = useState(it.asociado == null);
  const primera = it.sugerencias?.[0] ?? null;
  const [insumo, setInsumo] = useState<{ id: string; nombre: string; unidad: string } | null>(
    it.ingrediente_id ? { id: it.ingrediente_id, nombre: it.ingrediente ?? "", unidad: it.ingrediente_unidad ?? "und" } : primera
  );
  const [factor, setFactor] = useState<string>(String(it.factor ?? primera?.factor ?? ""));

  const guardar = useMutation({
    mutationFn: () => asociarItemCompra(it.id, insumo?.id ?? null, Number(String(factor).replace(",", "."))),
    onSuccess: (n) => {
      toast.success(n > 1 ? `Listo: ${n} productos iguales quedaron asociados` : "Producto asociado");
      setEditando(false);
      qc.invalidateQueries({ queryKey: ["factura-compra-items", facturaId] });
      qc.invalidateQueries({ queryKey: ["facturas-compra"] });
      qc.invalidateQueries({ queryKey: ["gmail-estado"] });
    },
    onError: (e) => toast.error("No se pudo asociar", { description: mensajeError(e) }),
  });
  const [categoria, setCategoria] = useState<string>(it.categoria && it.asociado === "ignorado" ? it.categoria : "");
  const clasificar = useMutation({
    mutationFn: () => clasificarItemCompra(it.id, categoria),
    onSuccess: (n) => {
      toast.success(n > 1 ? `Listo: ${n} productos iguales quedaron en ${categoria}` : `Quedó en ${categoria}`);
      setEditando(false);
      qc.invalidateQueries({ queryKey: ["factura-compra-items", facturaId] });
      qc.invalidateQueries({ queryKey: ["facturas-compra"] });
      qc.invalidateQueries({ queryKey: ["gmail-estado"] });
    },
    onError: (e) => toast.error("No se pudo clasificar", { description: mensajeError(e) }),
  });

  const cambio = it.costo_unitario_base && it.costo_anterior ? (it.costo_unitario_base - it.costo_anterior) / it.costo_anterior : null;
  const u = unidadTxt(it.unidad);

  return (
    <div className="rounded-md border p-3 space-y-2">
      <div className="flex justify-between gap-3">
        <div className="min-w-0">
          <p className="font-medium truncate">{it.descripcion ?? "Sin descripción"}</p>
          <p className="text-xs text-muted-foreground">
            {formatNumero(it.cantidad ?? 0)} {u} × {formatCOP(it.precio_unitario ?? 0)}
            {it.iva_pct ? ` · IVA ${formatNumero(it.iva_pct)} %` : ""}
            {it.codigo ? ` · cód. ${it.codigo}` : ""}
          </p>
        </div>
        <p className="font-medium tabular-nums shrink-0">{formatCOP(it.subtotal ?? 0)}</p>
      </div>

      {!editando && it.asociado === "ignorado" && (
        <div className="flex items-center justify-between text-sm">
          <span className="text-muted-foreground">
            Gasto · <span className="text-foreground">{it.categoria ?? "Otros"}</span> (no es insumo de recetas)
          </span>
          <Button variant="link" size="sm" className="h-auto p-0" onClick={() => setEditando(true)}>Cambiar</Button>
        </div>
      )}
      {!editando && it.asociado && it.asociado !== "ignorado" && (
        <div className="flex items-center justify-between gap-2 text-sm">
          <span>
            → <span className="font-medium">{it.ingrediente}</span>{" "}
            {it.costo_unitario_base != null && (
              <span className="text-muted-foreground">
                · {formatCOP(it.costo_unitario_base)} por {it.ingrediente_unidad}
              </span>
            )}
            {cambio != null && Math.abs(cambio) >= 0.005 && (
              <span className={cn("ml-2 inline-flex items-center gap-1", cambio > 0 ? "text-destructive" : "text-primary")}>
                {cambio > 0 ? <TrendingUp className="h-3.5 w-3.5" /> : <TrendingDown className="h-3.5 w-3.5" />}
                {cambio > 0 ? "+" : ""}
                {formatNumero(Math.round(cambio * 1000) / 10)} % vs. la compra anterior
              </span>
            )}
          </span>
          <Button variant="link" size="sm" className="h-auto p-0 shrink-0" onClick={() => setEditando(true)}>Cambiar</Button>
        </div>
      )}

      {editando && (
        <div className="space-y-2 rounded-md bg-muted/40 p-2">
          {(it.sugerencias?.length ?? 0) > 0 && (
            <div className="flex flex-wrap gap-1.5">
              {it.sugerencias!.map((s) => (
                <Button
                  key={s.id}
                  size="sm"
                  variant={insumo?.id === s.id ? "default" : "outline"}
                  className="h-7"
                  onClick={() => {
                    setInsumo(s);
                    if (s.factor) setFactor(String(s.factor));
                  }}
                >
                  {s.nombre}
                </Button>
              ))}
            </div>
          )}
          <SelectorInsumo valor={insumo} onChange={(v) => { setInsumo(v); setFactor(""); }} />
          {insumo && (
            <div className="flex items-center gap-2 text-sm">
              <Label htmlFor={`f-${it.id}`} className="shrink-0">1 {u} trae</Label>
              <Input id={`f-${it.id}`} inputMode="decimal" className="h-8 w-28" value={factor} onChange={(e) => setFactor(e.target.value)} />
              <span className="shrink-0">{insumo.unidad} de {insumo.nombre}</span>
            </div>
          )}
          <div className="flex justify-end">
            <Button size="sm" onClick={() => guardar.mutate()} disabled={guardar.isPending || !insumo || !(Number(String(factor).replace(",", ".")) > 0)}>
              Guardar como insumo
            </Button>
          </div>
          <div className="flex items-center gap-2 border-t pt-2">
            <span className="text-sm text-muted-foreground shrink-0">o no es insumo:</span>
            <Select value={categoria} onValueChange={setCategoria}>
              <SelectTrigger className="h-8"><SelectValue placeholder="Categoría del gasto…" /></SelectTrigger>
              <SelectContent>
                {CATEGORIAS_COMPRA.map((c) => <SelectItem key={c} value={c}>{c}</SelectItem>)}
              </SelectContent>
            </Select>
            <Button variant="outline" size="sm" onClick={() => clasificar.mutate()} disabled={!categoria || clasificar.isPending}>
              Guardar
            </Button>
          </div>
        </div>
      )}
    </div>
  );
}

const SOLO_INSUMOS = "__insumos__";

/** Qué vende normalmente el proveedor: lo que no se asocie a un insumo cae ahí solo. */
function CategoriaProveedor({ proveedorId, actual }: { proveedorId: string; actual: string | null }) {
  const qc = useQueryClient();
  const cambiar = useMutation({
    mutationFn: (v: string) => categoriaProveedorCompra(proveedorId, v === SOLO_INSUMOS ? null : v),
    onSuccess: () => {
      toast.success("Proveedor actualizado", { description: "Sus productos sin insumo se reclasificaron." });
      qc.invalidateQueries({ queryKey: ["factura-compra-items"] });
      qc.invalidateQueries({ queryKey: ["facturas-compra"] });
      qc.invalidateQueries({ queryKey: ["gmail-estado"] });
    },
    onError: (e) => toast.error("No se pudo cambiar", { description: mensajeError(e) }),
  });
  return (
    <div className="mt-4 flex items-center gap-2 text-sm">
      <span className="text-muted-foreground shrink-0">Este proveedor vende</span>
      <Select value={actual ?? SOLO_INSUMOS} onValueChange={(v) => cambiar.mutate(v)} disabled={cambiar.isPending}>
        <SelectTrigger className="h-8"><SelectValue /></SelectTrigger>
        <SelectContent>
          <SelectItem value={SOLO_INSUMOS}>Insumos de cocina (asociar cada producto)</SelectItem>
          {CATEGORIAS_COMPRA.filter((c) => c !== "Materias primas / Alimentos").map((c) => <SelectItem key={c} value={c}>{c}</SelectItem>)}
        </SelectContent>
      </Select>
    </div>
  );
}

function DetalleFactura({ f, onClose }: { f: FacturaCompra | null; onClose: () => void }) {
  const q = useQuery({
    queryKey: ["factura-compra-items", f?.id],
    queryFn: () => itemsFacturaCompra(f!.id),
    enabled: !!f,
  });
  const abrir = async (path: string) => {
    try {
      window.open(await urlFacturaCompra(path), "_blank", "noopener");
    } catch (e) {
      toast.error("No se pudo abrir el archivo", { description: mensajeError(e) });
    }
  };
  return (
    <Sheet open={!!f} onOpenChange={(o) => !o && onClose()}>
      <SheetContent className="w-full sm:max-w-xl overflow-y-auto">
        {f && (
          <>
            <SheetHeader>
              <SheetTitle>{f.proveedor ?? "Proveedor"} · {f.numero}</SheetTitle>
              <SheetDescription>
                {f.tipo === "nota_credito" ? "Nota crédito" : "Factura"} del {f.fecha ? formatFecha(f.fecha) : "—"}
                {f.vencimiento && ` · vence ${formatFecha(f.vencimiento)}`} · NIT {f.nit}
              </SheetDescription>
            </SheetHeader>
            <div className="mt-4 grid grid-cols-3 gap-2 text-sm">
              <div><p className="text-muted-foreground">Subtotal</p><p className="font-medium tabular-nums">{formatCOP(f.subtotal ?? 0)}</p></div>
              <div><p className="text-muted-foreground">Impuestos</p><p className="font-medium tabular-nums">{formatCOP(f.impuestos ?? 0)}</p></div>
              <div><p className="text-muted-foreground">Total</p><p className="font-semibold tabular-nums">{formatCOP(f.total ?? 0)}</p></div>
            </div>
            <div className="mt-3 flex gap-2">
              {f.pdf_path && <Button variant="outline" size="sm" onClick={() => abrir(f.pdf_path!)}><FileText className="h-4 w-4 mr-2" />PDF</Button>}
              {f.xml_path && <Button variant="outline" size="sm" onClick={() => abrir(f.xml_path!)}>XML</Button>}
            </div>
            {f.proveedor_id && <CategoriaProveedor proveedorId={f.proveedor_id} actual={f.categoria_proveedor} />}
            <p className="mt-5 mb-2 text-sm text-muted-foreground">
              Asocia cada producto a su insumo una sola vez: las próximas facturas de este proveedor lo reconocen solas y el costo del insumo se actualiza con la compra más reciente (antes de IVA).
            </p>
            {q.isError ? (
              <EstadoError error={q.error} onRetry={() => q.refetch()} />
            ) : (
              <div className="space-y-2">
                {(q.data ?? []).map((it) => <ItemCompra key={it.id} it={it} facturaId={f.id} />)}
                {q.data?.length === 0 && <p className="text-sm text-muted-foreground">La factura no trae el detalle de productos.</p>}
              </div>
            )}
          </>
        )}
      </SheetContent>
    </Sheet>
  );
}

/** Lo que subió más de 10 % en la semana, contra el mismo producto del mismo proveedor. */
function SubidasPrecio({ onAbrir }: { onAbrir: (facturaId: string) => void }) {
  const [todas, setTodas] = useState(false);
  const q = useQuery({ queryKey: ["subidas-precio"], queryFn: () => subidasPrecio(7), staleTime: 5 * 60_000 });
  const filas = q.data ?? [];
  if (filas.length === 0) return null;
  const visibles = todas ? filas : filas.slice(0, 5);
  return (
    <div className="rounded-lg border p-4 space-y-2">
      <p className="font-medium flex items-center gap-2">
        <TrendingUp className="h-4 w-4 text-destructive" /> Subieron de precio esta semana
        <span className="text-sm font-normal text-muted-foreground">· frente a las últimas compras del mismo producto</span>
      </p>
      <div className="divide-y">
        {visibles.map((x) => (
          <button
            key={`${x.ingrediente_id}-${x.factura_id}-${x.descripcion}`}
            type="button"
            onClick={() => onAbrir(x.factura_id)}
            className="w-full py-2 text-left text-sm flex items-center gap-3 hover:bg-muted/40"
          >
            <span className="min-w-0 flex-1">
              <span className="font-medium">{x.insumo}</span>
              <span className="block text-xs text-muted-foreground truncate">
                {x.descripcion} · {x.proveedor} · {formatFecha(x.fecha)}
              </span>
            </span>
            <span className="text-right text-xs text-muted-foreground tabular-nums shrink-0">
              {formatCOP(x.costo_referencia)} → {formatCOP(x.costo_actual)} por {x.unidad}
            </span>
            {x.revisar ? (
              <span className="inline-flex items-center gap-1 text-xs text-warning shrink-0">
                <AlertTriangle className="h-3.5 w-3.5" /> Revisar unidad
              </span>
            ) : (
              <span className="text-sm font-medium text-destructive tabular-nums shrink-0 w-14 text-right">+{formatNumero(Math.round(x.cambio * 100))} %</span>
            )}
          </button>
        ))}
      </div>
      {filas.length > 5 && (
        <Button variant="link" size="sm" className="h-auto p-0" onClick={() => setTodas((t) => !t)}>
          {todas ? "Ver menos" : `Ver las ${filas.length}`}
        </Button>
      )}
    </div>
  );
}

export function FacturasCompra() {
  const [soloPendientes, setSoloPendientes] = useState(false);
  const [buscar, setBuscar] = useState("");
  const [abierta, setAbierta] = useState<FacturaCompra | null>(null);
  const q = useQuery({ queryKey: ["facturas-compra", soloPendientes], queryFn: () => facturasCompra(soloPendientes) });
  const filas = useMemo(() => {
    const t = buscar.trim().toLowerCase();
    return (q.data ?? []).filter((f) => !t || `${f.proveedor} ${f.numero} ${f.nit}`.toLowerCase().includes(t));
  }, [q.data, buscar]);

  return (
    <div className="space-y-4">
      <Conexion />
      <SubidasPrecio onAbrir={(id) => setAbierta((q.data ?? []).find((f) => f.id === id) ?? null)} />
      <div className="flex flex-col sm:flex-row gap-3 sm:items-center justify-between">
        <Input placeholder="Buscar proveedor, número o NIT" value={buscar} onChange={(e) => setBuscar(e.target.value)} className="sm:max-w-xs" />
        <div className="flex items-center gap-2">
          <Switch id="solo-pend" checked={soloPendientes} onCheckedChange={setSoloPendientes} />
          <Label htmlFor="solo-pend">Solo con productos por asociar</Label>
        </div>
      </div>
      {q.isError ? (
        <EstadoError error={q.error} onRetry={() => q.refetch()} />
      ) : filas.length === 0 ? (
        <p className="text-sm text-muted-foreground py-8 text-center">
          {q.isLoading ? "Cargando…" : "Todavía no hay facturas de compra."}
        </p>
      ) : (
        <div className="rounded-lg border divide-y">
          {filas.map((f) => {
            const est = f.cxp_estado ? ESTADO_CXP[f.cxp_estado] : null;
            return (
              <button key={f.id} type="button" onClick={() => setAbierta(f)} className="w-full text-left p-3 hover:bg-muted/50 flex items-center gap-3">
                <div className="min-w-0 flex-1">
                  <p className="font-medium truncate">
                    {f.proveedor}
                    {f.tipo === "nota_credito" && <span className="ml-2 text-xs text-muted-foreground">(nota crédito)</span>}
                  </p>
                  <p className="text-xs text-muted-foreground">
                    {f.numero} · {f.fecha ? formatFecha(f.fecha) : "—"} · {f.categoria ?? `${f.items} productos`}
                    {f.por_asociar > 0 && <span className="text-warning"> · {f.por_asociar} por asociar</span>}
                  </p>
                </div>
                <div className="text-right shrink-0">
                  <p className="font-medium tabular-nums">{formatCOP(f.total ?? 0)}</p>
                  {est && (
                    <EstadoPunto tono={est.tono} className="text-xs">
                      {est.txt}
                      {f.cxp_estado === "pendiente" && f.vencimiento && ` · ${formatFecha(f.vencimiento)}`}
                    </EstadoPunto>
                  )}
                </div>
              </button>
            );
          })}
        </div>
      )}
      <DetalleFactura f={abierta} onClose={() => setAbierta(null)} />
    </div>
  );
}

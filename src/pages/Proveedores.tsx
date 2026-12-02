import { useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { GitMerge, Pencil, Plus, Search } from "lucide-react";
import { PageHeader } from "@/components/Layout/PageHeader";
import { Button } from "@/components/ui/button";
import { EstadoPunto } from "@/components/Layout/EstadoPunto";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { EstadoError } from "@/components/EstadoError";
import {
  CANALES,
  actualizarProveedor,
  crearProveedor,
  fusionarProveedores,
  listProveedores,
  type Proveedor,
  type ProveedorInput,
} from "@/integrations/supabase/apiProveedores";
import { useCan } from "@/hooks/useCan";
import { confirmar } from "@/lib/confirmar";
import { mensajeError } from "@/lib/errores";
import { cn } from "@/lib/utils";

const VACIO: ProveedorInput = {
  nombre: "", nit: null, canal_pedido: null, contacto: null, telefono: null, correo: null,
  condicion_pago: "contado", dias_credito: 0, dias_entrega: 1, activo: true, notas: null,
};

function FormProveedor({ inicial, id, onClose }: { inicial: ProveedorInput; id: string | null; onClose: () => void }) {
  const qc = useQueryClient();
  const [f, setF] = useState<ProveedorInput>(inicial);
  const set = <K extends keyof ProveedorInput>(k: K, v: ProveedorInput[K]) => setF((s) => ({ ...s, [k]: v }));
  const guardar = useMutation({
    mutationFn: () => (id ? actualizarProveedor(id, f) : crearProveedor(f)),
    onSuccess: () => {
      toast.success(id ? "Proveedor actualizado" : "Proveedor creado");
      qc.invalidateQueries({ queryKey: ["proveedores"] });
      onClose();
    },
    onError: (e) => toast.error("No se pudo guardar", { description: mensajeError(e) }),
  });
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-w-lg">
        <DialogHeader>
          <DialogTitle>{id ? "Editar proveedor" : "Nuevo proveedor"}</DialogTitle>
        </DialogHeader>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div className="space-y-1 sm:col-span-2">
            <Label htmlFor="pv-nombre" className="text-xs">Nombre</Label>
            <Input id="pv-nombre" value={f.nombre} onChange={(e) => set("nombre", e.target.value)} />
          </div>
          <div className="space-y-1">
            <Label htmlFor="pv-nit" className="text-xs">NIT</Label>
            <Input id="pv-nit" value={f.nit ?? ""} onChange={(e) => set("nit", e.target.value)} />
          </div>
          <div className="space-y-1">
            <Label className="text-xs">Cómo se le pide</Label>
            <Select value={f.canal_pedido ?? ""} onValueChange={(v) => set("canal_pedido", v as ProveedorInput["canal_pedido"])}>
              <SelectTrigger><SelectValue placeholder="Elegir" /></SelectTrigger>
              <SelectContent>{CANALES.map((c) => <SelectItem key={c.value} value={c.value}>{c.label}</SelectItem>)}</SelectContent>
            </Select>
          </div>
          <div className="space-y-1">
            <Label htmlFor="pv-contacto" className="text-xs">Contacto</Label>
            <Input id="pv-contacto" value={f.contacto ?? ""} onChange={(e) => set("contacto", e.target.value)} />
          </div>
          <div className="space-y-1">
            <Label htmlFor="pv-tel" className="text-xs">Teléfono / WhatsApp</Label>
            <Input id="pv-tel" inputMode="tel" value={f.telefono ?? ""} onChange={(e) => set("telefono", e.target.value)} />
          </div>
          <div className="space-y-1 sm:col-span-2">
            <Label htmlFor="pv-correo" className="text-xs">Correo</Label>
            <Input id="pv-correo" type="email" value={f.correo ?? ""} onChange={(e) => set("correo", e.target.value)} />
          </div>
          <div className="space-y-1">
            <Label className="text-xs">Pago</Label>
            <Select value={f.condicion_pago} onValueChange={(v) => set("condicion_pago", v as ProveedorInput["condicion_pago"])}>
              <SelectTrigger><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="contado">De contado</SelectItem>
                <SelectItem value="credito">A crédito</SelectItem>
              </SelectContent>
            </Select>
          </div>
          {f.condicion_pago === "credito" ? (
            <div className="space-y-1">
              <Label htmlFor="pv-credito" className="text-xs">Días de crédito</Label>
              <Input id="pv-credito" type="number" min={0} value={f.dias_credito} onChange={(e) => set("dias_credito", Number(e.target.value) || 0)} />
            </div>
          ) : <div className="hidden sm:block" />}
          <div className="space-y-1">
            <Label htmlFor="pv-entrega" className="text-xs">Días que tarda en entregar</Label>
            <Input id="pv-entrega" type="number" min={0} value={f.dias_entrega} onChange={(e) => set("dias_entrega", Number(e.target.value) || 0)} />
          </div>
          <div className="flex items-center gap-2 pt-5">
            <Switch id="pv-activo" checked={f.activo} onCheckedChange={(v) => set("activo", v)} />
            <Label htmlFor="pv-activo" className="text-sm">Activo</Label>
          </div>
          <div className="space-y-1 sm:col-span-2">
            <Label htmlFor="pv-notas" className="text-xs">Notas</Label>
            <Textarea id="pv-notas" rows={2} value={f.notas ?? ""} onChange={(e) => set("notas", e.target.value)} />
          </div>
        </div>
        <DialogFooter>
          <Button variant="ghost" onClick={onClose}>Cancelar</Button>
          <Button disabled={!f.nombre.trim() || guardar.isPending} onClick={() => guardar.mutate()}>Guardar</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function FusionarDialog({ origen, todos, onClose }: { origen: Proveedor; todos: Proveedor[]; onClose: () => void }) {
  const qc = useQueryClient();
  const [destino, setDestino] = useState("");
  const dest = todos.find((p) => p.id === destino);
  const fusionar = useMutation({
    mutationFn: () => fusionarProveedores(origen.id, destino),
    onSuccess: () => {
      toast.success(`"${origen.nombre}" quedó dentro de "${dest?.nombre}"`);
      qc.invalidateQueries({ queryKey: ["proveedores"] });
      onClose();
    },
    onError: (e) => toast.error("No se pudo fusionar", { description: mensajeError(e) }),
  });
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>Fusionar "{origen.nombre}"</DialogTitle>
        </DialogHeader>
        <p className="text-sm text-muted-foreground">
          Si es el mismo proveedor escrito distinto: sus {origen.insumos} insumos y {origen.movimientos} movimientos pasan al que elijas, y este se elimina.
        </p>
        <Select value={destino} onValueChange={setDestino}>
          <SelectTrigger><SelectValue placeholder="Es el mismo que…" /></SelectTrigger>
          <SelectContent>
            {todos.filter((p) => p.id !== origen.id).map((p) => <SelectItem key={p.id} value={p.id}>{p.nombre}</SelectItem>)}
          </SelectContent>
        </Select>
        <DialogFooter>
          <Button variant="ghost" onClick={onClose}>Cancelar</Button>
          <Button
            disabled={!destino || fusionar.isPending}
            onClick={async () => {
              if (await confirmar({ title: `¿Fusionar "${origen.nombre}" en "${dest?.nombre}"?`, description: "No se puede deshacer.", confirmText: "Fusionar", destructive: true }))
                fusionar.mutate();
            }}
          >
            Fusionar
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/** F2.2.1 · un solo listado de proveedores, con cómo se les pide, cómo se les paga y cuánto tardan. */
export default function ProveedoresPage() {
  const can = useCan();
  const puedeEditar = can(["admin", "compras", "finanzas"]);
  const [busca, setBusca] = useState("");
  const [editando, setEditando] = useState<{ id: string | null; inicial: ProveedorInput } | null>(null);
  const [fusionando, setFusionando] = useState<Proveedor | null>(null);
  const { data = [], isLoading, error, refetch } = useQuery({ queryKey: ["proveedores"], queryFn: listProveedores });

  const lista = useMemo(() => {
    const q = busca.trim().toLowerCase();
    return q ? data.filter((p) => p.nombre.toLowerCase().includes(q) || (p.nit ?? "").includes(q)) : data;
  }, [data, busca]);
  const incompletos = data.filter((p) => p.activo && (!p.canal_pedido || !p.telefono)).length;
  const canal = (c: string | null) => CANALES.find((x) => x.value === c)?.label ?? "—";

  return (
    <div className="space-y-6">
      <PageHeader
        title="Proveedores"
        description="A quién se le compra, cómo se le pide, cómo se le paga y cuánto tarda."
        actions={puedeEditar ? <Button size="sm" onClick={() => setEditando({ id: null, inicial: VACIO })}><Plus className="mr-1 h-4 w-4" />Nuevo proveedor</Button> : undefined}
      />
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
        <div className="relative w-full max-w-xs">
          <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
          <Input className="h-9 pl-9" aria-label="Buscar proveedor" placeholder="Buscar por nombre o NIT" value={busca} onChange={(e) => setBusca(e.target.value)} />
        </div>
        {incompletos > 0 && <p className="text-[13px] text-warning">{incompletos} sin teléfono o sin forma de pedido: complétalos para generar pedidos.</p>}
      </div>
      {error ? (
        <EstadoError titulo="No se pudieron cargar los proveedores" error={error} onRetry={() => refetch()} />
      ) : isLoading ? (
        <p className="py-10 text-center text-sm text-muted-foreground">Cargando…</p>
      ) : (
        <div>
          {/* Encabezado de columnas (solo PC) */}
          <div className="hidden grid-cols-[minmax(0,1fr)_120px_140px_90px_90px_80px] items-center gap-4 border-b border-border px-2 pb-2 text-[12px] text-muted-foreground md:grid">
            <span>Proveedor</span>
            <span>Pedido</span>
            <span>Pago</span>
            <span>Entrega</span>
            <span className="text-right">Insumos</span>
            <span />
          </div>
          <ul>
            {lista.map((p) => {
              const abrir = () => puedeEditar && setEditando({ id: p.id, inicial: { ...p } });
              return (
                <li
                  key={p.id}
                  role={puedeEditar ? "button" : undefined}
                  tabIndex={puedeEditar ? 0 : undefined}
                  onClick={abrir}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" && e.target === e.currentTarget) abrir();
                  }}
                  className={cn(
                    "group flex items-center gap-3 border-b border-border px-2 py-2.5 transition-colors md:grid md:grid-cols-[minmax(0,1fr)_120px_140px_90px_90px_80px] md:gap-4",
                    puedeEditar && "cursor-pointer hover:bg-muted/40 focus-visible:bg-muted/40 focus-visible:outline-none",
                    !p.activo && "opacity-60"
                  )}
                >
                  <div className="min-w-0 flex-1">
                    <p className="flex items-center gap-2 truncate text-[14px] font-medium text-foreground">
                      {p.nombre}
                      {!p.activo && <EstadoPunto tono="muted">Inactivo</EstadoPunto>}
                    </p>
                    <p className="truncate text-[12px] text-muted-foreground">
                      {[p.nit && `NIT ${p.nit}`, p.contacto, p.telefono].filter(Boolean).join(" · ") || "Sin datos de contacto"}
                    </p>
                    {/* Celular: pedido, pago y entrega debajo */}
                    <p className="truncate text-[12px] text-muted-foreground md:hidden">
                      {canal(p.canal_pedido)} · {p.condicion_pago === "credito" ? `crédito ${p.dias_credito} días` : "contado"} · entrega {p.dias_entrega} {p.dias_entrega === 1 ? "día" : "días"} · {p.insumos} insumos
                    </p>
                  </div>
                  <span className="hidden text-[13px] text-muted-foreground md:block">{canal(p.canal_pedido)}</span>
                  <span className="hidden text-[13px] text-muted-foreground md:block">{p.condicion_pago === "credito" ? `Crédito ${p.dias_credito} días` : "Contado"}</span>
                  <span className="hidden text-[13px] text-muted-foreground md:block">{p.dias_entrega} {p.dias_entrega === 1 ? "día" : "días"}</span>
                  <span className="hidden text-right text-[13px] tabular-nums text-foreground md:block">
                    {p.insumos}
                    {p.principal_de > 0 && <span className="block text-[11.5px] text-muted-foreground">principal de {p.principal_de}</span>}
                  </span>
                  {/* Las acciones no abren la edición: se corta la propagación. */}
                  <div
                    className="flex shrink-0 items-center justify-end gap-0.5 transition-opacity md:opacity-0 md:focus-within:opacity-100 md:group-hover:opacity-100"
                    onClick={(e) => e.stopPropagation()}
                    onKeyDown={(e) => e.stopPropagation()}
                  >
                    {puedeEditar && (
                      <>
                        <Button variant="ghost" size="icon" className="h-8 w-8" aria-label={`Editar ${p.nombre}`} onClick={() => setEditando({ id: p.id, inicial: { ...p } })}>
                          <Pencil className="h-4 w-4 text-muted-foreground" />
                        </Button>
                        <Button variant="ghost" size="icon" className="h-8 w-8" aria-label={`Fusionar ${p.nombre}`} onClick={() => setFusionando(p)}>
                          <GitMerge className="h-4 w-4 text-muted-foreground" />
                        </Button>
                      </>
                    )}
                  </div>
                </li>
              );
            })}
            {lista.length === 0 && (
              <li className="border-b border-border px-4 py-10 text-center text-sm text-muted-foreground">Ningún proveedor coincide.</li>
            )}
          </ul>
        </div>
      )}
      {editando && <FormProveedor id={editando.id} inicial={editando.inicial} onClose={() => setEditando(null)} />}
      {fusionando && <FusionarDialog origen={fusionando} todos={data} onClose={() => setFusionando(null)} />}
    </div>
  );
}

import { useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { GitMerge, Pencil, Plus, Search } from "lucide-react";
import { PageHeader } from "@/components/Layout/PageHeader";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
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
        kicker="Compras"
        title="Proveedores"
        description="A quién se le compra, cómo se le pide, cómo se le paga y cuánto tarda."
        actions={puedeEditar ? <Button size="sm" onClick={() => setEditando({ id: null, inicial: VACIO })}><Plus className="mr-1 h-4 w-4" />Nuevo proveedor</Button> : undefined}
      />
      <div className="flex flex-wrap items-center gap-3">
        <div className="relative w-full max-w-xs">
          <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
          <Input className="pl-9" placeholder="Buscar por nombre o NIT" value={busca} onChange={(e) => setBusca(e.target.value)} />
        </div>
        {incompletos > 0 && <p className="text-sm text-muted-foreground">{incompletos} sin teléfono o sin forma de pedido: complétalos para generar pedidos.</p>}
      </div>
      {error ? (
        <EstadoError titulo="No se pudieron cargar los proveedores" error={error} onRetry={() => refetch()} />
      ) : isLoading ? (
        <p className="py-10 text-center text-sm text-muted-foreground">Cargando…</p>
      ) : (
        <Card className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-border bg-muted/40 text-left text-xs text-muted-foreground">
                <th className="px-4 py-2 font-medium">Proveedor</th>
                <th className="px-4 py-2 font-medium">Pedido</th>
                <th className="px-4 py-2 font-medium">Pago</th>
                <th className="px-4 py-2 font-medium">Entrega</th>
                <th className="px-4 py-2 text-right font-medium">Insumos</th>
                <th className="px-4 py-2" />
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {lista.map((p) => (
                <tr key={p.id} className={cn(!p.activo && "opacity-60")}>
                  <td className="px-4 py-2">
                    <span className="font-medium">{p.nombre}</span>
                    {!p.activo && <Badge variant="outline" className="ml-2 font-normal">Inactivo</Badge>}
                    <span className="block text-xs text-muted-foreground">{[p.nit && `NIT ${p.nit}`, p.contacto, p.telefono].filter(Boolean).join(" · ") || "Sin datos de contacto"}</span>
                  </td>
                  <td className="px-4 py-2">{canal(p.canal_pedido)}</td>
                  <td className="px-4 py-2">{p.condicion_pago === "credito" ? `Crédito ${p.dias_credito} días` : "Contado"}</td>
                  <td className="px-4 py-2">{p.dias_entrega} {p.dias_entrega === 1 ? "día" : "días"}</td>
                  <td className="px-4 py-2 text-right tabular-nums">
                    {p.insumos}
                    {p.principal_de > 0 && <span className="block text-xs text-muted-foreground">principal de {p.principal_de}</span>}
                  </td>
                  <td className="px-4 py-2 text-right">
                    {puedeEditar && (
                      <div className="flex justify-end gap-1">
                        <Button variant="ghost" size="icon" className="h-8 w-8" aria-label={`Editar ${p.nombre}`} onClick={() => setEditando({ id: p.id, inicial: { ...p } })}>
                          <Pencil className="h-4 w-4" />
                        </Button>
                        <Button variant="ghost" size="icon" className="h-8 w-8" aria-label={`Fusionar ${p.nombre}`} onClick={() => setFusionando(p)}>
                          <GitMerge className="h-4 w-4" />
                        </Button>
                      </div>
                    )}
                  </td>
                </tr>
              ))}
              {lista.length === 0 && (
                <tr><td colSpan={6} className="px-4 py-10 text-center text-muted-foreground">Ningún proveedor coincide.</td></tr>
              )}
            </tbody>
          </table>
        </Card>
      )}
      {editando && <FormProveedor id={editando.id} inicial={editando.inicial} onClose={() => setEditando(null)} />}
      {fusionando && <FusionarDialog origen={fusionando} todos={data} onClose={() => setFusionando(null)} />}
    </div>
  );
}

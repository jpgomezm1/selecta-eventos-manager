import { useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { History, Loader2, Minus, Plus, Search, Trash2, UserPlus, X } from "lucide-react";

import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { useCan } from "@/hooks/useCan";
import { useAuth } from "@/hooks/useAuth";
import {
  agregarConsumo,
  agregarInvitados,
  borrarCargoAdicional,
  catalogoConsumos,
  historialConsumos,
  listCargosAdicionales,
  previaInvitados,
  type ItemCatalogoConsumo,
} from "@/integrations/supabase/apiConsumos";
import { supabase } from "@/integrations/supabase/client";
import { listPerfiles } from "@/integrations/supabase/apiUsuarios";
import { confirmar } from "@/lib/confirmar";
import { mensajeError } from "@/lib/errores";
import { formatCOP } from "@/lib/formato";
import { cn } from "@/lib/utils";

/**
 * Consumos adicionales durante el evento (F1.4.3 · F1.4.4).
 *
 * En el celular del comercial o del encargado: un consumo en tres toques
 * (Agregar → ítem → Registrar). El precio lo pone la base con la lista del
 * cliente; fuera del catálogo solo con motivo. Todo queda en la bitácora.
 * Lo que se carga acá suma al reporte de facturación (lo que se COBRA).
 */

type Modo = null | "catalogo" | "invitados" | "libre";
const TIPO_LABEL: Record<string, string> = { plato: "Plato", menaje: "Menaje", hora_extra: "Hora extra" };

export default function ConsumosPanel({ eventoId, encargadoId }: { eventoId: string; encargadoId?: string | null }) {
  const qc = useQueryClient();
  const can = useCan();
  const { user } = useAuth();
  const puedeEditar = can(["admin", "comercial"]) || (!!encargadoId && encargadoId === user?.id);

  const [modo, setModo] = useState<Modo>(null);
  const [filtro, setFiltro] = useState<"menu" | "plato" | "menaje" | "hora_extra">("menu");
  const [busca, setBusca] = useState("");
  const [sel, setSel] = useState<ItemCatalogoConsumo | null>(null);
  const [cantidad, setCantidad] = useState(1);
  const [precioManual, setPrecioManual] = useState("");
  const [motivo, setMotivo] = useState("");
  const [concepto, setConcepto] = useState("");
  const [invitados, setInvitados] = useState("");
  const [verHistorial, setVerHistorial] = useState(false);

  const { data: cargos = [], isLoading } = useQuery({
    queryKey: ["cargos-adicionales", eventoId],
    queryFn: () => listCargosAdicionales(eventoId),
  });
  const { data: catalogo = [] } = useQuery({
    queryKey: ["catalogo-consumos", eventoId],
    queryFn: () => catalogoConsumos(eventoId),
    enabled: modo === "catalogo",
  });
  const { data: menu = [] } = useQuery({
    queryKey: ["evento-platos", eventoId],
    enabled: modo === "catalogo",
    queryFn: async () => {
      const { data, error } = await supabase.from("evento_requerimiento_platos").select("plato_id").eq("evento_id", eventoId);
      if (error) throw error;
      return (data ?? []).map((d) => d.plato_id as string);
    },
  });
  const nInv = Number(invitados) || 0;
  const { data: previa = [], isFetching: calculando } = useQuery({
    queryKey: ["previa-invitados", eventoId, nInv],
    queryFn: () => previaInvitados(eventoId, nInv),
    enabled: modo === "invitados" && nInv > 0,
  });
  const { data: historial = [] } = useQuery({
    queryKey: ["consumos-historial", eventoId],
    queryFn: () => historialConsumos(eventoId),
    enabled: verHistorial,
  });
  const { data: perfiles = [] } = useQuery({ queryKey: ["perfiles"], queryFn: listPerfiles, enabled: verHistorial });

  const lista = useMemo(() => {
    const q = busca.trim().toLowerCase();
    let base = catalogo;
    if (q) base = catalogo.filter((i) => i.nombre.toLowerCase().includes(q));
    else if (filtro === "menu") base = catalogo.filter((i) => i.tipo === "plato" && menu.includes(i.item_id));
    else base = catalogo.filter((i) => i.tipo === filtro);
    return base.slice(0, 40);
  }, [catalogo, busca, filtro, menu]);

  const cerrar = () => {
    setModo(null);
    setSel(null);
    setBusca("");
    setCantidad(1);
    setPrecioManual("");
    setMotivo("");
    setConcepto("");
    setInvitados("");
  };
  const refrescar = () => {
    qc.invalidateQueries({ queryKey: ["cargos-adicionales", eventoId] });
    qc.invalidateQueries({ queryKey: ["reporte-facturacion", eventoId] });
    qc.invalidateQueries({ queryKey: ["consumos-historial", eventoId] });
  };

  const sinPrecio = sel?.tipo === "hora_extra" && sel.precio == null;
  const registrar = useMutation({
    mutationFn: () =>
      modo === "libre"
        ? agregarConsumo({ eventoId, tipo: "libre", cantidad, concepto, precio: Number(precioManual), motivo })
        : agregarConsumo({
            eventoId,
            tipo: sel!.tipo,
            itemId: sel!.item_id,
            cantidad,
            precio: sinPrecio ? Number(precioManual) : null,
            motivo: sinPrecio ? motivo : undefined,
          }),
    onSuccess: () => {
      refrescar();
      toast.success("Consumo registrado");
      cerrar();
    },
    onError: (e) => toast.error("No se pudo registrar", { description: mensajeError(e) }),
  });

  const registrarInvitados = useMutation({
    mutationFn: () => agregarInvitados(eventoId, nInv),
    onSuccess: (r) => {
      refrescar();
      toast.success(`+${nInv} invitados: ${r.lineas} platos por ${formatCOP(r.total)}`);
      cerrar();
    },
    onError: (e) => toast.error("No se pudo registrar", { description: mensajeError(e) }),
  });

  const eliminar = useMutation({
    mutationFn: (id: string) => borrarCargoAdicional(id),
    onSuccess: () => {
      refrescar();
      toast.success("Consumo eliminado");
    },
    onError: (e) => toast.error("No se pudo eliminar", { description: mensajeError(e) }),
  });

  if (isLoading) return <Skeleton className="h-56 w-full" />;
  const total = cargos.reduce((s, c) => s + c.subtotal, 0);
  const precioSel = sel ? (sinPrecio ? Number(precioManual) || 0 : sel.precio ?? 0) : 0;
  const totalPrevia = previa.reduce((s, l) => s + l.subtotal, 0);
  const nombreDe = (id: string | null) => perfiles.find((p) => p.user_id === id)?.nombre ?? "alguien";

  const Cantidad = (
    <div className="flex items-center gap-2">
      <Button type="button" variant="outline" size="icon" className="h-11 w-11" aria-label="Menos" onClick={() => setCantidad((c) => Math.max(1, c - 1))}>
        <Minus className="h-4 w-4" />
      </Button>
      <Input aria-label="Cantidad" inputMode="numeric" className="h-11 w-20 text-center text-base tabular-nums" value={cantidad}
        onChange={(e) => setCantidad(Math.max(1, Number(e.target.value.replace(/\D/g, "")) || 1))} />
      <Button type="button" variant="outline" size="icon" className="h-11 w-11" aria-label="Más" onClick={() => setCantidad((c) => c + 1)}>
        <Plus className="h-4 w-4" />
      </Button>
    </div>
  );

  return (
    <section className="space-y-5">
      <div className="flex items-end justify-between gap-4">
        <div>
          <h2 className="text-[15px] font-semibold text-foreground">Consumos adicionales</h2>
          <p className="text-[13px] text-muted-foreground">
            Lo que se consumió de más y hay que cobrarle al cliente, con el precio de su lista.
          </p>
        </div>
        {puedeEditar && !modo && (
          <Button size="sm" className="shrink-0" onClick={() => setModo("catalogo")}>
            <Plus className="mr-1.5 h-4 w-4" />
            Agregar
          </Button>
        )}
      </div>

      {modo && (
        <div className="space-y-4 rounded-lg border border-border p-4">
          <div className="flex items-center justify-between">
            <div className="flex flex-wrap gap-1.5" role="group" aria-label="Tipo de consumo">
              <Button size="sm" variant={modo === "catalogo" ? "secondary" : "ghost"} onClick={() => { setModo("catalogo"); setSel(null); }}>Catálogo</Button>
              <Button size="sm" variant={modo === "invitados" ? "secondary" : "ghost"} onClick={() => setModo("invitados")}>
                <UserPlus className="mr-1 h-4 w-4" />Invitados adicionales
              </Button>
              <Button size="sm" variant={modo === "libre" ? "secondary" : "ghost"} onClick={() => setModo("libre")}>Otro (con motivo)</Button>
            </div>
            <Button variant="ghost" size="icon" aria-label="Cerrar" onClick={cerrar}><X className="h-4 w-4" /></Button>
          </div>

          {modo === "catalogo" && !sel && (
            <div className="space-y-2">
              <div className="relative">
                <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
                <Input aria-label="Buscar en el catálogo" className="h-11 pl-9" placeholder="Buscar plato, bebida, menaje o cargo…" value={busca} onChange={(e) => setBusca(e.target.value)} />
              </div>
              {!busca && (
                <div className="flex flex-wrap gap-1.5">
                  {([["menu", "Del menú"], ["plato", "Platos y bebidas"], ["menaje", "Menaje"], ["hora_extra", "Hora extra"]] as const).map(([k, l]) => (
                    <Button key={k} size="sm" variant={filtro === k ? "secondary" : "outline"} className="h-8" onClick={() => setFiltro(k)}>{l}</Button>
                  ))}
                </div>
              )}
              {lista.length === 0 ? (
                <p className="py-4 text-center text-sm text-muted-foreground">
                  {filtro === "menu" && !busca ? "El evento no tiene platos en el menú: busca en el catálogo." : "Sin resultados."}
                </p>
              ) : (
                <ul className="max-h-80 divide-y divide-border overflow-y-auto rounded-md border border-border">
                  {lista.map((i) => (
                    <li key={`${i.tipo}-${i.item_id}`}>
                      <button type="button" onClick={() => { setSel(i); setCantidad(1); }}
                        className="flex w-full items-center justify-between gap-2 px-3 py-3 text-left text-sm hover:bg-accent focus-visible:bg-accent focus-visible:outline-none">
                        <span className="min-w-0">
                          <span className="block truncate">{i.nombre}</span>
                          <span className="text-xs text-muted-foreground">{TIPO_LABEL[i.tipo]}{i.detalle ? ` · ${i.detalle}` : ""}</span>
                        </span>
                        <span className="shrink-0 text-xs tabular-nums text-muted-foreground">{i.precio == null ? "precio a mano" : formatCOP(i.precio)}</span>
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          )}

          {modo === "catalogo" && sel && (
            <div className="space-y-3">
              <div className="flex items-center justify-between gap-2 rounded-md border border-border px-3 py-2">
                <span className="min-w-0">
                  <span className="block truncate font-medium">{sel.nombre}</span>
                  <span className="text-xs text-muted-foreground">{sinPrecio ? "Cargo por evento: escribe el precio de la hora" : `${formatCOP(sel.precio ?? 0)} c/u · precio de lista del cliente`}</span>
                </span>
                <Button variant="ghost" size="sm" onClick={() => setSel(null)}>Cambiar</Button>
              </div>
              {sinPrecio && (
                <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                  <div className="space-y-1">
                    <Label htmlFor="c-precio" className="text-xs">Precio de la hora *</Label>
                    <Input id="c-precio" inputMode="numeric" className="h-11" value={precioManual} onChange={(e) => setPrecioManual(e.target.value.replace(/\D/g, ""))} />
                  </div>
                  <div className="space-y-1">
                    <Label htmlFor="c-motivo" className="text-xs">Motivo *</Label>
                    <Input id="c-motivo" className="h-11" value={motivo} onChange={(e) => setMotivo(e.target.value)} />
                  </div>
                </div>
              )}
              <div className="flex flex-wrap items-center justify-between gap-3">
                {Cantidad}
                <Button className="h-11" disabled={registrar.isPending || (sinPrecio && (!precioManual || !motivo.trim()))} onClick={() => registrar.mutate()}>
                  {registrar.isPending && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
                  Registrar {formatCOP(cantidad * precioSel)}
                </Button>
              </div>
            </div>
          )}

          {modo === "invitados" && (
            <div className="space-y-3">
              <div className="flex flex-wrap items-end gap-3">
                <div className="space-y-1">
                  <Label htmlFor="c-inv" className="text-xs">¿Cuántos invitados de más?</Label>
                  <Input id="c-inv" inputMode="numeric" className="h-11 w-28 text-center text-base" value={invitados} onChange={(e) => setInvitados(e.target.value.replace(/\D/g, ""))} />
                </div>
                <p className="pb-2 text-xs text-muted-foreground">Se suman los platos del menú por persona, a precio de lista.</p>
              </div>
              {nInv > 0 && (
                calculando ? (
                  <p className="text-sm text-muted-foreground">Calculando…</p>
                ) : previa.length === 0 ? (
                  <p className="text-sm text-warning">El evento no tiene menú o número de invitados: no se puede calcular por persona.</p>
                ) : (
                  <ul className="divide-y divide-border rounded-md border border-border text-sm">
                    {previa.map((l) => (
                      <li key={l.plato_id} className="flex items-center justify-between gap-2 px-3 py-2">
                        <span className="min-w-0 truncate">{l.nombre}</span>
                        <span className="shrink-0 tabular-nums text-muted-foreground">{l.cantidad} × {formatCOP(l.precio)} = {formatCOP(l.subtotal)}</span>
                      </li>
                    ))}
                    <li className="flex items-center justify-between px-3 py-2 font-medium">
                      <span>Total</span><span className="tabular-nums">{formatCOP(totalPrevia)}</span>
                    </li>
                  </ul>
                )
              )}
              <div className="flex justify-end">
                <Button className="h-11" disabled={!nInv || previa.length === 0 || registrarInvitados.isPending} onClick={() => registrarInvitados.mutate()}>
                  {registrarInvitados.isPending && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
                  Agregar {nInv || ""} invitados
                </Button>
              </div>
            </div>
          )}

          {modo === "libre" && (
            <div className="space-y-3">
              <div className="space-y-1">
                <Label htmlFor="c-concepto" className="text-xs">¿Qué se consumió? *</Label>
                <Input id="c-concepto" className="h-11" value={concepto} onChange={(e) => setConcepto(e.target.value)} placeholder="Ej: hielo extra de un proveedor" />
              </div>
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                <div className="space-y-1">
                  <Label htmlFor="c-precio-libre" className="text-xs">Precio unitario *</Label>
                  <Input id="c-precio-libre" inputMode="numeric" className="h-11" value={precioManual} onChange={(e) => setPrecioManual(e.target.value.replace(/\D/g, ""))} />
                </div>
                <div className="space-y-1">
                  <Label htmlFor="c-motivo-libre" className="text-xs">Motivo (no está en el catálogo) *</Label>
                  <Input id="c-motivo-libre" className="h-11" value={motivo} onChange={(e) => setMotivo(e.target.value)} />
                </div>
              </div>
              <div className="flex flex-wrap items-center justify-between gap-3">
                {Cantidad}
                <Button className="h-11" disabled={!concepto.trim() || precioManual === "" || !motivo.trim() || registrar.isPending} onClick={() => registrar.mutate()}>
                  Registrar {formatCOP(cantidad * (Number(precioManual) || 0))}
                </Button>
              </div>
            </div>
          )}
        </div>
      )}

      {cargos.length === 0 ? (
        <p className="py-6 text-[13px] text-muted-foreground">Todavía no hay consumos adicionales en este evento.</p>
      ) : (
        <div className="divide-y divide-border border-y border-border">
          {cargos.map((c) => (
            <div key={c.id} className="flex items-center gap-3 py-2">
              <div className="min-w-0 flex-1">
                <p className="truncate text-[14px] font-medium text-foreground">{c.concepto}</p>
                <p className="text-[12px] tabular-nums text-muted-foreground">
                  {c.cantidad} × {formatCOP(c.precio_unitario)} ·{" "}
                  {new Date(c.ocurrido_at).toLocaleString("es-CO", { day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit" })}
                  {c.notas && ` · ${c.notas}`}
                </p>
              </div>
              <span className="shrink-0 text-[14px] font-medium tabular-nums text-foreground">{formatCOP(c.subtotal)}</span>
              {puedeEditar && (
                <Button variant="ghost" size="icon" className="h-11 w-11 text-muted-foreground hover:text-destructive sm:h-9 sm:w-9" aria-label={`Eliminar ${c.concepto}`} disabled={eliminar.isPending}
                  onClick={async () => {
                    if (await confirmar({ title: `¿Eliminar "${c.concepto}" (${formatCOP(c.subtotal)})?`, description: "Queda registrado en el historial.", destructive: true }))
                      eliminar.mutate(c.id);
                  }}>
                  <Trash2 className="h-4 w-4" />
                </Button>
              )}
            </div>
          ))}
          <div className="flex items-center justify-between py-3">
            <span className="text-[13px] font-medium text-foreground">Total a sumar a la factura</span>
            <span className="text-[15px] font-semibold tabular-nums text-foreground">{formatCOP(total)}</span>
          </div>
        </div>
      )}

      <div>
        <Button variant="ghost" size="sm" className="-ml-3 text-muted-foreground" onClick={() => setVerHistorial((v) => !v)}>
          <History className="mr-2 h-4 w-4" />
          {verHistorial ? "Ocultar historial" : "Historial de cambios"}
        </Button>
        {verHistorial && (
          <ul className="mt-2 space-y-1 text-xs text-muted-foreground">
            {historial.length === 0 && <li>Sin cambios registrados.</li>}
            {historial.map((h, i) => (
              <li key={i} className={cn(h.accion === "borrado" && "text-destructive")}>
                {new Date(h.at).toLocaleString("es-CO", { day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit" })} ·{" "}
                {nombreDe(h.usuario)} {h.accion} “{h.concepto}”
              </li>
            ))}
          </ul>
        )}
      </div>
    </section>
  );
}

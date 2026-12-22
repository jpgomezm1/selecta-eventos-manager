import { formatNumero } from "@/lib/formato";
import { mensajeError } from "@/lib/errores";
import { confirmar } from "@/lib/confirmar";
import { useState, useMemo } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { movimientosList, movimientoCreate, movimientoUpdate, movimientoUpsertItems, movimientoConfirmar, movimientoDelete } from "@/integrations/supabase/apiMenaje";
import { MenajeMovimiento, MenajeMovimientoItem } from "@/types/menaje";
import { Button } from "@/components/ui/button";
import { EstadoPunto, type TonoEstado } from "@/components/Layout/EstadoPunto";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import MovimientoDialog from "./MovimientoDialog";
import { useToast } from "@/hooks/use-toast";
import {
  ArrowUpDown,
  ArrowUp,
  ArrowDown,
  Edit3,
  Trash2,
  Check,
  Clock,
  X,
  Filter,
  Package,
} from "lucide-react";
import { formatLocalDate } from "@/lib/dateLocal";
import { KPI, KPIFila } from "@/components/Layout/PageHeader";

const TONO_COLOR: Record<string, TonoEstado> = { green: "primary", amber: "warning", red: "destructive", gray: "muted" };

type DiscrepancyInfo = {
  totalMerma: number;
  totalFaltante: number;
  hasFaltante: boolean;
};

export default function MovimientosPanel() {
  const qc = useQueryClient();
  const { toast } = useToast();
  const { data, isLoading } = useQuery({ queryKey: ["movimientos"], queryFn: movimientosList });

  const [open, setOpen] = useState(false);
  const [editing, setEditing] = useState<(MenajeMovimiento & { items: MenajeMovimientoItem[] }) | null>(null);
  const [filterTipo, setFilterTipo] = useState("");
  const [filterEstado, setFilterEstado] = useState("");

  // Compute discrepancy info for ingresos by cross-referencing with their matching salida
  const discrepancyMap = useMemo(() => {
    const map = new Map<string, DiscrepancyInfo>();
    if (!data) return map;

    // Build a lookup of salidas by evento_id+reserva_id. Puede haber más de
    // una salida confirmada por reserva (despachos parciales), así que
    // concatenamos todas las items en vez de pisar la última con la anterior.
    const salidaMap = new Map<string, MenajeMovimientoItem[]>();
    for (const m of data) {
      if (m.tipo === "salida" && m.estado === "confirmado" && m.evento_id) {
        const key = `${m.evento_id}|${m.reserva_id ?? ""}`;
        const existing = salidaMap.get(key) ?? [];
        salidaMap.set(key, [...existing, ...m.items]);
      }
    }

    // For each ingreso, compute discrepancy against its matching salida.
    // Skip cancelados — su discrepancia no representa un evento real.
    for (const m of data) {
      if (m.tipo !== "ingreso" || !m.evento_id || m.estado === "cancelado") continue;

      const key = `${m.evento_id}|${m.reserva_id ?? ""}`;
      const salidaItems = salidaMap.get(key);
      if (!salidaItems) continue;

      // Build dispatched quantities map
      const despachado = new Map<string, number>();
      for (const si of salidaItems) {
        despachado.set(si.menaje_id, (despachado.get(si.menaje_id) || 0) + si.cantidad);
      }

      let totalMerma = 0;
      let totalFaltante = 0;

      // Sum merma from ingreso items
      for (const ii of m.items) {
        totalMerma += ii.merma || 0;
        const desp = despachado.get(ii.menaje_id) || 0;
        const faltante = Math.max(0, desp - ii.cantidad - (ii.merma || 0));
        totalFaltante += faltante;
      }

      // Items that were dispatched but not returned at all
      for (const [menajeId, cantDesp] of despachado) {
        if (!m.items.some((ii) => ii.menaje_id === menajeId)) {
          totalFaltante += cantDesp;
        }
      }

      map.set(m.id, { totalMerma, totalFaltante, hasFaltante: totalFaltante > 0 });
    }

    return map;
  }, [data]);

  // Filtrar movimientos
  const filteredData = (data ?? []).filter(mov => {
    const matchesTipo = !filterTipo || mov.tipo === filterTipo;
    const matchesEstado = !filterEstado || mov.estado === filterEstado;
    return matchesTipo && matchesEstado;
  });

  // Estadísticas. Excluyen cancelados: representan movimientos reales (no descartados).
  const stats = {
    total: data?.filter(m => m.estado !== 'cancelado').length ?? 0,
    ingresos: data?.filter(m => m.tipo === 'ingreso' && m.estado !== 'cancelado').length ?? 0,
    salidas: data?.filter(m => m.tipo === 'salida' && m.estado !== 'cancelado').length ?? 0,
    pendientes: data?.filter(m => m.estado === 'borrador').length ?? 0
  };

  const handleNew = (tipo: "salida" | "ingreso") => {
    setEditing({
      id: "",
      tipo,
      fecha: new Date().toISOString().slice(0, 10),
      estado: "borrador",
      evento_id: null,
      reserva_id: null,
      notas: "",
      items: [],
    });
    setOpen(true);
  };

  const handleEdit = (movimiento: MenajeMovimiento & { items: MenajeMovimientoItem[] }) => {
    setEditing(movimiento);
    setOpen(true);
  };

  const handleSave = async (mov: MenajeMovimiento, items: Array<{ menaje_id: string; cantidad: number; merma?: number; nota?: string }>) => {
    try {
      let id = mov.id;
      if (!id) {
        const created = await movimientoCreate(
          {
            tipo: mov.tipo,
            fecha: mov.fecha,
            estado: mov.estado,
            evento_id: mov.evento_id ?? null,
            reserva_id: mov.reserva_id ?? null,
            notas: mov.notas ?? null,
          },
          items
        );
        id = created.id;
      } else {
        await movimientoUpdate(id, {
          tipo: mov.tipo,
          fecha: mov.fecha,
          estado: mov.estado,
          evento_id: mov.evento_id ?? null,
          reserva_id: mov.reserva_id ?? null,
          notas: mov.notas ?? null,
        });
        await movimientoUpsertItems(id, items);
      }

      toast({
        title: "¡Movimiento guardado!",
        description: `El ${mov.tipo} se registró correctamente en el sistema.`
      });
      setOpen(false);
      setEditing(null);
      qc.invalidateQueries({ queryKey: ["movimientos"] });
      qc.invalidateQueries({ queryKey: ["salidas-confirmadas"] });
    } catch (e) {
      toast({ title: "Error", description: mensajeError(e), variant: "destructive" });
    }
  };

  const confirmMut = useMutation({
    mutationFn: (id: string) => movimientoConfirmar(id),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["movimientos"] });
      qc.invalidateQueries({ queryKey: ["salidas-confirmadas"] });
      toast({
        title: "Movimiento confirmado",
        description: "El stock se ha actualizado correctamente."
      });
    },
    onError: (e) => toast({ title: "Error", description: mensajeError(e), variant: "destructive" }),
  });

  const deleteMut = useMutation({
    mutationFn: (id: string) => movimientoDelete(id),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["movimientos"] });
      qc.invalidateQueries({ queryKey: ["salidas-confirmadas"] });
      toast({
        title: "Movimiento eliminado",
        description: "El registro se removió del sistema."
      });
    },
    onError: (e) => toast({ title: "Error", description: mensajeError(e), variant: "destructive" }),
  });

  const getEstadoBadge = (estado: string) => {
    switch (estado) {
      case "confirmado":
        return { color: "green", icon: Check, label: "Confirmado" };
      case "borrador":
        return { color: "amber", icon: Clock, label: "Borrador" };
      case "cancelado":
        return { color: "red", icon: X, label: "Cancelado" };
      default:
        return { color: "gray", icon: Clock, label: estado };
    }
  };

  const getTipoBadge = (tipo: string) => {
    switch (tipo) {
      case "ingreso":
        return { color: "green", icon: ArrowUp, label: "Ingreso" };
      case "salida":
        return { color: "red", icon: ArrowDown, label: "Salida" };
      default:
        return { color: "gray", icon: ArrowUpDown, label: tipo };
    }
  };

  return (
    <div className="space-y-6">
      <KPIFila>
        <KPI kicker="Total movimientos" value={stats.total} />
        <KPI kicker="Ingresos" value={stats.ingresos} />
        <KPI kicker="Salidas" value={stats.salidas} />
        <KPI
          kicker="Pendientes"
          value={stats.pendientes}
          tone={stats.pendientes > 0 ? "warning" : "neutral"}
        />
      </KPIFila>

      {/* Toolbar */}
      <div className="flex flex-col-reverse gap-3 md:flex-row md:items-center md:justify-between">
        <div className="flex gap-2 [&>*]:flex-1 md:[&>*]:flex-none">
          <Button onClick={() => handleNew("salida")} size="sm" className="h-11 gap-1.5 md:h-9">
            <ArrowDown className="h-4 w-4" />
            Nueva salida
          </Button>
          <Button variant="outline" onClick={() => handleNew("ingreso")} size="sm" className="h-11 gap-1.5 md:h-9">
            <ArrowUp className="h-4 w-4" />
            Nuevo ingreso
          </Button>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Filter className="h-4 w-4 text-muted-foreground" />
          <select
            value={filterTipo}
            onChange={(e) => setFilterTipo(e.target.value)}
            className="h-10 rounded-md border border-input bg-background px-3 text-sm md:h-9 focus:outline-none focus:ring-2 focus:ring-ring"
          >
            <option value="">Todos los tipos</option>
            <option value="ingreso">Ingresos</option>
            <option value="salida">Salidas</option>
          </select>
          <select
            value={filterEstado}
            onChange={(e) => setFilterEstado(e.target.value)}
            className="h-10 rounded-md border border-input bg-background px-3 text-sm md:h-9 focus:outline-none focus:ring-2 focus:ring-ring"
          >
            <option value="">Todos los estados</option>
            <option value="borrador">Borrador</option>
            <option value="confirmado">Confirmado</option>
            <option value="cancelado">Cancelado</option>
          </select>
          <span className="text-[12.5px] tabular-nums text-muted-foreground">
            {filteredData.length} registros
          </span>
        </div>
      </div>

      {/* Tabla de movimientos */}
      {/* Celular: filas apiladas (la tabla es para computador) */}
      <div className="border-t border-border md:hidden">
        {isLoading ? (
          <p className="py-10 text-center text-sm text-muted-foreground">Cargando movimientos…</p>
        ) : filteredData.length === 0 ? (
          <p className="border-b border-border py-10 text-center text-sm text-muted-foreground">No hay movimientos.</p>
        ) : (
          filteredData.map((m) => {
            const estadoBadge = getEstadoBadge(m.estado);
            const tipoBadge = getTipoBadge(m.tipo);
            const disc = discrepancyMap.get(m.id);
            return (
              <div key={m.id} className="space-y-1.5 border-b border-border px-1 py-3">
                <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[12.5px]">
                  <span className="tabular-nums text-muted-foreground">{formatLocalDate(m.fecha)}</span>
                  <span className="text-muted-foreground">{tipoBadge.label}</span>
                  <EstadoPunto tono={TONO_COLOR[estadoBadge.color]}>{estadoBadge.label}</EstadoPunto>
                </div>
                {m.nombre_evento && <p className="text-[15px] font-medium text-foreground">{m.nombre_evento}</p>}
                {m.items.length > 0 && (
                  <ul className="space-y-0.5 text-[13px] text-foreground">
                    {m.items.slice(0, 3).map((item, idx) => (
                      <li key={idx}>{item.menaje?.nombre ?? "Elemento"} <span className="tabular-nums text-muted-foreground">×{formatNumero(item.cantidad)}</span></li>
                    ))}
                    {m.items.length > 3 && <li className="text-xs text-muted-foreground">+{m.items.length - 3} más…</li>}
                  </ul>
                )}
                {m.tipo === "ingreso" && disc && (disc.hasFaltante || disc.totalMerma > 0) && (
                  <p className="text-[13px] text-destructive">
                    {[disc.hasFaltante && `Faltante: ${disc.totalFaltante}`, disc.totalMerma > 0 && `Merma: ${disc.totalMerma}`].filter(Boolean).join(" · ")}
                  </p>
                )}
                {m.notas && <p className="text-[13px] text-muted-foreground">{m.notas}</p>}
                <div className="flex items-center justify-end gap-2 pt-1">
                  <Button size="sm" variant="ghost" className="h-11" onClick={() => handleEdit(m)}>
                    <Edit3 className="mr-1 h-4 w-4" />Editar
                  </Button>
                  {m.estado !== "confirmado" && (
                    <Button
                      size="sm"
                      className="h-11"
                      disabled={confirmMut.isPending}
                      onClick={async () => {
                        if (await confirmar({ title: `¿Confirmar este movimiento de ${m.tipo}?`, description: "Aplica el cambio de stock y no se puede revertir fácilmente.", confirmText: "Confirmar movimiento" })) confirmMut.mutate(m.id);
                      }}
                    >
                      <Check className="mr-1 h-4 w-4" />Confirmar
                    </Button>
                  )}
                </div>
              </div>
            );
          })
        )}
      </div>

      {/* Computador: tabla */}
      <div className="hidden md:block">
        <div>
          <Table>
            <TableHeader>
              <TableRow className="border-border hover:bg-transparent">
                <TableHead className="h-9 text-[12px] font-medium text-muted-foreground">Fecha</TableHead>
                <TableHead className="h-9 text-[12px] font-medium text-muted-foreground">Tipo</TableHead>
                <TableHead className="h-9 text-[12px] font-medium text-muted-foreground">Estado</TableHead>
                <TableHead className="h-9 text-[12px] font-medium text-muted-foreground">Evento</TableHead>
                <TableHead className="h-9 text-[12px] font-medium text-muted-foreground">Elementos</TableHead>
                <TableHead className="h-9 text-[12px] font-medium text-muted-foreground">Resultado</TableHead>
                <TableHead className="h-9 text-[12px] font-medium text-muted-foreground">Notas</TableHead>
                <TableHead className="h-9 w-0"><span className="sr-only">Acciones</span></TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {isLoading ? (
                <TableRow>
                  <TableCell colSpan={8} className="py-12 text-center">
                    <div className="flex flex-col items-center gap-3">
                      <div className="h-8 w-8 animate-pulse rounded-full bg-muted" />
                      <span className="text-sm text-muted-foreground">Cargando movimientos…</span>
                    </div>
                  </TableCell>
                </TableRow>
              ) : filteredData.length === 0 ? (
                <TableRow>
                  <TableCell colSpan={8} className="py-12 text-center">
                    <div className="flex flex-col items-center gap-2">
                      <Package className="h-6 w-6 text-muted-foreground/60" strokeWidth={1.5} />
                      <div>
                        <h3 className="text-[14px] font-medium text-foreground">No hay movimientos</h3>
                        <p className="mt-1 text-sm text-muted-foreground">
                          Comienza registrando entradas y salidas de inventario.
                        </p>
                      </div>
                    </div>
                  </TableCell>
                </TableRow>
              ) : (
                filteredData.map((m) => {
                  const estadoBadge = getEstadoBadge(m.estado);
                  const tipoBadge = getTipoBadge(m.tipo);
                  const TipoIcon = tipoBadge.icon;
                  const disc = discrepancyMap.get(m.id);

                  return (
                    <TableRow key={m.id} className="border-border transition-colors hover:bg-muted/40">
                      <TableCell className="py-2.5">
                        <span className="whitespace-nowrap text-[13px] tabular-nums text-foreground">
                          {formatLocalDate(m.fecha)}
                        </span>
                      </TableCell>

                      <TableCell>
                        <span className="inline-flex items-center gap-1 text-[13px] text-muted-foreground">
                          <TipoIcon className="h-3.5 w-3.5" strokeWidth={1.75} />
                          {tipoBadge.label}
                        </span>
                      </TableCell>

                      <TableCell>
                        <EstadoPunto tono={TONO_COLOR[estadoBadge.color]}>{estadoBadge.label}</EstadoPunto>
                      </TableCell>

                      <TableCell>
                        {(m as { nombre_evento?: string }).nombre_evento ? (
                          <span className="text-[13px] text-foreground">
                            {(m as { nombre_evento?: string }).nombre_evento}
                          </span>
                        ) : (
                          <span className="text-sm text-muted-foreground/60">—</span>
                        )}
                      </TableCell>

                      <TableCell>
                        <div className="min-w-[13rem] max-w-xs">
                          {m.items.length > 0 ? (
                            <div className="space-y-0.5">
                              {m.items.slice(0, 2).map((item, idx) => (
                                <div key={idx} className="text-[13px] text-foreground">
                                  <span>{item.menaje?.nombre ?? "Elemento desconocido"}</span>
                                  <span className="ml-1 text-muted-foreground tabular-nums">
                                    ×{item.cantidad}
                                  </span>
                                </div>
                              ))}
                              {m.items.length > 2 && (
                                <div className="text-xs text-muted-foreground">
                                  +{m.items.length - 2} más…
                                </div>
                              )}
                            </div>
                          ) : (
                            <span className="text-sm text-muted-foreground/60">Sin elementos</span>
                          )}
                        </div>
                      </TableCell>

                      <TableCell>
                        {m.tipo === "ingreso" && disc ? (
                          <div className="flex flex-col gap-1">
                            {disc.hasFaltante && <EstadoPunto tono="destructive">Faltante: {disc.totalFaltante}</EstadoPunto>}
                            {disc.totalMerma > 0 && <EstadoPunto tono="warning">Merma: {disc.totalMerma}</EstadoPunto>}
                            {!disc.hasFaltante && disc.totalMerma === 0 && <EstadoPunto tono="primary">Completo</EstadoPunto>}
                          </div>
                        ) : (
                          <span className="text-sm text-muted-foreground/60">—</span>
                        )}
                      </TableCell>

                      <TableCell>
                        <div className="max-w-xs">
                          {m.notas ? (
                            <span className="block truncate text-sm text-muted-foreground">
                              {m.notas}
                            </span>
                          ) : (
                            <span className="text-sm text-muted-foreground/60">—</span>
                          )}
                        </div>
                      </TableCell>

                      <TableCell className="text-right">
                        <div className="flex items-center justify-end gap-1">
                          <Button
                            size="sm"
                            variant="ghost"
                            onClick={() => handleEdit(m)}
                            className="h-8 w-8 p-0 text-muted-foreground hover:bg-muted hover:text-foreground"
                            aria-label="Editar"
                          >
                            <Edit3 className="h-4 w-4" />
                          </Button>

                          {m.estado !== "confirmado" && (
                            <Button
                              size="sm"
                              onClick={async () => {
                                if (
                                  await confirmar({
                                    title: `¿Confirmar este movimiento de ${m.tipo}?`,
                                    description: "Aplica el cambio de stock y no se puede revertir fácilmente.",
                                    confirmText: "Confirmar movimiento",
                                  })
                                ) {
                                  confirmMut.mutate(m.id);
                                }
                              }}
                              disabled={confirmMut.isPending}
                              className="h-8 gap-1 px-2 text-xs"
                              aria-label="Confirmar"
                            >
                              {confirmMut.isPending ? (
                                <div className="h-3 w-3 animate-spin rounded-full border border-primary-foreground/30 border-t-primary-foreground" />
                              ) : (
                                <Check className="h-3 w-3" />
                              )}
                              <span>Confirmar</span>
                            </Button>
                          )}

                          <Button
                            size="sm"
                            variant="ghost"
                            onClick={async () => {
                              const etiqueta = m.tipo === "ingreso" ? "ingreso" : "salida";
                              const fecha = formatLocalDate(m.fecha);
                              if (await confirmar({ title: `¿Eliminar este movimiento de ${etiqueta} del ${fecha}?`, destructive: true })) {
                                deleteMut.mutate(m.id);
                              }
                            }}
                            disabled={deleteMut.isPending}
                            className="h-8 w-8 p-0 text-muted-foreground hover:bg-destructive/10 hover:text-destructive"
                            aria-label="Eliminar"
                          >
                            <Trash2 className="h-4 w-4" />
                          </Button>
                        </div>
                      </TableCell>
                    </TableRow>
                  );
                })
              )}
            </TableBody>
          </Table>
        </div>
      </div>

      {/* Dialog de movimiento */}
      {editing && (
        <MovimientoDialog
          open={open}
          onOpenChange={setOpen}
          movimiento={editing}
          onSave={handleSave}
        />
      )}
    </div>
  );
}

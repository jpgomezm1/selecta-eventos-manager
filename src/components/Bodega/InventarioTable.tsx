import { ACCESO } from "@/types/roles";
import { mensajeError } from "@/lib/errores";
import { confirmar } from "@/lib/confirmar";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { menajeCatalogoList, menajeCatalogoCreate, menajeCatalogoUpdate, menajeCatalogoDelete } from "@/integrations/supabase/apiMenaje";
import { MenajeCatalogo, TIPOS_BODEGA, type TipoBodega } from "@/types/menaje";
import { FichaBodegaDialog } from "./FichaBodegaDialog";
import { ImportarInventarioDialog } from "./ImportarInventarioDialog";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { EstadoPunto } from "@/components/Layout/EstadoPunto";
import { formatCOP, formatNumero } from "@/lib/formato";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { useState } from "react";
import { useToast } from "@/hooks/use-toast";
import {
  Plus,
  Search,
  Package,
  Trash2,
  Filter,
  Edit3,
  Save,
  X,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { KPI, KPIFila } from "@/components/Layout/PageHeader";
import { useCan } from "@/hooks/useCan";

/** Lo prestado afuera, lo que falta contar y las medidas, bajo el nombre. */
function EstadoExtra({ item }: { item: MenajeCatalogo }) {
  const fuera = item.fuera_bodega ?? 0;
  if (!fuera && !item.por_contar && !item.medidas) return null;
  return (
    <span className="block text-[12px] font-normal">
      {fuera > 0 && (
        <span className="text-warning" title={item.fuera_bodega_nota ?? undefined}>
          {formatNumero(fuera)} fuera de bodega{item.fuera_bodega_nota ? ` (${item.fuera_bodega_nota})` : ""}
        </span>
      )}
      {item.por_contar && <span className="text-warning">{fuera > 0 ? " · " : ""}Por contar</span>}
      {item.medidas && <span className="text-muted-foreground">{fuera > 0 || item.por_contar ? " · " : ""}{item.medidas}</span>}
    </span>
  );
}

export default function InventarioTable() {
  const qc = useQueryClient();
  const { toast } = useToast();
  const can = useCan();
  const puedeGestionar = can(ACCESO.menajeCatalogo);
  const { data, isLoading } = useQuery({ queryKey: ["menaje-catalogo"], queryFn: menajeCatalogoList });

  const [newItem, setNewItem] = useState<Partial<MenajeCatalogo>>({
    nombre: "",
    categoria: "",
    unidad: "unidad",
    stock_total: 0,
    precio_alquiler: 0,
    costo_reposicion: 0,
    activo: true,
  });

  const [searchTerm, setSearchTerm] = useState("");
  const [filterCategory, setFilterCategory] = useState("");
  const [filterTipo, setFilterTipo] = useState("");
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editValues, setEditValues] = useState<Partial<MenajeCatalogo>>({});
  const [isCreateOpen, setIsCreateOpen] = useState(false);

  // Filtrar datos
  const filteredData = (data ?? []).filter(item => {
    const matchesSearch = item.nombre.toLowerCase().includes(searchTerm.toLowerCase()) ||
                         item.categoria.toLowerCase().includes(searchTerm.toLowerCase());
    const matchesCategory = !filterCategory || item.categoria === filterCategory;
    const matchesTipo = !filterTipo || (filterTipo === "por_contar" ? item.por_contar : filterTipo === "fuera" ? (item.fuera_bodega ?? 0) > 0 : item.tipo_bodega === filterTipo);
    return matchesSearch && matchesCategory && matchesTipo;
  });

  // Categorías únicas para filtro (del tipo elegido)
  const categories = [...new Set((data ?? [])
    .filter((item) => !filterTipo || filterTipo === "por_contar" || filterTipo === "fuera" || item.tipo_bodega === filterTipo)
    .map(item => item.categoria))].filter(Boolean).sort((a, b) => a.localeCompare(b));

  // Estadísticas
  const totalItems = data?.length ?? 0;
  const lowStockItems = (data ?? []).filter(item => item.stock_total < 10).length;
  const totalValue = (data ?? []).reduce((sum, item) => sum + item.stock_total, 0);

  const createMut = useMutation({
    mutationFn: () => menajeCatalogoCreate(newItem as Omit<MenajeCatalogo, "id" | "created_at">),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["menaje-catalogo"] });
      setNewItem({ nombre: "", categoria: "", unidad: "unidad", stock_total: 0, precio_alquiler: 0, costo_reposicion: 0, activo: true });
      setIsCreateOpen(false);
      toast({
        title: "Elemento creado",
        description: "El nuevo elemento se agregó al inventario correctamente.",
      });
    },
    onError: (e) => toast({ title: "Error", description: mensajeError(e), variant: "destructive" }),
  });

  const startEditing = (item: MenajeCatalogo) => {
    setEditingId(item.id);
    setEditValues({
      nombre: item.nombre,
      categoria: item.categoria,
      unidad: item.unidad,
      stock_total: item.stock_total,
      precio_alquiler: item.precio_alquiler,
      costo_reposicion: item.costo_reposicion ?? 0,
    });
  };

  const cancelEditing = () => {
    setEditingId(null);
    setEditValues({});
  };

  const updateMut = useMutation({
    mutationFn: ({ id, patch }: { id: string; patch: Partial<MenajeCatalogo> }) =>
      menajeCatalogoUpdate(id, patch),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["menaje-catalogo"] });
      setEditingId(null);
      setEditValues({});
      toast({ title: "Actualizado", description: "Los cambios se guardaron correctamente." });
    },
    onError: (e) => toast({ title: "Error", description: mensajeError(e), variant: "destructive" }),
  });

  const saveEditing = (id: string) => {
    updateMut.mutate({ id, patch: editValues });
  };

  const delMut = useMutation({
    mutationFn: (id: string) => menajeCatalogoDelete(id),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["menaje-catalogo"] });
      toast({
        title: "Elemento eliminado",
        description: "El elemento se removió del inventario."
      });
    },
    onError: (e) => {
      const msg = e.message?.includes("violates foreign key")
        ? "No se puede eliminar: este elemento está en uso en reservas o movimientos existentes."
        : e.message;
      toast({ title: "Error", description: msg, variant: "destructive" });
    },
  });

  const getStockStatus = (stock: number) => {
    if (stock === 0) return { color: "red", label: "Agotado", tono: "destructive" as const };
    if (stock < 10) return { color: "amber", label: "Stock bajo", tono: "warning" as const };
    return { color: "green", label: "Disponible", tono: "muted" as const };
  };

  return (
    <div className="space-y-6">
      {/* KPIs */}
      <KPIFila>
        <KPI kicker="Total de elementos" value={totalItems} />
        <KPI
          kicker="Stock bajo"
          value={lowStockItems}
          tone={lowStockItems > 0 ? "warning" : "neutral"}
        />
        <KPI kicker="Unidades totales" value={formatNumero(totalValue)} />
      </KPIFila>

      {/* Toolbar: búsqueda + filtro + acción */}
      <div className="flex flex-col gap-2 md:flex-row md:items-center">
        <div className="relative flex-1 md:max-w-xs">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            placeholder="Buscar por nombre o categoría…"
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
            className="h-10 pl-10 md:h-9"
          />
        </div>

        <div className="flex flex-1 flex-wrap items-center gap-2">
          <div className="flex min-w-0 items-center gap-2">
            <Filter className="h-4 w-4 shrink-0 text-muted-foreground" />
            <select
              value={filterTipo}
              onChange={(e) => { setFilterTipo(e.target.value); setFilterCategory(""); }}
              aria-label="Tipo"
              className="h-10 min-w-0 rounded-md border border-input bg-background px-3 text-sm md:h-9 focus:outline-none focus:ring-2 focus:ring-ring focus:ring-offset-0"
            >
              <option value="">Todos los tipos</option>
              {TIPOS_BODEGA.map((t) => (
                <option key={t.value} value={t.value}>{t.label}</option>
              ))}
              <option value="fuera">Con piezas fuera de bodega</option>
              <option value="por_contar">Por contar</option>
            </select>
            <select
              value={filterCategory}
              onChange={(e) => setFilterCategory(e.target.value)}
              className="h-10 min-w-0 rounded-md border border-input bg-background px-3 text-sm md:h-9 focus:outline-none focus:ring-2 focus:ring-ring focus:ring-offset-0"
            >
              <option value="">Todas las categorías</option>
              {categories.map((cat) => (
                <option key={cat} value={cat}>
                  {cat}
                </option>
              ))}
            </select>
          </div>

          <span className="mr-auto text-[12.5px] tabular-nums text-muted-foreground">
            {filteredData.length} elementos
          </span>

          {puedeGestionar && <ImportarInventarioDialog />}
          <Dialog open={isCreateOpen} onOpenChange={setIsCreateOpen}>
            {puedeGestionar && (
              <DialogTrigger asChild>
                <Button size="sm" className="h-10 gap-1.5 md:h-9">
                  <Plus className="h-4 w-4" />
                  Nuevo elemento
                </Button>
              </DialogTrigger>
            )}
            <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-lg">
              <DialogHeader>
                <DialogTitle>Nuevo elemento de menaje</DialogTitle>
                <DialogDescription>
                  Define el catálogo base. El stock se actualiza después desde movimientos.
                </DialogDescription>
              </DialogHeader>

              <div className="grid grid-cols-1 gap-4 py-2 sm:grid-cols-2">
                <div className="space-y-1.5 sm:col-span-2">
                  <label className="kicker text-muted-foreground">Nombre</label>
                  <Input
                    placeholder="Ej: Platos hondos"
                    value={newItem.nombre ?? ""}
                    onChange={(e) => setNewItem((p) => ({ ...p, nombre: e.target.value }))}
                  />
                </div>
                <div className="space-y-1.5">
                  <label className="kicker text-muted-foreground" htmlFor="nuevo-tipo">Tipo</label>
                  <Select
                    value={newItem.tipo_bodega ?? "menaje"}
                    onValueChange={(v) => setNewItem((p) => ({ ...p, tipo_bodega: v as TipoBodega }))}
                  >
                    <SelectTrigger id="nuevo-tipo">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {TIPOS_BODEGA.map((t) => (
                        <SelectItem key={t.value} value={t.value}>
                          {t.label}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
                <div className="space-y-1.5">
                  <label className="kicker text-muted-foreground">Subcategoría</label>
                  <Input
                    placeholder="Ej: Vajilla"
                    value={newItem.categoria ?? ""}
                    onChange={(e) => setNewItem((p) => ({ ...p, categoria: e.target.value }))}
                  />
                </div>
                <div className="space-y-1.5">
                  <label className="kicker text-muted-foreground">Unidad</label>
                  <Input
                    placeholder="unidad"
                    value={newItem.unidad ?? "unidad"}
                    onChange={(e) => setNewItem((p) => ({ ...p, unidad: e.target.value }))}
                  />
                </div>
                <div className="space-y-1.5">
                  <label className="kicker text-muted-foreground">Stock inicial</label>
                  <Input
                    type="number"
                    min="0"
                    placeholder="0"
                    value={newItem.stock_total ?? 0}
                    onChange={(e) => setNewItem((p) => ({ ...p, stock_total: Number(e.target.value) }))}
                  />
                </div>
                <div className="space-y-1.5">
                  <label className="kicker text-muted-foreground">Precio alquiler</label>
                  <Input
                    type="number"
                    min="0"
                    placeholder="0"
                    value={newItem.precio_alquiler ?? 0}
                    onChange={(e) =>
                      setNewItem((p) => ({ ...p, precio_alquiler: Number(e.target.value) }))
                    }
                  />
                </div>
                <div className="space-y-1.5">
                  <label className="kicker text-muted-foreground">Costo reposición</label>
                  <Input
                    type="number"
                    min="0"
                    placeholder="0"
                    value={newItem.costo_reposicion ?? 0}
                    onChange={(e) =>
                      setNewItem((p) => ({ ...p, costo_reposicion: Number(e.target.value) }))
                    }
                  />
                  <p className="text-[11px] text-muted-foreground">
                    Lo que cuesta reponerlo. Es lo que se le cobra al cliente si se rompe o no vuelve.
                  </p>
                </div>
              </div>

              <DialogFooter>
                <Button variant="ghost" onClick={() => setIsCreateOpen(false)}>
                  Cancelar
                </Button>
                <Button
                  onClick={() => createMut.mutate()}
                  disabled={createMut.isPending || !newItem.nombre || !newItem.categoria}
                >
                  {createMut.isPending ? "Agregando…" : "Agregar elemento"}
                </Button>
              </DialogFooter>
            </DialogContent>
          </Dialog>
        </div>
      </div>

      {/* Celular: filas apiladas (la tabla es para computador) */}
      <div className="border-t border-border md:hidden">
        {isLoading ? (
          <p className="py-10 text-center text-sm text-muted-foreground">Cargando inventario…</p>
        ) : filteredData.length === 0 ? (
          <p className="border-b border-border py-10 text-center text-sm text-muted-foreground">
            {searchTerm || filterCategory ? "No se encontraron resultados con los filtros aplicados." : "Comienza agregando elementos al catálogo."}
          </p>
        ) : (
          filteredData.map((item) => {
            const status = getStockStatus(item.stock_total);
            return (
              <div key={item.id} className="border-b border-border px-1 py-3">
                <div className="flex items-start gap-3">
                  <div className="min-w-0 flex-1">
                    <p className="text-[15px] font-medium leading-snug text-foreground">{item.nombre}</p>
                    <p className="text-[12px] text-muted-foreground">
                      {item.categoria}
                      {item.ubicacion_bodega ? ` · ${item.ubicacion_bodega}` : ""}
                      {item.unidades_por_embalaje ? ` · ${item.unidades_por_embalaje} por ${item.embalaje_nombre || "embalaje"}` : ""}
                    </p>
                    <EstadoExtra item={item} />
                  </div>
                  <div className="shrink-0 text-right">
                    <p className="text-[18px] font-semibold tabular-nums text-foreground">{formatNumero(item.stock_total)}</p>
                    <p className="text-[12px] text-muted-foreground">{item.unidad}</p>
                  </div>
                </div>
                <div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-[12.5px]">
                  <EstadoPunto tono={status.tono}>{status.label}</EstadoPunto>
                  <span className="tabular-nums text-muted-foreground">Alquiler {formatCOP(item.precio_alquiler ?? 0)}</span>
                  {item.costo_reposicion > 0 ? (
                    <span className="tabular-nums text-muted-foreground">Reposición {formatCOP(item.costo_reposicion)}</span>
                  ) : (
                    <span className="text-warning">Reposición sin cargar</span>
                  )}
                </div>
                <div className="mt-1 flex items-center justify-end gap-1">
                  <FichaBodegaDialog item={item} puedeEditar={puedeGestionar} />
                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={async () => {
                      if (await confirmar({ title: `¿Eliminar "${item.nombre}" del inventario?`, description: "Se borra del catálogo de bodega.", destructive: true })) {
                        delMut.mutate(item.id);
                      }
                    }}
                    className="h-10 w-10 p-0 text-muted-foreground hover:bg-destructive/10 hover:text-destructive"
                    aria-label={`Eliminar ${item.nombre}`}
                  >
                    <Trash2 className="h-4 w-4" />
                  </Button>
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
                <TableHead className="h-9 text-[12px] font-medium text-muted-foreground">Elemento</TableHead>
                <TableHead className="h-9 text-[12px] font-medium text-muted-foreground">Categoría</TableHead>
                <TableHead className="h-9 text-[12px] font-medium text-muted-foreground">Unidad</TableHead>
                <TableHead className="h-9 text-center text-[12px] font-medium text-muted-foreground">Stock</TableHead>
                <TableHead className="h-9 text-right text-[12px] font-medium text-muted-foreground">Precio alquiler</TableHead>
                <TableHead className="h-9 text-right text-[12px] font-medium text-muted-foreground">Reposición</TableHead>
                <TableHead className="h-9 text-[12px] font-medium text-muted-foreground">Estado</TableHead>
                <TableHead className="h-9 w-0"><span className="sr-only">Acciones</span></TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {isLoading ? (
                <TableRow>
                  <TableCell colSpan={8} className="py-12 text-center">
                    <div className="flex flex-col items-center gap-3">
                      <div className="h-8 w-8 animate-pulse rounded-full bg-muted" />
                      <span className="text-sm text-muted-foreground">Cargando inventario…</span>
                    </div>
                  </TableCell>
                </TableRow>
              ) : filteredData.length === 0 ? (
                <TableRow>
                  <TableCell colSpan={8} className="py-16 text-center">
                    <div className="flex flex-col items-center gap-3">
                      <Package className="h-10 w-10 text-muted-foreground/40" strokeWidth={1.25} />
                      <div>
                        <h3 className="font-serif text-lg text-foreground">No hay elementos</h3>
                        <p className="mt-1 text-sm text-muted-foreground">
                          {searchTerm || filterCategory
                            ? "No se encontraron resultados con los filtros aplicados."
                            : "Comienza agregando elementos al catálogo."}
                        </p>
                      </div>
                    </div>
                  </TableCell>
                </TableRow>
              ) : (
                filteredData.map((item) => {
                  const status = getStockStatus(item.stock_total);
                  const isEditing = editingId === item.id;

                  return (
                    <TableRow key={item.id} className="border-border transition-colors hover:bg-muted/40">
                      <TableCell className="py-2.5 font-medium">
                        {isEditing ? (
                          <Input
                            value={editValues.nombre ?? ""}
                            onChange={(e) => setEditValues((v) => ({ ...v, nombre: e.target.value }))}
                            className="w-full"
                            autoFocus
                          />
                        ) : (
                          <div className="flex items-center gap-2.5">
                            <div className="flex flex-col">
                              <span className="text-[13.5px] text-foreground">{item.nombre}</span>
                              <span className="text-[12px] font-normal text-muted-foreground">
                                {TIPOS_BODEGA.find((t) => t.value === item.tipo_bodega)?.label ?? "Menaje"}
                                {item.ubicacion_bodega ? ` · ${item.ubicacion_bodega}` : ""}
                                {item.unidades_por_embalaje
                                  ? ` · ${item.unidades_por_embalaje} por ${item.embalaje_nombre || "embalaje"}`
                                  : ""}
                              </span>
                              <EstadoExtra item={item} />
                            </div>
                          </div>
                        )}
                      </TableCell>

                      <TableCell>
                        {isEditing ? (
                          <Input
                            value={editValues.categoria ?? ""}
                            onChange={(e) => setEditValues((v) => ({ ...v, categoria: e.target.value }))}
                          />
                        ) : (
                          <span className="whitespace-nowrap text-[13px] text-muted-foreground">{item.categoria}</span>
                        )}
                      </TableCell>

                      <TableCell>
                        {isEditing ? (
                          <Input
                            value={editValues.unidad ?? ""}
                            onChange={(e) => setEditValues((v) => ({ ...v, unidad: e.target.value }))}
                            className="w-24"
                          />
                        ) : (
                          <span className="text-muted-foreground">{item.unidad}</span>
                        )}
                      </TableCell>

                      <TableCell className="text-center">
                        {isEditing ? (
                          <Input
                            type="number"
                            min="0"
                            value={editValues.stock_total ?? 0}
                            onChange={(e) => setEditValues((v) => ({ ...v, stock_total: Number(e.target.value) }))}
                            className="w-20 text-center"
                          />
                        ) : (
                          <span
                            className={cn(
                              "text-[13px] font-semibold tabular-nums",
                              status.color === "red" && "text-destructive",
                              status.color === "amber" && "text-warning",
                              status.color === "green" && "text-foreground"
                            )}
                          >
                            {formatNumero(item.stock_total)}
                          </span>
                        )}
                      </TableCell>

                      <TableCell className="text-right">
                        {isEditing ? (
                          <Input
                            type="number"
                            min="0"
                            value={editValues.precio_alquiler ?? 0}
                            onChange={(e) =>
                              setEditValues((v) => ({ ...v, precio_alquiler: Number(e.target.value) }))
                            }
                            className="w-24 text-right"
                          />
                        ) : (
                          <span className="text-[13px] tabular-nums text-foreground">
                            {formatCOP(item.precio_alquiler)}
                          </span>
                        )}
                      </TableCell>

                      {/* Sin este valor el reporte de facturacion valoriza en
                          cero lo que se rompe: se ve vacio, no roto. */}
                      <TableCell className="text-right">
                        {isEditing ? (
                          <Input
                            type="number"
                            min="0"
                            value={editValues.costo_reposicion ?? 0}
                            onChange={(e) =>
                              setEditValues((v) => ({ ...v, costo_reposicion: Number(e.target.value) }))
                            }
                            className="w-24 text-right"
                          />
                        ) : item.costo_reposicion > 0 ? (
                          <span className="text-[13px] tabular-nums text-foreground">
                            {formatCOP(item.costo_reposicion)}
                          </span>
                        ) : (
                          <span className="text-xs text-warning">sin cargar</span>
                        )}
                      </TableCell>

                      <TableCell>
                        <EstadoPunto tono={status.tono}>{status.label}</EstadoPunto>
                      </TableCell>

                      <TableCell className="text-right">
                        <div className="flex items-center justify-end gap-1">
                          {isEditing ? (
                            <>
                              <Button
                                variant="ghost"
                                size="sm"
                                onClick={() => saveEditing(item.id)}
                                className="h-8 w-8 p-0 text-primary hover:bg-primary/10"
                                aria-label="Guardar"
                              >
                                <Save className="h-4 w-4" />
                              </Button>
                              <Button
                                variant="ghost"
                                size="sm"
                                onClick={cancelEditing}
                                className="h-8 w-8 p-0 text-muted-foreground hover:bg-muted"
                                aria-label="Cancelar"
                              >
                                <X className="h-4 w-4" />
                              </Button>
                            </>
                          ) : (
                            <>
                              <FichaBodegaDialog item={item} puedeEditar={puedeGestionar} />
                              <Button
                                variant="ghost"
                                size="sm"
                                onClick={() => startEditing(item)}
                                className="h-8 w-8 p-0 text-muted-foreground hover:bg-muted hover:text-foreground"
                                aria-label="Editar"
                              >
                                <Edit3 className="h-4 w-4" />
                              </Button>
                              <Button
                                variant="ghost"
                                size="sm"
                                onClick={async () => {
                                  if (await confirmar({ title: `¿Eliminar "${item.nombre}" del inventario?`, description: "Se borra del catálogo de bodega.", destructive: true })) {
                                    delMut.mutate(item.id);
                                  }
                                }}
                                className="h-8 w-8 p-0 text-muted-foreground hover:bg-destructive/10 hover:text-destructive"
                                aria-label="Eliminar"
                              >
                                <Trash2 className="h-4 w-4" />
                              </Button>
                            </>
                          )}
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
   </div>
 );
}
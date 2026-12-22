import { mensajeError } from "@/lib/errores";
import { EstadoError } from "@/components/EstadoError";
import { confirmar } from "@/lib/confirmar";
import { useState, Fragment } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import {
  getIngredientesCatalogo,
  updateIngrediente,
  deleteIngrediente,
  getProveedoresByIngrediente,
  createProveedor,
  deleteProveedor,
  setProveedorPrincipal,
  convertirAUnidadBase,
  createIngredienteWithProveedor,
} from "@/integrations/supabase/apiCotizador";
import type { IngredienteCatalogo, IngredienteProveedor } from "@/types/cotizador";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "@/components/ui/alert-dialog";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Separator } from "@/components/ui/separator";
import { Search, Plus, Pencil, Trash2, Check, X, ChevronDown, ChevronRight, ChevronLeft, Star, TrendingDown, FileSpreadsheet } from "lucide-react";
import { useToast } from "@/hooks/use-toast";
import { MasAcciones } from "@/components/Layout/MasAcciones";
import { CargaMasivaCostos } from "@/components/Forms/CargaMasivaCostos";

const UNIDADES_BASE = ["gr", "kg", "ml", "lt", "und", "lb", "oz"];
const UNIDADES_PRESENTACION = ["gr", "kg", "ml", "lt", "und", "lb", "oz"];

const PESO = new Set(["gr", "kg", "lb", "oz"]);
const VOLUMEN = new Set(["ml", "lt"]);

/**
 * Dos unidades son compatibles si ambas son peso, ambas volumen, o son la misma.
 * `und` solo es compatible consigo misma.
 */
function sonUnidadesCompatibles(a: string, b: string): boolean {
  if (a === b) return true;
  if (PESO.has(a) && PESO.has(b)) return true;
  if (VOLUMEN.has(a) && VOLUMEN.has(b)) return true;
  return false;
}

export default function IngredientesTable() {
  const queryClient = useQueryClient();
  const { toast } = useToast();
  const [search, setSearch] = useState("");
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editValues, setEditValues] = useState<Partial<IngredienteCatalogo>>({});
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [dialogOpen, setDialogOpen] = useState(false);
  const [cargaCostosOpen, setCargaCostosOpen] = useState(false);

  const [page, setPage] = useState(0);
  const pageSize = 20;

  const { data: ingredientes = [], isLoading, error, refetch } = useQuery({
    queryKey: ["ingredientes-catalogo"],
    queryFn: getIngredientesCatalogo,
  });

  const updateMut = useMutation({
    mutationFn: ({ id, updates }: { id: string; updates: Partial<Omit<IngredienteCatalogo, "id" | "created_at">> }) =>
      updateIngrediente(id, updates),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["ingredientes-catalogo"] });
      setEditingId(null);
      toast({ title: "Ingrediente actualizado" });
    },
    onError: (e) => toast({ title: "Error", description: mensajeError(e), variant: "destructive" }),
  });

  const deleteMut = useMutation({
    mutationFn: deleteIngrediente,
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["ingredientes-catalogo"] });
      toast({ title: "Ingrediente eliminado" });
    },
    onError: (e) => toast({ title: "Error", description: mensajeError(e), variant: "destructive" }),
  });

  const filtered = ingredientes.filter(
    (i) => i.nombre.toLowerCase().includes(search.toLowerCase())
  );
  const totalPages = Math.max(1, Math.ceil(filtered.length / pageSize));
  const paged = filtered.slice(page * pageSize, (page + 1) * pageSize);

  const startEdit = (ing: IngredienteCatalogo) => {
    setEditingId(ing.id);
    setEditValues({ nombre: ing.nombre, unidad: ing.unidad });
  };

  const saveEdit = async () => {
    if (!editingId) return;
    const original = ingredientes.find((i) => i.id === editingId);
    if (original && editValues.unidad && editValues.unidad !== original.unidad) {
      const ok = await confirmar({
        title: `¿Cambiar la unidad de "${original.nombre}" (${original.unidad} → ${editValues.unidad})?`,
        description: "Los costos calculados de sus proveedores dejan de ser válidos. Revisa cada proveedor después del cambio.",
        confirmText: "Cambiar la unidad",
      });
      if (!ok) return;
    }
    updateMut.mutate({ id: editingId, updates: editValues });
  };

  const fmt = (n: number) => `$ ${n.toLocaleString("es-CO")}`;

  const toggleExpand = (id: string) => {
    setExpandedId(expandedId === id ? null : id);
  };

  if (error) return <EstadoError error={error} onRetry={() => refetch()} />;

  if (isLoading) {
    return (
      <div className="flex flex-col items-center justify-center gap-3 py-12">
        <div className="h-8 w-8 animate-pulse rounded-full bg-muted/70" />
        <p className="text-sm italic text-muted-foreground">Cargando ingredientes…</p>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* Search */}
      <div className="flex flex-wrap items-center gap-2">
      <div className="relative min-w-[200px] flex-1 sm:max-w-xs">
        <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
        <Input
          placeholder="Buscar por nombre..."
          value={search}
          onChange={(e) => { setSearch(e.target.value); setPage(0); }}
          className="h-9 pl-10"
        />
      </div>

      {/* Nuevo ingrediente (principal) + carga masiva de costos en ⋯ */}
      <div className="ml-auto flex items-center gap-1">
        <Button onClick={() => setDialogOpen(true)} size="sm">
          <Plus className="mr-1 h-4 w-4" /> Nuevo ingrediente
        </Button>
        <MasAcciones acciones={[{ label: "Actualizar costos con Excel", icon: FileSpreadsheet, onSelect: () => setCargaCostosOpen(true) }]} />
      </div>
      </div>
      <NuevoIngredienteDialog open={dialogOpen} onOpenChange={setDialogOpen} />
      <CargaMasivaCostos isOpen={cargaCostosOpen} onClose={() => setCargaCostosOpen(false)} />

      {/* Tabla */}
      <div className="overflow-x-auto">
        <Table>
          <TableHeader>
            <TableRow className="border-border hover:bg-transparent">
              <TableHead className="h-9 text-[12px] font-medium text-muted-foreground w-8"></TableHead>
              <TableHead className="h-9 text-[12px] font-medium text-muted-foreground">Nombre</TableHead>
              <TableHead className="h-9 text-[12px] font-medium text-muted-foreground">Unidad</TableHead>
              <TableHead className="h-9 text-[12px] font-medium text-muted-foreground text-right">Costo / Unidad</TableHead>
              <TableHead className="h-9 text-[12px] font-medium text-muted-foreground h-9 w-24"><span className="sr-only">Acciones</span></TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {paged.map((ing) => (
              <Fragment key={ing.id}>
                <TableRow>
                  {editingId === ing.id ? (
                    <>
                      <TableCell>
                        <Button size="icon" variant="ghost" className="h-10 w-10 sm:h-7 sm:w-7" onClick={() => toggleExpand(ing.id)}>
                          {expandedId === ing.id ? <ChevronDown className="h-4 w-4" /> : <ChevronRight className="h-4 w-4" />}
                        </Button>
                      </TableCell>
                      <TableCell>
                        <Input value={editValues.nombre ?? ""} onChange={(e) => setEditValues({ ...editValues, nombre: e.target.value })} className="h-8" />
                      </TableCell>
                      <TableCell>
                        <Select value={editValues.unidad ?? "gr"} onValueChange={(v) => setEditValues({ ...editValues, unidad: v })}>
                          <SelectTrigger className="h-8 w-20"><SelectValue /></SelectTrigger>
                          <SelectContent>{UNIDADES_BASE.map((u) => <SelectItem key={u} value={u}>{u}</SelectItem>)}</SelectContent>
                        </Select>
                      </TableCell>
                      <TableCell className="text-right text-muted-foreground">{fmt(ing.costo_por_unidad)}</TableCell>
                      <TableCell>
                        <div className="flex gap-1">
                          <Button aria-label="Confirmar" size="icon" variant="ghost" className="h-10 w-10 sm:h-7 sm:w-7" onClick={saveEdit}><Check className="h-4 w-4 text-primary" /></Button>
                          <Button aria-label="Quitar" size="icon" variant="ghost" className="h-10 w-10 sm:h-7 sm:w-7" onClick={() => setEditingId(null)}><X className="h-4 w-4 text-muted-foreground" /></Button>
                        </div>
                      </TableCell>
                    </>
                  ) : (
                    <>
                      <TableCell>
                        <Button size="icon" variant="ghost" className="h-10 w-10 sm:h-7 sm:w-7" onClick={() => toggleExpand(ing.id)}>
                          {expandedId === ing.id ? <ChevronDown className="h-4 w-4" /> : <ChevronRight className="h-4 w-4" />}
                        </Button>
                      </TableCell>
                      <TableCell className="py-2.5 font-medium">{ing.nombre}</TableCell>
                      <TableCell>{ing.unidad}</TableCell>
                      <TableCell className="text-right">
                        <CostoCelda ingrediente={ing} />
                      </TableCell>
                      <TableCell>
                        <div className="flex gap-1">
                          <Button aria-label="Editar" size="icon" variant="ghost" className="h-10 w-10 sm:h-7 sm:w-7" onClick={() => startEdit(ing)}><Pencil className="h-4 w-4" /></Button>
                          <AlertDialog>
                            <AlertDialogTrigger asChild>
                              <Button aria-label="Eliminar" size="icon" variant="ghost" className="h-10 w-10 sm:h-7 sm:w-7 text-muted-foreground hover:text-destructive"><Trash2 className="h-4 w-4" /></Button>
                            </AlertDialogTrigger>
                            <AlertDialogContent>
                              <AlertDialogHeader>
                                <AlertDialogTitle>Eliminar ingrediente</AlertDialogTitle>
                                <AlertDialogDescription>¿Está seguro de eliminar "{ing.nombre}"? Esta acción no se puede deshacer.</AlertDialogDescription>
                              </AlertDialogHeader>
                              <AlertDialogFooter>
                                <AlertDialogCancel>Cancelar</AlertDialogCancel>
                                <AlertDialogAction onClick={() => deleteMut.mutate(ing.id)} className="bg-destructive text-destructive-foreground hover:bg-destructive/90">Eliminar</AlertDialogAction>
                              </AlertDialogFooter>
                            </AlertDialogContent>
                          </AlertDialog>
                        </div>
                      </TableCell>
                    </>
                  )}
                </TableRow>
                {expandedId === ing.id && (
                  <TableRow>
                    <TableCell colSpan={5} className="bg-muted/30 p-0">
                      <ProveedoresSubtable ingrediente={ing} />
                    </TableCell>
                  </TableRow>
                )}
              </Fragment>
            ))}
            {filtered.length === 0 && (
              <TableRow><TableCell colSpan={5} className="text-center text-muted-foreground py-8">No se encontraron ingredientes</TableCell></TableRow>
            )}
          </TableBody>
        </Table>
      </div>

      <div className="flex items-center justify-between">
        <p className="text-sm text-muted-foreground">{filtered.length} ingredientes</p>
        {totalPages > 1 && (
          <div className="flex items-center gap-2">
            <Button aria-label="Anterior" size="icon" variant="ghost" className="h-10 w-10 sm:h-8 sm:w-8" disabled={page === 0} onClick={() => setPage(page - 1)}>
              <ChevronLeft className="h-4 w-4" />
            </Button>
            <span className="text-sm text-muted-foreground">{page + 1} / {totalPages}</span>
            <Button aria-label="Siguiente" size="icon" variant="ghost" className="h-10 w-10 sm:h-8 sm:w-8" disabled={page >= totalPages - 1} onClick={() => setPage(page + 1)}>
              <ChevronRight className="h-4 w-4" />
            </Button>
          </div>
        )}
      </div>
    </div>
  );
}

/** Dialog for creating a new ingredient with optional first supplier */
function NuevoIngredienteDialog({ open, onOpenChange }: { open: boolean; onOpenChange: (v: boolean) => void }) {
  const queryClient = useQueryClient();
  const { toast } = useToast();

  const [nombre, setNombre] = useState("");
  const [unidad, setUnidad] = useState("gr");
  const [proveedor, setProveedor] = useState("");
  const [cantidad, setCantidad] = useState("");
  const [unidadPres, setUnidadPres] = useState("kg");
  const [precio, setPrecio] = useState("");
  const [saving, setSaving] = useState(false);

  const resetForm = () => {
    setNombre("");
    setUnidad("gr");
    setProveedor("");
    setCantidad("");
    setUnidadPres("kg");
    setPrecio("");
  };

  const hasProveedor = proveedor.trim() && cantidad && precio;

  const handleSave = async () => {
    if (!nombre.trim()) return;
    if (hasProveedor && !sonUnidadesCompatibles(unidadPres, unidad)) {
      toast({
        title: "Unidades incompatibles",
        description: `La presentación (${unidadPres}) no puede convertirse a la unidad base (${unidad}). Elige unidades del mismo tipo (peso con peso, volumen con volumen) o idénticas.`,
        variant: "destructive",
      });
      return;
    }
    setSaving(true);
    try {
      // RPC atómico: ingrediente + (opcional) primer proveedor en una
      // sola transacción. Si el proveedor falla, no queda ingrediente
      // huérfano con costo=0.
      let proveedorPayload: Parameters<typeof createIngredienteWithProveedor>[0]["proveedor"] = null;
      if (hasProveedor) {
        const cantNum = Number(cantidad);
        const precioNum = Number(precio);
        const cantEnBase = convertirAUnidadBase(cantNum, unidadPres, unidad);
        proveedorPayload = {
          proveedor: proveedor.trim(),
          presentacion_cantidad: cantNum,
          presentacion_unidad: unidadPres,
          precio_presentacion: precioNum,
          costo_por_unidad_base: precioNum / cantEnBase,
        };
      }

      const ingId = await createIngredienteWithProveedor({
        ingrediente: { nombre: nombre.trim(), unidad },
        proveedor: proveedorPayload,
      });

      queryClient.invalidateQueries({ queryKey: ["ingredientes-catalogo"] });
      queryClient.invalidateQueries({ queryKey: ["ingrediente-proveedores", ingId] });
      toast({ title: "Ingrediente creado" });
      resetForm();
      onOpenChange(false);
    } catch (e) {
      toast({ title: "Error", description: mensajeError(e), variant: "destructive" });
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={(v) => { if (!v) resetForm(); onOpenChange(v); }}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Nuevo ingrediente</DialogTitle>
          <DialogDescription>Agrega un ingrediente y opcionalmente su primer proveedor</DialogDescription>
        </DialogHeader>

        <div className="space-y-4 py-2">
          {/* Sección ingrediente */}
          <div className="space-y-3">
            <p className="kicker">Ingrediente</p>
            <div className="space-y-1">
              <label className="text-sm font-medium">Nombre *</label>
              <Input value={nombre} onChange={(e) => setNombre(e.target.value)} placeholder="Ej: Harina de trigo" />
            </div>
            <div className="space-y-1">
              <label className="text-sm font-medium">Unidad base *</label>
              <Select value={unidad} onValueChange={setUnidad}>
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>
                  {UNIDADES_BASE.map((u) => <SelectItem key={u} value={u}>{u}</SelectItem>)}
                </SelectContent>
              </Select>
            </div>
          </div>

          <Separator />

          {/* Sección proveedor */}
          <div className="space-y-3">
            <p className="kicker">Primer proveedor (opcional)</p>
            <div className="space-y-1">
              <label className="text-sm font-medium">Proveedor</label>
              <Input value={proveedor} onChange={(e) => setProveedor(e.target.value)} placeholder="Ej: Makro" />
            </div>
            <div className="grid grid-cols-3 gap-3">
              <div className="space-y-1">
                <label className="text-sm font-medium">Cantidad</label>
                <Input type="number" value={cantidad} onChange={(e) => setCantidad(e.target.value)} placeholder="1" />
              </div>
              <div className="space-y-1">
                <label className="text-sm font-medium">Unidad</label>
                <Select value={unidadPres} onValueChange={setUnidadPres}>
                  <SelectTrigger><SelectValue /></SelectTrigger>
                  <SelectContent>
                    {UNIDADES_PRESENTACION.map((u) => <SelectItem key={u} value={u}>{u}</SelectItem>)}
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-1">
                <label className="text-sm font-medium">Precio</label>
                <Input type="number" value={precio} onChange={(e) => setPrecio(e.target.value)} placeholder="20000" />
              </div>
            </div>
          </div>
        </div>

        <DialogFooter>
          <Button variant="outline" onClick={() => { resetForm(); onOpenChange(false); }}>Cancelar</Button>
          <Button onClick={handleSave} disabled={saving || !nombre.trim()}>
            {saving ? "Creando..." : "Crear ingrediente"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/** Subcomponent: shows cost + cheapest supplier indicator */
function CostoCelda({ ingrediente }: { ingrediente: IngredienteCatalogo }) {
  const { data: proveedores = [] } = useQuery({
    queryKey: ["ingrediente-proveedores", ingrediente.id],
    queryFn: () => getProveedoresByIngrediente(ingrediente.id),
  });

  const fmt = (n: number) => `$ ${n.toLocaleString("es-CO", { minimumFractionDigits: 0, maximumFractionDigits: 2 })}`;

  if (proveedores.length === 0) {
    return <span className="text-muted-foreground">{fmt(ingrediente.costo_por_unidad)}</span>;
  }

  const cheapest = proveedores.reduce((min, p) => p.costo_por_unidad_base < min.costo_por_unidad_base ? p : min, proveedores[0]);
  const principal = proveedores.find((p) => p.es_principal);
  const principalIsNotCheapest = principal && cheapest && principal.id !== cheapest.id;

  return (
    <div className="space-y-1">
      <div>{fmt(ingrediente.costo_por_unidad)}</div>
      {principalIsNotCheapest && (
        <div className="flex items-center justify-end gap-1">
          <TrendingDown className="h-3 w-3 text-primary" />
          <span className="text-[11px] text-primary font-medium">
            {cheapest.proveedor}: {fmt(cheapest.costo_por_unidad_base)}
          </span>
        </div>
      )}
      {proveedores.length > 1 && !principalIsNotCheapest && (
        <div className="text-[11px] text-muted-foreground">Mejor precio activo</div>
      )}
    </div>
  );
}

/** Subcomponent: proveedores for a single ingrediente */
function ProveedoresSubtable({ ingrediente }: { ingrediente: IngredienteCatalogo }) {
  const queryClient = useQueryClient();
  const { toast } = useToast();

  const [newProv, setNewProv] = useState("");
  const [newCantidad, setNewCantidad] = useState("");
  const [newUnidadPres, setNewUnidadPres] = useState("kg");
  const [newPrecio, setNewPrecio] = useState("");

  const { data: proveedores = [], isLoading } = useQuery({
    queryKey: ["ingrediente-proveedores", ingrediente.id],
    queryFn: () => getProveedoresByIngrediente(ingrediente.id),
  });

  const invalidate = () => {
    queryClient.invalidateQueries({ queryKey: ["ingrediente-proveedores", ingrediente.id] });
    queryClient.invalidateQueries({ queryKey: ["ingredientes-catalogo"] });
    queryClient.invalidateQueries({ queryKey: ["plato-ingredientes-all"] });
    queryClient.invalidateQueries({ queryKey: ["costos-porcion"] });
  };

  const createMut = useMutation({
    mutationFn: createProveedor,
    onSuccess: () => {
      invalidate();
      toast({ title: "Proveedor agregado" });
      setNewProv("");
      setNewCantidad("");
      setNewPrecio("");
    },
    onError: (e) => toast({ title: "Error", description: mensajeError(e), variant: "destructive" }),
  });

  const deleteMut = useMutation({
    mutationFn: deleteProveedor,
    onSuccess: () => { invalidate(); toast({ title: "Proveedor eliminado" }); },
    onError: (e) => toast({ title: "Error", description: mensajeError(e), variant: "destructive" }),
  });

  const principalMut = useMutation({
    mutationFn: (provId: string) => setProveedorPrincipal(ingrediente.id, provId),
    onSuccess: () => { invalidate(); toast({ title: "Proveedor principal actualizado" }); },
    onError: (e) => toast({ title: "Error", description: mensajeError(e), variant: "destructive" }),
  });

  const handleAdd = () => {
    if (!newProv.trim() || !newCantidad || !newPrecio) return;
    if (!sonUnidadesCompatibles(newUnidadPres, ingrediente.unidad)) {
      toast({
        title: "Unidades incompatibles",
        description: `La presentación (${newUnidadPres}) no puede convertirse a la unidad base (${ingrediente.unidad}). Elige unidades del mismo tipo (peso con peso, volumen con volumen) o idénticas.`,
        variant: "destructive",
      });
      return;
    }
    const cantNum = Number(newCantidad);
    const precioNum = Number(newPrecio);
    const cantEnBase = convertirAUnidadBase(cantNum, newUnidadPres, ingrediente.unidad);
    const costoBase = precioNum / cantEnBase;

    createMut.mutate({
      ingrediente_id: ingrediente.id,
      proveedor: newProv.trim(),
      presentacion_cantidad: cantNum,
      presentacion_unidad: newUnidadPres,
      precio_presentacion: precioNum,
      costo_por_unidad_base: costoBase,
      es_principal: proveedores.length === 0, // first one is principal by default
    });
  };

  const fmt = (n: number) => `$ ${n.toLocaleString("es-CO", { minimumFractionDigits: 0, maximumFractionDigits: 2 })}`;

  return (
    <div className="p-4 space-y-3">
      <p className="text-[13px] font-semibold text-foreground">Proveedores de {ingrediente.nombre}</p>

      {isLoading ? (
        <p className="text-sm text-muted-foreground">Cargando...</p>
      ) : (
        <>
          {proveedores.length > 0 && (() => {
            const cheapestId = proveedores.reduce((min, p) => p.costo_por_unidad_base < min.costo_por_unidad_base ? p : min, proveedores[0]).id;
            return (
            <div className="overflow-x-auto">
              <Table>
                <TableHeader>
                  <TableRow className="border-border hover:bg-transparent">
                    <TableHead className="h-9 text-[12px] font-medium text-muted-foreground w-8"></TableHead>
                    <TableHead className="h-9 text-[12px] font-medium text-muted-foreground">Proveedor</TableHead>
                    <TableHead className="h-9 text-[12px] font-medium text-muted-foreground">Presentación</TableHead>
                    <TableHead className="h-9 text-[12px] font-medium text-muted-foreground text-right">Precio</TableHead>
                    <TableHead className="h-9 text-[12px] font-medium text-muted-foreground text-right">Costo/{ingrediente.unidad}</TableHead>
                    <TableHead className="h-9 text-[12px] font-medium text-muted-foreground w-10"></TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {proveedores.map((p) => (
                    <TableRow key={p.id} className={p.id === cheapestId && proveedores.length > 1 ? "bg-primary/[0.04]" : ""}>
                      <TableCell>
                        <Button
                          size="icon"
                          variant="ghost"
                          className="h-10 w-10 sm:h-7 sm:w-7"
                          onClick={() => principalMut.mutate(p.id)}
                          disabled={principalMut.isPending || p.es_principal}
                          title="Marcar como principal"
                        >
                          <Star className={`h-4 w-4 ${p.es_principal ? "fill-primary text-primary" : "text-muted-foreground/50"}`} />
                        </Button>
                      </TableCell>
                      <TableCell className="font-medium">{p.proveedor}</TableCell>
                      <TableCell>{p.presentacion_cantidad} {p.presentacion_unidad}</TableCell>
                      <TableCell className="text-right">{fmt(p.precio_presentacion)}</TableCell>
                      <TableCell className="text-right">
                        <span className="font-medium">{fmt(p.costo_por_unidad_base)}</span>
                        {p.id === cheapestId && proveedores.length > 1 && (
                          <span className="ml-2 inline-flex items-center gap-0.5 text-[11.5px] text-primary">
                            <TrendingDown className="h-3 w-3" /> Más barato
                          </span>
                        )}
                      </TableCell>
                      <TableCell>
                        <Button
                          size="icon"
                          variant="ghost"
                          className="h-10 w-10 sm:h-7 sm:w-7 text-muted-foreground hover:text-destructive"
                          onClick={async () => {
                            if (await confirmar({ title: `¿Eliminar el proveedor "${p.proveedor}" de ${ingrediente.nombre}?`, destructive: true })) {
                              deleteMut.mutate(p.id);
                            }
                          }}
                        >
                          <Trash2 className="h-4 w-4" />
                        </Button>
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
            );
          })()}

          {/* Add proveedor form */}
          <div className="flex flex-wrap items-end gap-2">
            <div className="space-y-1">
              <label className="text-xs font-medium text-muted-foreground">Proveedor</label>
              <Input value={newProv} onChange={(e) => setNewProv(e.target.value)} placeholder="Nombre" className="w-36 h-8" />
            </div>
            <div className="space-y-1">
              <label className="text-xs font-medium text-muted-foreground">Cantidad</label>
              <Input type="number" value={newCantidad} onChange={(e) => setNewCantidad(e.target.value)} placeholder="1" className="w-20 h-8" />
            </div>
            <div className="space-y-1">
              <label className="text-xs font-medium text-muted-foreground">Unidad</label>
              <Select value={newUnidadPres} onValueChange={setNewUnidadPres}>
                <SelectTrigger className="w-20 h-8"><SelectValue /></SelectTrigger>
                <SelectContent>
                  {UNIDADES_PRESENTACION.map((u) => <SelectItem key={u} value={u}>{u}</SelectItem>)}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1">
              <label className="text-xs font-medium text-muted-foreground">Precio</label>
              <Input type="number" value={newPrecio} onChange={(e) => setNewPrecio(e.target.value)} placeholder="20000" className="w-28 h-8" />
            </div>
            <Button size="sm" onClick={handleAdd} disabled={createMut.isPending || !newProv.trim() || !newCantidad || !newPrecio} className="h-8">
              <Plus className="h-3 w-3 mr-1" /> Agregar
            </Button>
          </div>
        </>
      )}
    </div>
  );
}

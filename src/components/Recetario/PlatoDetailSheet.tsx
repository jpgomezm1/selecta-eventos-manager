import { mensajeError } from "@/lib/errores";
import { FichaCostoCard } from "@/components/Recetario/FichaCostoCard";
import { OrigenCostoPlato } from "@/components/Recetario/OrigenCostoPlato";
import { RendimientoReceta } from "@/components/Recetario/RendimientoReceta";
import { RecetaPorConfirmar } from "@/components/Recetario/RecetaPorConfirmar";
import { EquipoSitioEditor } from "@/components/Recetario/EquipoSitioEditor";
import { Switch } from "@/components/ui/switch";
import { useCan } from "@/hooks/useCan";
import { useState, useEffect, useMemo } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import {
  getPlatoConIngredientes,
  updatePlato,
  createPlato,
  upsertPlatoIngredientes,
  getIngredientesCatalogo,
  getPlatosCatalogo,
} from "@/integrations/supabase/apiCotizador";
import type { PlatoCatalogo, PlatoIngrediente } from "@/types/cotizador";
import {
  Sheet,
  SheetContent,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import IngredienteBuscador from "./IngredienteBuscador";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { Save, X, Sparkles, Loader2, Pencil } from "lucide-react";
import { useToast } from "@/hooks/use-toast";
import { generateRecipeFromDescription } from "@/services/anthropic";


interface Props {
  platoId: string | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

export default function PlatoDetailSheet({ platoId, open, onOpenChange }: Props) {
  const queryClient = useQueryClient();
  const { toast } = useToast();
  const isCreating = platoId === null;

  // Internal ID tracks the plato after creation
  const [internalPlatoId, setInternalPlatoId] = useState<string | null>(platoId);

  useEffect(() => {
    setInternalPlatoId(platoId);
  }, [platoId, open]);

  const effectiveId = internalPlatoId;

  // QA3 #18 · cocina abre la receta para leer, sin precio de venta ni margen; producción puede pasar a editar.
  const can = useCan();
  const verPrecios = can(["admin", "comercial", "gerencia", "finanzas"]);
  const puedeEditarCocina = can(["admin", "produccion"]);
  const [editando, setEditando] = useState(false);
  useEffect(() => setEditando(false), [platoId, open]);
  const lectura = !!effectiveId && !verPrecios && !editando;

  // QA3 #19 · las categorías salen de los platos que existen (eran 5 fijas y la mayoría quedaba en blanco).
  const { data: todosPlatos = [] } = useQuery({ queryKey: ["platos-catalogo"], queryFn: getPlatosCatalogo, enabled: open });

  // Plato data
  const { data: platoData, isLoading } = useQuery({
    queryKey: ["plato-detail", effectiveId],
    queryFn: () => getPlatoConIngredientes(effectiveId!),
    enabled: !!effectiveId && open,
  });

  // All ingredientes for combobox
  const { data: allIngredientes = [] } = useQuery({
    queryKey: ["ingredientes-catalogo"],
    queryFn: getIngredientesCatalogo,
  });

  // Editable plato fields
  const [form, setForm] = useState<Partial<PlatoCatalogo>>({});
  const [ingredientes, setIngredientes] = useState<Array<PlatoIngrediente>>([]);
  const [aiPrompt, setAiPrompt] = useState("");
  const [aiLoading, setAiLoading] = useState(false);

  useEffect(() => {
    if (platoData) {
      setForm({
        nombre: platoData.nombre,
        precio: platoData.precio,
        categoria: platoData.categoria,
        tipo_menu: platoData.tipo_menu,
        porciones_receta: platoData.porciones_receta,
        tiempo_preparacion: platoData.tiempo_preparacion,
        temperatura_coccion: platoData.temperatura_coccion,
        rendimiento: platoData.rendimiento,
        notas: platoData.notas,
        margen_ganancia: platoData.margen_ganancia,
        es_subreceta: platoData.es_subreceta ?? false,
        rendimiento_unidad: platoData.rendimiento_unidad ?? null,
        minutos_mo_directa: platoData.minutos_mo_directa ?? null,
        minutos_mo_indirecta: platoData.minutos_mo_indirecta ?? null,
        costo_empaque: platoData.costo_empaque ?? null,
        termina_en_sitio: platoData.termina_en_sitio ?? false,
        procedimiento: platoData.procedimiento ?? null,
      });
      setIngredientes(platoData.ingredientes ?? []);
    } else if (isCreating && !internalPlatoId) {
      setForm({ nombre: "", precio: 0, categoria: null, tipo_menu: "Menu General", margen_ganancia: null });
      setIngredientes([]);
    }
  }, [platoData, isCreating, internalPlatoId]);

  const createMut = useMutation({
    mutationFn: (data: Omit<PlatoCatalogo, "id" | "created_at" | "ingredientes">) => createPlato(data),
    onSuccess: async (created) => {
      queryClient.invalidateQueries({ queryKey: ["platos-catalogo"] });
      setInternalPlatoId(created.id);
      // Auto-guardar ingredientes pendientes (ej: generados por AI)
      if (ingredientes.length > 0) {
        try {
          await upsertPlatoIngredientes(
            created.id,
            ingredientes.map((i) => ({ ingrediente_id: i.ingrediente_id, cantidad: i.cantidad }))
          );
          queryClient.invalidateQueries({ queryKey: ["plato-detail", created.id] });
          queryClient.invalidateQueries({ queryKey: ["plato-ingredientes-all"] });
          queryClient.invalidateQueries({ queryKey: ["costos-porcion"] });
          toast({ title: "Plato creado con ingredientes" });
        } catch (err) {
          toast({
            title: "Plato creado",
            description: `No se pudieron guardar los ingredientes: ${err instanceof Error ? err.message : "Error desconocido"}. Guárdalos manualmente.`,
            variant: "destructive",
          });
        }
      } else {
        toast({ title: "Plato creado" });
      }
    },
    onError: (e) => toast({ title: "Error", description: mensajeError(e), variant: "destructive" }),
  });

  const updateMut = useMutation({
    mutationFn: (updates: Partial<Omit<PlatoCatalogo, "id" | "created_at" | "ingredientes">>) =>
      updatePlato(effectiveId!, updates),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["platos-catalogo"] });
      queryClient.invalidateQueries({ queryKey: ["plato-detail", effectiveId] });
      queryClient.invalidateQueries({ queryKey: ["origen-costo-plato", effectiveId] });
      toast({ title: "Plato actualizado" });
    },
    onError: (e) => toast({ title: "Error", description: mensajeError(e), variant: "destructive" }),
  });

  const upsertIngMut = useMutation({
    mutationFn: (items: Array<{ ingrediente_id: string; cantidad: number }>) =>
      upsertPlatoIngredientes(effectiveId!, items),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["plato-detail", effectiveId] });
      queryClient.invalidateQueries({ queryKey: ["origen-costo-plato", effectiveId] });
      queryClient.invalidateQueries({ queryKey: ["plato-ingredientes-all"] });
      queryClient.invalidateQueries({ queryKey: ["costos-porcion"] });
      toast({ title: "Ingredientes guardados" });
    },
    onError: (e) => toast({ title: "Error", description: mensajeError(e), variant: "destructive" }),
  });

  // Costo de ingredientes (calculado desde la receta) + sub-recetas (F2.3.1)
  const costoTotal = useMemo(
    () => ingredientes.reduce((sum, i) => sum + i.cantidad * (i.ingrediente?.costo_por_unidad ?? 0), 0),
    [ingredientes]
  );
  const costoPorcion = form.porciones_receta ? costoTotal / form.porciones_receta : 0;

  // Precio de venta = input manual (proveniente del portafolio comercial).
  // Margen bruto sobre costo = métrica derivada (informativa), NO determina precio.
  const precioVenta = form.precio ?? 0;
  const margenBrutoPct =
    costoPorcion > 0 && precioVenta > 0 ? ((precioVenta - costoPorcion) / costoPorcion) * 100 : null;

  const handleSavePlato = () => {
    if (!form.nombre?.trim()) {
      toast({ title: "Nombre requerido", description: "Ingresa el nombre del plato antes de guardar.", variant: "destructive" });
      return;
    }
    const precioFinal = Math.round(form.precio ?? 0);

    if (!effectiveId) {
      createMut.mutate({
        nombre: form.nombre ?? "",
        precio: precioFinal,
        categoria: form.categoria ?? null,
        tipo_menu: form.tipo_menu ?? "Menu General",
        porciones_receta: form.porciones_receta ?? null,
        tiempo_preparacion: form.tiempo_preparacion ?? null,
        temperatura_coccion: form.temperatura_coccion ?? null,
        rendimiento: form.rendimiento ?? null,
        notas: form.notas ?? null,
        margen_ganancia: form.margen_ganancia ?? null,
        es_subreceta: form.es_subreceta ?? false,
        rendimiento_unidad: form.rendimiento_unidad ?? null,
        minutos_mo_directa: form.minutos_mo_directa ?? null,
        minutos_mo_indirecta: form.minutos_mo_indirecta ?? null,
        costo_empaque: form.costo_empaque ?? null,
        termina_en_sitio: form.termina_en_sitio ?? false,
        procedimiento: form.procedimiento ?? null,
      });
    } else {
      const { ingredientes: _ingredientes, ...updates } = form as Partial<PlatoCatalogo> & { ingredientes?: unknown };
      updateMut.mutate({ ...updates, precio: precioFinal }, {
        onSuccess: () => {
          // Also save ingredients when updating plato
          upsertIngMut.mutate(
            ingredientes.map((i) => ({ ingrediente_id: i.ingrediente_id, cantidad: i.cantidad }))
          );
        },
      });
    }
  };

  const handleAddIngrediente = (ingredienteId: string, cantidad: number) => {
    const ing = allIngredientes.find((i) => i.id === ingredienteId);
    if (!ing) return;
    setIngredientes([
      ...ingredientes,
      {
        id: `temp-${Date.now()}`,
        plato_id: effectiveId ?? "",
        ingrediente_id: ingredienteId,
        cantidad,
        ingrediente: ing,
      },
    ]);
  };

  const handleGenerateAI = async () => {
    if (!aiPrompt.trim()) return;
    setAiLoading(true);
    try {
      const result = await generateRecipeFromDescription(aiPrompt, allIngredientes);
      setForm({
        ...form,
        nombre: result.nombre || form.nombre,
        categoria: result.categoria || form.categoria,
        tipo_menu: result.tipo_menu || form.tipo_menu,
        porciones_receta: result.porciones_receta || form.porciones_receta,
        tiempo_preparacion: result.tiempo_preparacion || form.tiempo_preparacion,
        temperatura_coccion: result.temperatura_coccion || form.temperatura_coccion,
        rendimiento: result.rendimiento || form.rendimiento,
        notas: result.notas || form.notas,
      });
      if (result.ingredientes?.length) {
        setIngredientes(
          result.ingredientes
            .filter((ri) => allIngredientes.some((ai) => ai.id === ri.ingrediente_id))
            .map((ri) => ({
              id: `temp-${Date.now()}-${ri.ingrediente_id}`,
              plato_id: effectiveId ?? "",
              ingrediente_id: ri.ingrediente_id,
              cantidad: ri.cantidad,
              ingrediente: allIngredientes.find((ai) => ai.id === ri.ingrediente_id),
            }))
        );
      }
      toast({ title: "Receta generada", description: "Revisa los datos y ajusta lo que necesites." });
    } catch (e) {
      toast({ title: "Error al generar receta", description: mensajeError(e), variant: "destructive" });
    } finally {
      setAiLoading(false);
    }
  };

  const removeIngrediente = (ingredienteId: string) => {
    setIngredientes(ingredientes.filter((i) => i.ingrediente_id !== ingredienteId));
  };

  const updateCantidad = (ingredienteId: string, cantidad: number) => {
    setIngredientes(ingredientes.map((i) => i.ingrediente_id === ingredienteId ? { ...i, cantidad } : i));
  };

  const fmt = (n: number) => `$ ${Math.round(n).toLocaleString("es-CO")}`;
  const categorias = useMemo(
    () => [...new Set([...todosPlatos.map((p) => p.categoria), form.categoria].filter((c): c is string => !!c))].sort((a, b) => a.localeCompare(b, "es")),
    [todosPlatos, form.categoria]
  );

  // Ingredientes available for adding (not already in list)
  const availableIngredientes = allIngredientes.filter(
    (i) => !ingredientes.some((pi) => pi.ingrediente_id === i.id)
  );

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent className="w-full sm:max-w-2xl overflow-y-auto">
        <SheetHeader>
          <SheetTitle>{!effectiveId ? "Nuevo plato" : platoData?.nombre ?? "Detalle del plato"}</SheetTitle>
          {lectura && (
            <div className="flex flex-wrap items-center justify-between gap-2 text-[13px] text-muted-foreground">
              <span>Receta para leer.</span>
              {puedeEditarCocina && (
                <Button size="sm" variant="outline" className="h-10" onClick={() => setEditando(true)}>
                  <Pencil className="mr-1.5 h-3.5 w-3.5" />Editar receta
                </Button>
              )}
            </div>
          )}
        </SheetHeader>
        {effectiveId && platoData && (platoData.receta_por_confirmar || platoData.porciones_estimadas) && (
          <div className="mt-4">
            <RecetaPorConfirmar platoId={effectiveId} nombre={platoData.nombre} estimada={!platoData.receta_por_confirmar} />
          </div>
        )}

        {effectiveId && isLoading ? (
          <div className="flex flex-col items-center justify-center gap-3 py-12">
            <div className="h-8 w-8 animate-pulse rounded-full bg-muted/70" />
            <p className="text-sm italic text-muted-foreground">Cargando plato…</p>
          </div>
        ) : (
          <fieldset disabled={lectura} className="m-0 mt-6 min-w-0 space-y-8 border-0 p-0">
            {/* AI Recipe Generator — only in creation mode */}
            {isCreating && !effectiveId && (
              <section className="space-y-3 border-l-2 border-primary/40 py-1 pl-4">
                <h3 className="flex items-center gap-2 text-[15px] font-semibold text-foreground">
                  <Sparkles className="h-3.5 w-3.5" strokeWidth={1.75} /> Generar receta con AI
                </h3>
                <Textarea
                  placeholder="Describe el plato que quieres crear... Ej: Un risotto de champiñones con queso parmesano para 10 personas"
                  value={aiPrompt}
                  onChange={(e) => setAiPrompt(e.target.value)}
                  rows={3}
                  className="bg-background"
                />
                <Button
                  onClick={handleGenerateAI}
                  disabled={aiLoading || !aiPrompt.trim()}
                  size="sm"
                >
                  {aiLoading ? (
                    <>
                      <Loader2 className="h-4 w-4 mr-1 animate-spin" /> Generando...
                    </>
                  ) : (
                    <>
                      <Sparkles className="h-4 w-4 mr-1" strokeWidth={1.75} /> Generar receta
                    </>
                  )}
                </Button>
              </section>
            )}

            {/* Info del plato */}
            <section className="space-y-4">
              <h3 className="text-[15px] font-semibold text-foreground">Información del plato</h3>
              <div className="grid grid-cols-2 gap-3">
                <div className="col-span-2 space-y-1">
                  <label className="text-xs font-medium text-muted-foreground">Nombre</label>
                  <Input value={form.nombre ?? ""} onChange={(e) => setForm({ ...form, nombre: e.target.value })} />
                </div>
                {verPrecios && <div className="space-y-1">
                  <label className="text-xs font-medium text-muted-foreground">Precio de venta</label>
                  <Input
                    type="number"
                    value={form.precio ?? ""}
                    onChange={(e) => setForm({ ...form, precio: e.target.value ? Number(e.target.value) : 0 })}
                    placeholder="Ej: 43500"
                  />
                  <p className="text-[10px] text-muted-foreground">Precio del portafolio comercial</p>
                </div>}
                <div className="space-y-1">
                  <label className="text-xs font-medium text-muted-foreground">Categoría</label>
                  <Select value={form.categoria ?? ""} onValueChange={(v) => setForm({ ...form, categoria: v })}>
                    <SelectTrigger><SelectValue placeholder="Seleccionar" /></SelectTrigger>
                    <SelectContent>{categorias.map((c) => <SelectItem key={c} value={c}>{c}</SelectItem>)}</SelectContent>
                  </Select>
                </div>
                <div className="space-y-1">
                  <label className="text-xs font-medium text-muted-foreground">Tipo menú</label>
                  <Select value={form.tipo_menu ?? "Menu General"} onValueChange={(v) => setForm({ ...form, tipo_menu: v as PlatoCatalogo["tipo_menu"] })}>
                    <SelectTrigger><SelectValue /></SelectTrigger>
                    <SelectContent>
                      <SelectItem value="Menu General">Menu General</SelectItem>
                      <SelectItem value="Armalo a tu Gusto">Armalo a tu Gusto</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
                <div className="space-y-1">
                  <label className="text-xs font-medium text-muted-foreground">{form.es_subreceta ? "Rinde" : "Porciones receta"}</label>
                  <div className="flex gap-2">
                    <Input type="number" value={form.porciones_receta ?? ""} onChange={(e) => setForm({ ...form, porciones_receta: Number(e.target.value) || null })} />
                    {form.es_subreceta && (
                      <Input className="w-24" placeholder="unidad" aria-label="Unidad del rendimiento" value={form.rendimiento_unidad ?? ""}
                        onChange={(e) => setForm({ ...form, rendimiento_unidad: e.target.value.trim() || null })} />
                    )}
                  </div>
                </div>
                <div className="space-y-1">
                  <label className="text-xs font-medium text-muted-foreground">Mano de obra directa (min por receta)</label>
                  <Input type="number" min={0} value={form.minutos_mo_directa ?? ""} onChange={(e) => setForm({ ...form, minutos_mo_directa: e.target.value === "" ? null : Number(e.target.value) })} />
                </div>
                <div className="space-y-1">
                  <label className="text-xs font-medium text-muted-foreground">Mano de obra indirecta (min por receta)</label>
                  <Input type="number" min={0} value={form.minutos_mo_indirecta ?? ""} onChange={(e) => setForm({ ...form, minutos_mo_indirecta: e.target.value === "" ? null : Number(e.target.value) })} />
                </div>
                <div className="space-y-1">
                  <label className="text-xs font-medium text-muted-foreground">Empaque (por porción)</label>
                  <Input type="number" min={0} value={form.costo_empaque ?? ""} onChange={(e) => setForm({ ...form, costo_empaque: e.target.value === "" ? null : Number(e.target.value) })} />
                </div>
                <div className="col-span-2 flex items-center gap-2">
                  <Switch id="termina-sitio" checked={!!form.termina_en_sitio} onCheckedChange={(v) => setForm({ ...form, termina_en_sitio: v })} />
                  <label htmlFor="termina-sitio" className="text-sm">Se termina en el lugar del evento (lleva equipo de cocina y personal de cocina en sitio)</label>
                </div>
                {form.termina_en_sitio && effectiveId && (
                  <div className="col-span-2"><EquipoSitioEditor platoId={effectiveId} /></div>
                )}
                <div className="col-span-2 flex items-center gap-2">
                  <Switch id="es-subreceta" checked={!!form.es_subreceta} onCheckedChange={(v) => setForm({ ...form, es_subreceta: v })} />
                  <label htmlFor="es-subreceta" className="text-sm">Es una sub-receta (salsa, fondo, masa): se usa dentro de otros platos y no aparece en el cotizador</label>
                </div>
                <div className="space-y-1">
                  <label className="text-xs font-medium text-muted-foreground">Tiempo preparación</label>
                  <Input value={form.tiempo_preparacion ?? ""} onChange={(e) => setForm({ ...form, tiempo_preparacion: e.target.value })} />
                </div>
                <div className="space-y-1">
                  <label className="text-xs font-medium text-muted-foreground">Temperatura cocción</label>
                  <Input value={form.temperatura_coccion ?? ""} onChange={(e) => setForm({ ...form, temperatura_coccion: e.target.value })} />
                </div>
                <div className="space-y-1">
                  <label className="text-xs font-medium text-muted-foreground">Rendimiento</label>
                  <Input value={form.rendimiento ?? ""} onChange={(e) => setForm({ ...form, rendimiento: e.target.value })} />
                </div>
                <div className="col-span-2 space-y-1">
                  <label className="text-xs font-medium text-muted-foreground">Notas</label>
                  <Textarea value={form.notas ?? ""} onChange={(e) => setForm({ ...form, notas: e.target.value })} rows={2} />
                </div>
                <div className="col-span-2 space-y-1">
                  <label className="text-xs font-medium text-muted-foreground">
                    Procedimiento
                    {platoData?.recetario_oficial ? <span className="font-normal"> · del recetario oficial ("{platoData.recetario_oficial}")</span> : null}
                  </label>
                  <Textarea value={form.procedimiento ?? ""} onChange={(e) => setForm({ ...form, procedimiento: e.target.value })} rows={8} placeholder="Un paso por línea" />
                </div>
              </div>
            </section>

            {/* Ingredientes */}
            <section className="space-y-4">
              <h3 className="text-[15px] font-semibold text-foreground">Ingredientes</h3>
              <div className="overflow-x-auto">
                <Table>
                  <TableHeader>
                    <TableRow className="border-border hover:bg-transparent">
                      <TableHead className="h-9 text-[12px] font-medium text-muted-foreground">Ingrediente</TableHead>
                      <TableHead className="h-9 text-[12px] font-medium text-muted-foreground w-24">Cantidad</TableHead>
                      <TableHead className="h-9 text-[12px] font-medium text-muted-foreground">Unidad</TableHead>
                      <TableHead className="h-9 text-[12px] font-medium text-muted-foreground text-right">Costo unit.</TableHead>
                      <TableHead className="h-9 text-[12px] font-medium text-muted-foreground text-right">Subtotal</TableHead>
                      <TableHead className="h-9 text-[12px] font-medium text-muted-foreground w-10"></TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {ingredientes.map((pi) => (
                      <TableRow key={pi.ingrediente_id}>
                        <TableCell className="font-medium">{pi.ingrediente?.nombre ?? "—"}</TableCell>
                        <TableCell>
                          <Input
                            type="number"
                            value={pi.cantidad}
                            onChange={(e) => updateCantidad(pi.ingrediente_id, Number(e.target.value))}
                            className="h-7 w-20"
                          />
                        </TableCell>
                        <TableCell className="text-muted-foreground">{pi.ingrediente?.unidad ?? ""}</TableCell>
                        <TableCell className="text-right">{fmt(pi.ingrediente?.costo_por_unidad ?? 0)}</TableCell>
                        <TableCell className="text-right font-medium">{fmt(pi.cantidad * (pi.ingrediente?.costo_por_unidad ?? 0))}</TableCell>
                        <TableCell>
                          <Button aria-label="Quitar" size="icon" variant="ghost" className="h-10 w-10 sm:h-7 sm:w-7 text-muted-foreground hover:text-destructive" onClick={() => removeIngrediente(pi.ingrediente_id)}>
                            <X className="h-4 w-4" />
                          </Button>
                        </TableCell>
                      </TableRow>
                    ))}
                    {ingredientes.length === 0 && (
                      <TableRow><TableCell colSpan={6} className="text-center text-muted-foreground py-4">Sin ingredientes</TableCell></TableRow>
                    )}
                  </TableBody>
                </Table>
              </div>

              {/* Add ingrediente */}
              <IngredienteBuscador
                availableIngredientes={availableIngredientes}
                onAdd={handleAddIngrediente}
              />

              {ingredientes.length > 0 && (
                <p className="text-xs text-muted-foreground">Los ingredientes se guardarán al {effectiveId ? "guardar" : "crear"} el plato.</p>
              )}
            </section>

            {/* QA3 #5 · las sub-recetas (salsas, fondos, masas) son insumos con stock: se agregan como ingrediente. */}
            <p className="text-xs text-muted-foreground">
              ¿Lleva una salsa, fondo o masa que hace la cocina? Agrégala como ingrediente: cada sub-receta con rinde aparece en la lista con su stock.
            </p>

            {/* Ficha de costo completa (F2.3.2): con precio sugerido y margen, solo para quien ve precios */}
            {verPrecios && <FichaCostoCard
              entrada={{
                materiaPrimaReceta: costoTotal,
                porciones: form.porciones_receta,
                costoEmpaque: form.costo_empaque,
                minutosDirecta: form.minutos_mo_directa,
                minutosIndirecta: form.minutos_mo_indirecta,
                precioVigente: form.es_subreceta ? null : form.precio,
                esReventa: platoData?.es_reventa,
              }}
              onUsarSugerido={form.es_subreceta ? undefined : (precio) => setForm({ ...form, precio })}
            />}
            {effectiveId && <OrigenCostoPlato platoId={effectiveId} porcionesEstimadas={platoData?.porciones_estimadas} porciones={form.porciones_receta} />}
            {effectiveId && <RendimientoReceta recetaId={effectiveId} />}

            {/* Botón principal de guardar/crear */}
            {!lectura && (
              <Button onClick={handleSavePlato} disabled={updateMut.isPending || createMut.isPending || upsertIngMut.isPending} className="w-full">
                <Save className="h-4 w-4 mr-2" /> {effectiveId ? "Guardar todo" : "Crear plato"}
              </Button>
            )}
          </fieldset>
        )}
      </SheetContent>
    </Sheet>
  );
}

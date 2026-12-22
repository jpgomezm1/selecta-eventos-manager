import { contar } from "@/lib/formato";
import { ACCESO } from "@/types/roles";
import { useState, useMemo } from "react";
import { useQuery } from "@tanstack/react-query";
import { getPlatosCatalogo, getCostosPorPorcion } from "@/integrations/supabase/apiCotizador";
import type { PlatoCatalogo, PlatoIngrediente } from "@/types/cotizador";
import { Input } from "@/components/ui/input";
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
import { Search, Eye, Plus, ChevronLeft, ChevronRight } from "lucide-react";
import { KPI, KPIFila } from "@/components/Layout/PageHeader";
import { Button } from "@/components/ui/button";
import { useCan } from "@/hooks/useCan";
import PlatoDetailSheet from "./PlatoDetailSheet";
import { calcularFicha } from "@/lib/fichaCosto";
import { useParametrosCosteo } from "@/hooks/useParametrosCosteo";

const POR_CONFIRMAR = "Por confirmar";

export default function PlatosTable() {
  const [search, setSearch] = useState("");
  const [catFilter, setCatFilter] = useState("Todas");
  const [selectedPlatoId, setSelectedPlatoId] = useState<string | null>(null);
  const [sheetOpen, setSheetOpen] = useState(false);
  const [page, setPage] = useState(0);
  const pageSize = 15;
  const can = useCan();
  const puedeCrear = can(ACCESO.recetarioCrearPlato);
  // QA3 #18 · cocina no ve precio de venta ni margen.
  const verPrecios = can(["admin", "comercial", "gerencia", "finanzas"]);

  const { data: platos = [], isLoading: loadingPlatos } = useQuery({
    queryKey: ["platos-catalogo"],
    queryFn: getPlatosCatalogo,
  });

  // Costo por porción calculado en la base: el mismo de la rentabilidad del evento y del tablero.
  const { data: costosPorcion } = useQuery({ queryKey: ["costos-porcion"], queryFn: getCostosPorPorcion });
  const costByPlato = useMemo(() => costosPorcion ?? new Map<string, number>(), [costosPorcion]);

  const filtered = useMemo(() => {
    return platos.filter((p) => {
      const matchSearch = p.nombre.toLowerCase().includes(search.toLowerCase());
      // QA3 #14 · filtro de recetas estimadas o pedidas por comercial que cocina debe confirmar.
      const matchCat =
        catFilter === "Todas" ||
        (catFilter === POR_CONFIRMAR ? !!(p.porciones_estimadas || p.receta_por_confirmar) : p.categoria === catFilter);
      return matchSearch && matchCat;
    });
  }, [platos, search, catFilter]);

  // QA3 #19 · las categorías reales del catálogo, no 5 fijas.
  const categorias = useMemo(
    () => ["Todas", POR_CONFIRMAR, ...[...new Set(platos.map((p) => p.categoria).filter((c): c is string => !!c))].sort((a, b) => a.localeCompare(b, "es"))],
    [platos]
  );
  const porConfirmar = useMemo(() => platos.filter((p) => p.porciones_estimadas || p.receta_por_confirmar).length, [platos]);

  const totalPages = Math.max(1, Math.ceil(filtered.length / pageSize));
  const paged = filtered.slice(page * pageSize, (page + 1) * pageSize);

  const conPrecio = platos.filter((p) => p.precio > 0).length;
  const paramsCosteo = useParametrosCosteo();
  const { costoMinutoDirecta, costoMinutoIndirecta, cifPct, margenPct, redondeo } = paramsCosteo;
  const fichas = useMemo(() => {
    const params = { costoMinutoDirecta, costoMinutoIndirecta, cifPct, margenPct, redondeo };
    return new Map(
      platos.map((p) => [
        p.id,
        calcularFicha(
          {
            materiaPrimaReceta: (costByPlato.get(p.id) ?? 0) * (p.porciones_receta && p.porciones_receta > 0 ? p.porciones_receta : 1),
            porciones: p.porciones_receta,
            costoEmpaque: p.costo_empaque,
            minutosDirecta: p.minutos_mo_directa,
            minutosIndirecta: p.minutos_mo_indirecta,
            precioVigente: p.es_subreceta ? null : p.precio,
            esReventa: p.es_reventa,
          },
          params
        ),
      ])
    );
  }, [platos, costByPlato, costoMinutoDirecta, costoMinutoIndirecta, cifPct, margenPct, redondeo]);
  const debajoDelMargen = [...fichas.values()].filter((f) => f.semaforo === "rojo").length;
  // QA3 #4 · margen negativo casi siempre es una unidad mal escrita (gramos en un insumo por unidad).
  const pierden = [...fichas.values()].filter((f) => f.margenReal != null && f.margenReal < 0).length;
  const costoPromedio = useMemo(() => {
    // QA3 #24 · solo platos que se venden: las preparaciones cuestan por gramo y movían el promedio.
    const vendibles = new Set(platos.filter((p) => !p.es_subreceta).map((p) => p.id));
    const costs = Array.from(costByPlato.entries()).filter(([id, c]) => vendibles.has(id) && c > 0).map(([, c]) => c);
    return costs.length ? costs.reduce((a, b) => a + b, 0) / costs.length : 0;
  }, [costByPlato, platos]);

  const fmt = (n: number) => `$ ${Math.round(n).toLocaleString("es-CO")}`;

  const openDetail = (id: string | null) => {
    setSelectedPlatoId(id);
    setSheetOpen(true);
  };

  if (loadingPlatos) {
    return (
      <div className="flex flex-col items-center justify-center gap-3 py-12">
        <div className="h-8 w-8 animate-pulse rounded-full bg-muted/70" />
        <p className="text-sm italic text-muted-foreground">Cargando platos…</p>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* KPIs */}
      <KPIFila>
        <KPI kicker="Total platos" value={platos.length} />
        <KPI kicker="Con precio definido" value={conPrecio} />
        <KPI kicker="Costo promedio" value={fmt(costoPromedio)} />
        {verPrecios && <KPI kicker={`Debajo del ${margenPct}%`} value={debajoDelMargen} tone={debajoDelMargen ? "destructive" : "neutral"} />}
        {pierden > 0 && <KPI kicker="Pierden plata (revisar unidades)" value={pierden} tone="destructive" />}
      </KPIFila>

      {/* Búsqueda + filtro + nuevo, en una sola barra */}
      <div className="flex flex-wrap items-center gap-2">
        <div className="relative min-w-[200px] flex-1 sm:max-w-xs">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
          <Input placeholder="Buscar plato..." value={search} onChange={(e) => { setSearch(e.target.value); setPage(0); }} className="h-9 pl-10" />
        </div>
        <Select value={catFilter} onValueChange={(v) => { setCatFilter(v); setPage(0); }}>
          <SelectTrigger className="h-9 w-48"><SelectValue /></SelectTrigger>
          <SelectContent>
            {categorias.map((c) => <SelectItem key={c} value={c}>{c === POR_CONFIRMAR ? `${c} (${porConfirmar})` : c}</SelectItem>)}
          </SelectContent>
        </Select>
        {puedeCrear && (
          <Button onClick={() => openDetail(null)} size="sm" className="ml-auto">
            <Plus className="mr-1 h-4 w-4" /> Nuevo plato
          </Button>
        )}
      </div>

      {/* Tabla */}
      <div className="overflow-x-auto">
        <Table>
          <TableHeader>
            <TableRow className="border-border hover:bg-transparent">
              <TableHead className="h-9 text-[12px] font-medium text-muted-foreground">Nombre</TableHead>
              <TableHead className="h-9 text-[12px] font-medium text-muted-foreground">Categoría</TableHead>
              {verPrecios && <TableHead className="h-9 text-[12px] font-medium text-muted-foreground text-right">Precio</TableHead>}
              <TableHead className="h-9 text-[12px] font-medium text-muted-foreground text-right">Costo ingredientes</TableHead>
              {verPrecios && <TableHead className="h-9 text-[12px] font-medium text-muted-foreground text-right">Precio sugerido</TableHead>}
              <TableHead className="h-9 text-[12px] font-medium text-muted-foreground text-right">Porciones</TableHead>
              <TableHead className="h-9 text-[12px] font-medium text-muted-foreground w-12"></TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {paged.map((p) => {
              const costo = costByPlato.get(p.id) ?? 0;
              return (
                <TableRow key={p.id} className="cursor-pointer border-border tabular-nums hover:bg-muted/40" onClick={() => openDetail(p.id)}>
                  <TableCell className="py-2.5 font-medium">
                    {p.nombre}
                    {p.receta_por_confirmar && (
                      <span className="block text-[11px] font-normal text-warning">receta por confirmar (pedido de comercial)</span>
                    )}
                  </TableCell>
                  <TableCell>
                    {p.categoria ? (
                      <span className="text-[13px] text-muted-foreground">{p.categoria}</span>
                    ) : <span className="text-muted-foreground">—</span>}
                  </TableCell>
                  {verPrecios && <TableCell className="text-right">{p.precio > 0 ? fmt(p.precio) : <span className="text-muted-foreground">—</span>}</TableCell>}
                  <TableCell className="text-right">
                    {costo > 0 ? (
                      <>
                        {fmt(costo)}
                        {p.porciones_estimadas && (
                          <span className="block text-[11px] text-warning" title="Porciones estimadas: confirmar con cocina">porciones estimadas</span>
                        )}
                      </>
                    ) : p.sin_insumos ? (
                      // Costo 0 con explicación: el cliente ya respondió que
                      // este plato no lleva insumos. Sin esta marca se ve igual
                      // que una receta que falta cargar.
                      <span className="text-xs text-muted-foreground">no lleva insumos</span>
                    ) : (
                      <span className="text-muted-foreground">—</span>
                    )}
                  </TableCell>
                  {verPrecios && <TableCell className="text-right">{p.es_subreceta ? <span className="text-muted-foreground" title="Preparación: no se vende">—</span> : <PrecioSugerido f={fichas.get(p.id)} fmt={fmt} />}</TableCell>}
                  <TableCell className="text-right">{p.porciones_receta ?? <span className="text-muted-foreground">—</span>}</TableCell>
                  <TableCell>
                    <Button aria-label="Ver detalle" size="icon" variant="ghost" className="h-10 w-10 sm:h-7 sm:w-7" onClick={(e) => { e.stopPropagation(); openDetail(p.id); }}>
                      <Eye className="h-4 w-4" />
                    </Button>
                  </TableCell>
                </TableRow>
              );
            })}
            {filtered.length === 0 && (
              <TableRow><TableCell colSpan={verPrecios ? 7 : 5} className="text-center text-muted-foreground py-8">No se encontraron platos</TableCell></TableRow>
            )}
          </TableBody>
        </Table>
      </div>

      <div className="flex items-center justify-between">
        <p className="text-sm text-muted-foreground">{contar(filtered.length, "plato")}</p>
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

      <PlatoDetailSheet platoId={selectedPlatoId} open={sheetOpen} onOpenChange={setSheetOpen} />
    </div>
  );
}

function PrecioSugerido({ f, fmt }: { f: ReturnType<typeof calcularFicha> | undefined; fmt: (n: number) => string }) {
  if (!f || f.precioSugerido <= 0) return <span className="text-muted-foreground">—</span>;
  const bajo = f.semaforo === "rojo" || f.semaforo === "amarillo";
  return (
    <span className="inline-flex items-center gap-1.5">
      {fmt(f.precioSugerido)}
      {f.margenReal != null && f.margenReal < 0 && (
        <span className="text-xs font-medium text-destructive" title="El costo pasa el precio: revisa que las cantidades estén en la unidad del insumo (und, gr, ml)">
          Pierde plata · revisar unidades
        </span>
      )}
      {bajo && (
        <span
          className={f.semaforo === "rojo" ? "h-2 w-2 rounded-full bg-destructive" : "h-2 w-2 rounded-full bg-warning"}
          title={`Margen con el precio vigente: ${f.margenReal?.toFixed(0)}%`}
          aria-label={`Margen ${f.margenReal?.toFixed(0)}%, por debajo del objetivo`}
        />
      )}
    </span>
  );
}

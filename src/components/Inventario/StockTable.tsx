import { EstadoError } from "@/components/EstadoError";
import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { ingredientesConStock, insumosPrecioDispar, stockComprometido } from "@/integrations/supabase/apiInventario";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";
import { formatCOP, formatFecha, formatNumero } from "@/lib/formato";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import {
  Table, TableBody, TableCell, TableHead, TableHeader, TableRow,
} from "@/components/ui/table";
import { Search, ChevronLeft, ChevronRight } from "lucide-react";
import { KPI, KPIFila } from "@/components/Layout/PageHeader";
import { seguimientoCompras } from "@/integrations/supabase/apiCompras";
import { useCan } from "@/hooks/useCan";
import type { LineaSeguimiento } from "@/lib/seguimientoCompras";

const PAGE_SIZE = 20;

export default function StockTable() {
  const [search, setSearch] = useState("");
  const [page, setPage] = useState(0);
  // QA4 #21 · la bodega de alimentos (y cocina) maneja cantidades, no precios.
  const verPrecios = useCan()(["admin", "gerencia", "finanzas", "compras", "produccion"]);

  const { data: ingredientes = [], isLoading, error, refetch } = useQuery({
    queryKey: ["ingredientes-stock"],
    queryFn: ingredientesConStock,
  });
  const { data: comprometido } = useQuery({ queryKey: ["stock-comprometido"], queryFn: stockComprometido });
  const { data: dispar } = useQuery({ queryKey: ["insumos-precio-dispar"], queryFn: insumosPrecioDispar, staleTime: 10 * 60_000 });
  const [soloComprometidos, setSoloComprometidos] = useState(false);
  // Lo que viene en camino: pedidos enviados o recibidos en parte (2026-12-05).
  const { data: seguimiento = [] } = useQuery({ queryKey: ["seguimiento-compras"], queryFn: () => seguimientoCompras() });
  const porLlegar = new Map<string, LineaSeguimiento[]>();
  for (const l of seguimiento) if (l.pendiente > 0) porLlegar.set(l.ingrediente_id, [...(porLlegar.get(l.ingrediente_id) ?? []), l]);
  const cuantoLlega = (id: string) => (porLlegar.get(id) ?? []).reduce((a, l) => a + l.pendiente, 0);

  const filtered = ingredientes.filter((i) =>
    i.nombre.toLowerCase().includes(search.toLowerCase()) && (!soloComprometidos || (comprometido?.get(i.id)?.comprometido ?? 0) > 0)
  );
  const totalComprometidos = ingredientes.filter((i) => (comprometido?.get(i.id)?.comprometido ?? 0) > 0).length;

  const totalItems = filtered.length;
  const sinStock = filtered.filter((i) => (i.stock_actual ?? 0) <= 0).length;
  const valorTotal = filtered.reduce(
    (acc, i) => acc + (i.stock_actual ?? 0) * i.costo_por_unidad,
    0
  );

  const totalPages = Math.max(1, Math.ceil(totalItems / PAGE_SIZE));
  const paginated = filtered.slice(page * PAGE_SIZE, (page + 1) * PAGE_SIZE);

  const fmt = formatCOP;

  if (error) return <EstadoError error={error} onRetry={() => refetch()} />;

  if (isLoading) {
    return (
      <div className="flex flex-col items-center justify-center gap-3 py-12">
        <div className="h-8 w-8 animate-pulse rounded-full bg-muted/70" />
        <p className="text-sm italic text-muted-foreground">Cargando stock…</p>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* KPIs */}
      <KPIFila>
        <KPI kicker="Total items" value={totalItems} />
        <KPI kicker="Sin stock" value={sinStock} tone={sinStock > 0 ? "destructive" : "neutral"} />
        {verPrecios && <KPI kicker="Valor total" value={fmt(valorTotal)} />}
      </KPIFila>

      {/* Search */}
      <div className="flex flex-wrap items-center gap-2">
        <div className="relative w-full max-w-xs">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
          <Input
            placeholder="Buscar ingrediente..."
            value={search}
            onChange={(e) => { setSearch(e.target.value); setPage(0); }}
            className="h-9 pl-9"
          />
        </div>
        {totalComprometidos > 0 && (
          <Button variant={soloComprometidos ? "secondary" : "ghost"} size="sm" onClick={() => { setSoloComprometidos((v) => !v); setPage(0); }}>
            {soloComprometidos ? "Ver todos" : `Reservados para eventos (${totalComprometidos})`}
          </Button>
        )}
      </div>

      {/* Celular: filas apiladas (la tabla es para computador) */}
      <ul className="divide-y divide-border border-y border-border md:hidden">
        {paginated.length === 0 && (
          <li className="py-8 text-center text-sm text-muted-foreground">No se encontraron ingredientes</li>
        )}
        {paginated.map((i) => {
          const stock = i.stock_actual ?? 0;
          const c = comprometido?.get(i.id);
          const libre = c ? c.libre : stock;
          return (
            <li key={i.id} className="flex items-start justify-between gap-3 py-3 tabular-nums">
              <div className="min-w-0">
                <p className="text-[14px] font-medium text-foreground">{i.nombre}{dispar?.get(i.id) && (
                  <TooltipProvider><Tooltip><TooltipTrigger asChild>
                    <span className="ml-2 whitespace-nowrap rounded border border-warning px-1.5 py-0.5 text-[11px] font-medium text-warning">revisar unidad</span>
                  </TooltipTrigger><TooltipContent className="max-w-sm text-xs">Mismo insumo a precios por unidad muy distintos. Compras debe corregir el factor del producto: {dispar.get(i.id)}</TooltipContent></Tooltip></TooltipProvider>
                )}</p>
                {verPrecios && (
                  <p className="text-[12.5px] text-muted-foreground">
                    {fmt(i.costo_por_unidad)} por {i.unidad}
                    {stock > 0 && ` · ${fmt(stock * i.costo_por_unidad)} en stock`}
                  </p>
                )}
                {cuantoLlega(i.id) > 0 && (
                  <p className="text-[12.5px] text-primary">
                    Por llegar {formatNumero(cuantoLlega(i.id))} {i.unidad}
                  </p>
                )}
                {c && c.comprometido > 0 && (
                  <p className="text-[12.5px] text-muted-foreground">
                    Comprometido {formatNumero(c.comprometido)} ·{" "}
                    <span className={libre < 0 ? "font-semibold text-destructive" : ""}>libre {formatNumero(libre)}</span>
                  </p>
                )}
                {c && c.por_comprar > 0 && (
                  <p className="text-[12.5px] font-medium text-destructive">Falta pedir {formatNumero(c.por_comprar)} {i.unidad} para eventos</p>
                )}
              </div>
              {c?.sin_inventario ? (
                <span className="shrink-0 text-[12.5px] text-muted-foreground">No se inventaría</span>
              ) : (
              <span className={`shrink-0 text-[14px] ${stock <= 0 ? "font-semibold text-destructive" : "text-foreground"}`}>
                {formatNumero(stock)} {i.unidad}
                {stock < 0 && <span className="block text-right text-[11.5px]">usado sin stock</span>}
              </span>
              )}
            </li>
          );
        })}
      </ul>

      <div className="hidden overflow-x-auto md:block">
        <Table>
          <TableHeader>
            <TableRow className="border-border hover:bg-transparent">
              <TableHead className="h-9 text-[12px] font-medium text-muted-foreground">Ingrediente</TableHead>
              <TableHead className="h-9 text-[12px] font-medium text-muted-foreground">Unidad</TableHead>
              <TableHead className="h-9 text-[12px] font-medium text-muted-foreground text-right">Stock actual</TableHead>
              <TableHead className="h-9 text-[12px] font-medium text-muted-foreground text-right">Comprometido</TableHead>
              <TableHead className="h-9 text-[12px] font-medium text-muted-foreground text-right">Libre</TableHead>
              <TableHead className="h-9 text-[12px] font-medium text-muted-foreground text-right">Por llegar</TableHead>
              {verPrecios && <TableHead className="h-9 text-[12px] font-medium text-muted-foreground text-right">Costo/unidad</TableHead>}
              {verPrecios && <TableHead className="h-9 text-[12px] font-medium text-muted-foreground text-right">Valor en stock</TableHead>}
            </TableRow>
          </TableHeader>
          <TableBody>
            {paginated.length === 0 ? (
              <TableRow>
                <TableCell colSpan={verPrecios ? 8 : 6} className="text-center py-8 text-muted-foreground">
                  No se encontraron ingredientes
                </TableCell>
              </TableRow>
            ) : (
              paginated.map((i) => {
                const stock = i.stock_actual ?? 0;
                const c = comprometido?.get(i.id);
                const libre = c ? c.libre : stock;
                return (
                  <TableRow key={i.id} className="border-border tabular-nums">
                    <TableCell className="py-2.5 font-medium">{i.nombre}{dispar?.get(i.id) && (
                  <TooltipProvider><Tooltip><TooltipTrigger asChild>
                    <span className="ml-2 whitespace-nowrap rounded border border-warning px-1.5 py-0.5 text-[11px] font-medium text-warning">revisar unidad</span>
                  </TooltipTrigger><TooltipContent className="max-w-sm text-xs">Mismo insumo a precios por unidad muy distintos. Compras debe corregir el factor del producto: {dispar.get(i.id)}</TooltipContent></Tooltip></TooltipProvider>
                )}</TableCell>
                    <TableCell className="text-muted-foreground">{i.unidad}</TableCell>
                    <TableCell className="text-right">
                      {c?.sin_inventario ? <span className="text-[12px] text-muted-foreground" title="Agua de la llave: cuesta en la receta, no se compra ni se cuenta">No se inventaría</span> : <>
                      <span className={stock <= 0 ? "text-destructive font-semibold" : ""} title={stock < 0 ? "Se usó más de lo que había: se compensa al registrar la preparación o recibir la compra" : undefined}>
                        {formatNumero(stock)}
                      </span>
                      {stock < 0 && <span className="block text-[11.5px] text-destructive">usado sin stock</span>}
                      </>}
                    </TableCell>
                    <TableCell className="text-right">
                      {c && c.comprometido > 0 ? (
                        <TooltipProvider>
                          <Tooltip>
                            <TooltipTrigger className="underline decoration-dotted underline-offset-2">{formatNumero(c.comprometido)}</TooltipTrigger>
                            <TooltipContent>
                              {c.reservas.map((r) => (
                                <p key={r.evento_id} className="text-xs">{r.evento} ({formatFecha(r.fecha)}): {formatNumero(r.cantidad)}</p>
                              ))}
                            </TooltipContent>
                          </Tooltip>
                        </TooltipProvider>
                      ) : (
                        <span className="text-muted-foreground">—</span>
                      )}
                    </TableCell>
                    <TableCell className="text-right">
                      <span className={libre < 0 ? "font-semibold text-destructive" : ""} title={libre < 0 ? "Hay menos stock que lo reservado para eventos" : undefined}>
                        {formatNumero(libre)}
                      </span>
                      {c && c.por_comprar > 0 && (
                        <span className="block text-[11.5px] font-medium text-destructive" title="Lo que piden las solicitudes de compra de eventos próximos y todavía no tiene pedido">
                          falta pedir {formatNumero(c.por_comprar)}
                        </span>
                      )}
                    </TableCell>
                    <TableCell className="text-right">
                      {cuantoLlega(i.id) > 0 ? (
                        <TooltipProvider>
                          <Tooltip>
                            <TooltipTrigger className="text-primary underline decoration-dotted underline-offset-2">{formatNumero(cuantoLlega(i.id))}</TooltipTrigger>
                            <TooltipContent>
                              {porLlegar.get(i.id)!.map((l) => (
                                <p key={l.item_id} className="text-xs">
                                  {l.numero} · {l.proveedor}: {formatNumero(l.pendiente)}{l.fecha_requerida ? ` · para el ${formatFecha(l.fecha_requerida)}` : ""}
                                </p>
                              ))}
                            </TooltipContent>
                          </Tooltip>
                        </TooltipProvider>
                      ) : (
                        <span className="text-muted-foreground">—</span>
                      )}
                    </TableCell>
                    {verPrecios && <TableCell className="text-right">{fmt(i.costo_por_unidad)}</TableCell>}
                    {verPrecios && <TableCell className="text-right">{fmt(stock * i.costo_por_unidad)}</TableCell>}
                  </TableRow>
                );
              })
            )}
          </TableBody>
        </Table>
      </div>

      {/* Pagination */}
      {totalPages > 1 && (
        <div className="flex items-center justify-between">
          <p className="text-sm text-muted-foreground">
            Mostrando {page * PAGE_SIZE + 1}-{Math.min((page + 1) * PAGE_SIZE, totalItems)} de {totalItems}
          </p>
          <div className="flex gap-2">
            <Button aria-label="Anterior" variant="ghost" size="sm" disabled={page === 0} onClick={() => setPage(page - 1)}>
              <ChevronLeft className="h-4 w-4" />
            </Button>
            <Button aria-label="Siguiente" variant="ghost" size="sm" disabled={page >= totalPages - 1} onClick={() => setPage(page + 1)}>
              <ChevronRight className="h-4 w-4" />
            </Button>
          </div>
        </div>
      )}
    </div>
  );
}

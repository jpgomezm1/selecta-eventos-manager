import { supabase } from "@/integrations/supabase/client";
import { useQuery } from "@tanstack/react-query";
import { listCotizaciones, getCotizacionDetalle } from "@/integrations/supabase/apiCotizador";
import { generateSelectaPremiumPDF } from "@/lib/selecta-premium-pdf";
import { useToast } from "@/components/ui/use-toast";
import CotizacionPDFModal from "@/components/CotizacionPDFModal";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Link, useNavigate } from "react-router-dom";
import { useState, useMemo, useEffect } from "react";
import { Calculator, Plus, Search, Eye, AlertTriangle, X, Download, MoreHorizontal } from "lucide-react";
import { cn } from "@/lib/utils";
import { formatCOP, formatFecha } from "@/lib/formato";
import { PageSkeleton } from "@/components/ui/skeletons";
import { PageHeader, KPI } from "@/components/Layout/PageHeader";
import { useCan } from "@/hooks/useCan";

export default function CotizacionesListPage() {
  const nav = useNavigate();
  const { toast } = useToast();
  const can = useCan();
  const puedeCrear = can(["admin", "comercial"]);
  const [searchTerm, setSearchTerm] = useState("");
  const [filterStatus, setFilterStatus] = useState<string>("all");
  const [filterComercial, setFilterComercial] = useState<string>("all");
  const [filterCliente, setFilterCliente] = useState<string>("all");
  const [sortBy, setSortBy] = useState<string>("fecha_desc");
  const [downloadingPdf, setDownloadingPdf] = useState<string | null>(null);
  const [pdfModalOpen, setPdfModalOpen] = useState(false);
  const [selectedCotizacion, setSelectedCotizacion] = useState<Awaited<ReturnType<typeof getCotizacionDetalle>> | null>(null);
  const [currentPage, setCurrentPage] = useState(1);
  const ITEMS_PER_PAGE = 10;

  const { data, isLoading, error } = useQuery({
    queryKey: ["cotizaciones"],
    queryFn: listCotizaciones,
  });

  // Reset page when filters change
  useEffect(() => {
    setCurrentPage(1);
  }, [searchTerm, filterStatus, filterComercial, filterCliente, sortBy]);

  // Obtener lista de comerciales únicos
  const comerciales = useMemo(() => {
    if (!data) return [];
    return [...new Set(data
      .map(c => c.comercial_encargado)
      .filter(Boolean)
    )].sort();
  }, [data]);

  // Obtener lista de clientes únicos
  const clientes = useMemo(() => {
    if (!data) return [];
    const names = data.map(c => c.cliente?.nombre || c.cliente_nombre).filter(Boolean);
    return [...new Set(names)].sort() as string[];
  }, [data]);

  // Filtros y ordenamiento
  const filteredAndSortedData = useMemo(() => {
    if (!data) return [];

    const filtered = data.filter(c => {
      const clienteName = c.cliente?.nombre || c.cliente_nombre || '';
      const clienteEmpresa = c.cliente?.empresa || '';
      const term = searchTerm.toLowerCase();
      const matchesSearch = c.nombre_cotizacion.toLowerCase().includes(term) ||
                           clienteName.toLowerCase().includes(term) ||
                           clienteEmpresa.toLowerCase().includes(term);
      const matchesStatus = filterStatus === 'all' || c.estado === filterStatus;
      const matchesComercial = filterComercial === 'all' || c.comercial_encargado === filterComercial;
      const matchesCliente = filterCliente === 'all' || clienteName === filterCliente;

      return matchesSearch && matchesStatus && matchesComercial && matchesCliente;
    });

    // Ordenamiento
    const ts = (s: string | null | undefined) => {
      if (!s) return 0;
      const t = new Date(s).getTime();
      return Number.isFinite(t) ? t : 0;
    };
    filtered.sort((a, b) => {
      switch (sortBy) {
        case 'fecha_desc':
          return ts(b.created_at) - ts(a.created_at);
        case 'fecha_asc':
          return ts(a.created_at) - ts(b.created_at);
        case 'total_desc':
          return b.total_cotizado - a.total_cotizado;
        case 'total_asc':
          return a.total_cotizado - b.total_cotizado;
        case 'nombre':
          return a.nombre_cotizacion.localeCompare(b.nombre_cotizacion);
        default:
          return 0;
      }
    });

    return filtered;
  }, [data, searchTerm, filterStatus, filterComercial, filterCliente, sortBy]);

  const totalPages = Math.ceil(filteredAndSortedData.length / ITEMS_PER_PAGE);
  const paginatedData = filteredAndSortedData.slice((currentPage - 1) * ITEMS_PER_PAGE, currentPage * ITEMS_PER_PAGE);

  // Estadísticas
  const stats = useMemo(() => {
    if (!data) return { total: 0, pendiente: 0, aprobado: 0, rechazado: 0, totalValue: 0 };

    return {
      total: data.length,
      pendiente: data.filter(c => c.estado === 'Pendiente por Aprobación').length,
      aprobado: data.filter(c => c.estado === 'Cotización Aprobada').length,
      rechazado: data.filter(c => c.estado === 'Rechazada').length,
      totalValue: data.reduce((sum, c) => sum + c.total_cotizado, 0)
    };
  }, [data]);

  // Función para abrir modal de selección de PDF
  const handleOpenPDFModal = async (cotizacionId: string) => {
    try {
      const detalle = await getCotizacionDetalle(cotizacionId);
      setSelectedCotizacion(detalle);
      setPdfModalOpen(true);
    } catch (error) {
      toast({
        title: "Error",
        description: error?.message ?? "No se pudo cargar la información de la cotización.",
        variant: "destructive"
      });
    }
  };

  // Función para generar PDF con opciones seleccionadas
  const handleGeneratePDF = async (selectedVersions: string[]) => {
    if (!selectedCotizacion) return;

    try {
      setDownloadingPdf(selectedCotizacion.cotizacion.id);

      toast({
        title: "Generando PDF Premium...",
        description: "Creando tu propuesta con el mejor diseño."
      });

      // Tasa de IVA vigente para la empresa que factura (parámetro)
      const { data: ivaPct } = await supabase.rpc("get_parametro", {
        p_clave: "iva_pct",
        p_contexto: { emisora_id: (selectedCotizacion.cotizacion as { empresa_emisora_id?: string }).empresa_emisora_id ?? null },
      });
      await generateSelectaPremiumPDF(
        { ...selectedCotizacion, cotizacion: { ...selectedCotizacion.cotizacion, iva_pct: Number(ivaPct ?? 19) } as typeof selectedCotizacion.cotizacion },
        selectedVersions
      );

      toast({
        title: "¡PDF Premium generado!",
        description: "Tu propuesta elegante está lista para enviar al cliente."
      });

      setPdfModalOpen(false);
      setSelectedCotizacion(null);
    } catch (error) {
      toast({
        title: "Error al generar PDF",
        description: error?.message ?? "No se pudo generar la propuesta. Inténtalo de nuevo.",
        variant: "destructive"
      });
    } finally {
      setDownloadingPdf(null);
    }
  };

  if (isLoading) {
    return (
      <PageSkeleton label="Cargando cotizaciones..." />
    );
  }

  if (error) {
    return (
      <div className="flex items-center justify-center h-64">
        <div className="flex flex-col items-center space-y-4 text-center">
          <AlertTriangle className="h-9 w-9 text-destructive" strokeWidth={1.5} />
          <h3 className="text-lg font-semibold text-foreground">Error al cargar cotizaciones</h3>
          <p className="text-muted-foreground">No se pudieron obtener las cotizaciones</p>
          <Button onClick={() => window.location.reload()} variant="outline">
            Reintentar
          </Button>
        </div>
      </div>
    );
  }

  const hayFiltros = !!searchTerm || filterStatus !== "all" || filterCliente !== "all" || filterComercial !== "all";
  const limpiarFiltros = () => {
    setSearchTerm("");
    setFilterStatus("all");
    setFilterCliente("all");
    setFilterComercial("all");
  };

  return (
    <div className="space-y-8">
      <PageHeader
        kicker="Operación"
        title="Cotizaciones"
        description="Propuestas y presupuestos — del brief inicial a la aprobación del cliente."
        actions={
          puedeCrear ? (
            <Button onClick={() => nav("/cotizaciones/nueva")} className="gap-2">
              <Plus className="h-4 w-4" strokeWidth={1.75} />
              Nueva cotización
            </Button>
          ) : null
        }
      />

      {/* KPI editorial */}
      <div className="grid grid-cols-2 gap-x-8 gap-y-6 border-y border-border py-6 md:grid-cols-4">
        <KPI kicker="Total" value={stats.total} />
        <KPI kicker="Pendientes" value={stats.pendiente} tone={stats.pendiente > 0 ? "warning" : "neutral"} />
        <KPI kicker="Aprobadas" value={stats.aprobado} tone="primary" />
        <KPI
          kicker="Valor total"
          value={`$${(stats.totalValue / 1000000).toFixed(1)}`}
          suffix="M"
          tone="primary"
        />
      </div>

      {/* Filtros y búsqueda: una línea, sin caja */}
      <div className="space-y-3">
        <div className="flex flex-col gap-3 lg:flex-row lg:items-center">
          <div className="relative w-full lg:max-w-sm">
            <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
            <Input
              placeholder="Buscar por nombre o cliente"
              aria-label="Buscar cotizaciones"
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              className="h-10 pl-9 pr-9"
            />
            {searchTerm && (
              <Button
                aria-label="Quitar búsqueda"
                variant="ghost"
                size="sm"
                onClick={() => setSearchTerm("")}
                className="absolute right-1 top-1/2 h-8 w-8 -translate-y-1/2 rounded-full p-0"
              >
                <X className="h-4 w-4" />
              </Button>
            )}
          </div>

          <div className="grid grid-cols-2 gap-2 sm:flex sm:flex-wrap sm:items-center">
            <Select value={filterStatus} onValueChange={setFilterStatus}>
              <SelectTrigger aria-label="Estado" className="h-10 sm:w-auto sm:min-w-40 [&>span]:whitespace-nowrap">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">Estado: todos</SelectItem>
                <SelectItem value="Pendiente por Aprobación">Pendientes</SelectItem>
                <SelectItem value="Enviada">Enviadas</SelectItem>
                <SelectItem value="Cotización Aprobada">Aprobadas</SelectItem>
                <SelectItem value="Rechazada">Rechazadas</SelectItem>
              </SelectContent>
            </Select>

            <Select value={filterCliente} onValueChange={setFilterCliente}>
              <SelectTrigger aria-label="Cliente" className="h-10 sm:w-auto sm:min-w-44 sm:max-w-64">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">Cliente: todos</SelectItem>
                {clientes.map((cliente) => (
                  <SelectItem key={cliente} value={cliente}>
                    {cliente}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>

            <Select value={filterComercial} onValueChange={setFilterComercial}>
              <SelectTrigger aria-label="Comercial" className="h-10 sm:w-auto sm:min-w-44 sm:max-w-64">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">Comercial: todos</SelectItem>
                {comerciales.map((comercial) => (
                  <SelectItem key={comercial} value={comercial}>
                    {comercial}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>

            <Select value={sortBy} onValueChange={setSortBy}>
              <SelectTrigger aria-label="Ordenar" className="h-10 sm:w-auto sm:min-w-40">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="fecha_desc">Más recientes</SelectItem>
                <SelectItem value="fecha_asc">Más antiguas</SelectItem>
                <SelectItem value="total_desc">Mayor valor</SelectItem>
                <SelectItem value="total_asc">Menor valor</SelectItem>
                <SelectItem value="nombre">Por nombre</SelectItem>
              </SelectContent>
            </Select>
          </div>
        </div>

        {hayFiltros && (
          <div className="flex items-center gap-3 text-[13px] text-muted-foreground">
            <span>
              <span className="tabular-nums text-foreground">{filteredAndSortedData.length}</span>{" "}
              {filteredAndSortedData.length === 1 ? "cotización" : "cotizaciones"}
            </span>
            <button type="button" onClick={limpiarFiltros} className="underline-offset-4 hover:text-foreground hover:underline">
              Limpiar filtros
            </button>
          </div>
        )}
      </div>

      {/* Lista */}
      {filteredAndSortedData.length === 0 ? (
        <div className="border-y border-border px-4 py-16 text-center">
          <Calculator className="mx-auto mb-3 h-8 w-8 text-muted-foreground/60" strokeWidth={1.25} />
          <h3 className="text-[15px] font-semibold text-foreground">{hayFiltros ? "Sin resultados" : "Sin cotizaciones"}</h3>
          <p className="mx-auto mt-1 max-w-md text-[13px] text-muted-foreground">
            {hayFiltros ? "No hay cotizaciones que coincidan con los filtros." : "Crea la primera cotización para empezar."}
          </p>
          {!hayFiltros && puedeCrear && (
            <Button onClick={() => nav("/cotizaciones/nueva")} size="sm" className="mt-5">
              <Plus className="mr-1.5 h-4 w-4" />
              Nueva cotización
            </Button>
          )}
        </div>
      ) : (
        <>
          <div>
            {/* Encabezado de columnas (solo PC) */}
            <div
              className={cn(
                COLUMNAS,
                "hidden border-b border-border pb-2 text-[11px] font-medium uppercase tracking-[0.12em] text-muted-foreground md:grid"
              )}
            >
              <span>Cotización</span>
              <span>Cliente</span>
              <span>Evento</span>
              <span className="text-right">Invitados</span>
              <span className="text-right">Total</span>
              <span>Estado</span>
              <span className="sr-only">Acciones</span>
            </div>

            <ul>
              {paginatedData.map((c) => {
                const clienteName = c.cliente?.nombre || c.cliente_nombre || "Sin cliente";
                const fecha = c.fecha_evento_estimada ? formatFecha(c.fecha_evento_estimada) : "Sin fecha";
                return (
                  <li
                    key={c.id}
                    className={cn(
                      COLUMNAS,
                      "relative grid grid-cols-[minmax(0,1fr)_auto_auto] items-center gap-x-3 border-b border-border py-3 transition-colors hover:bg-muted/40 md:py-2.5"
                    )}
                  >
                    {/* Nombre: el enlace cubre toda la fila */}
                    <div className="min-w-0">
                      <Link
                        to={`/cotizaciones/${c.id}`}
                        className="block truncate text-[14px] font-medium text-foreground after:absolute after:inset-0 focus-visible:outline-none focus-visible:after:ring-2 focus-visible:after:ring-inset focus-visible:after:ring-ring"
                        title={c.nombre_cotizacion}
                      >
                        {c.nombre_cotizacion}
                      </Link>
                      {/* En celular: cliente · fecha · invitados en una línea gris */}
                      <p className="truncate text-[12.5px] text-muted-foreground md:hidden">
                        {[clienteName, fecha, `${c.numero_invitados} invitados`].join(" · ")}
                      </p>
                    </div>
                    <span className="hidden truncate text-[13px] text-muted-foreground md:block">{clienteName}</span>
                    <span className="hidden text-[13px] tabular-nums text-muted-foreground md:block">{fecha}</span>
                    <span className="hidden text-right text-[13px] tabular-nums text-muted-foreground md:block">
                      {c.numero_invitados}
                    </span>
                    {/* En celular el total y el estado van apilados a la derecha */}
                    <div className="text-right md:contents">
                      <span className="block text-[13.5px] font-medium tabular-nums text-foreground md:text-right">
                        {formatCOP(c.total_cotizado)}
                      </span>
                      <span className="block md:hidden">
                        <EstadoCotizacion estado={c.estado} />
                      </span>
                    </div>
                    <span className="hidden md:block">
                      <EstadoCotizacion estado={c.estado} />
                    </span>
                    <div className="relative z-10">
                      <DropdownMenu>
                        <DropdownMenuTrigger asChild>
                          <Button
                            variant="ghost"
                            size="sm"
                            aria-label={`Más acciones de ${c.nombre_cotizacion}`}
                            className="h-9 w-9 p-0 text-muted-foreground hover:text-foreground"
                            disabled={downloadingPdf === c.id}
                          >
                            {downloadingPdf === c.id ? (
                              <span className="h-4 w-4 animate-spin rounded-full border-2 border-muted-foreground/30 border-t-foreground" />
                            ) : (
                              <MoreHorizontal className="h-4 w-4" />
                            )}
                          </Button>
                        </DropdownMenuTrigger>
                        <DropdownMenuContent align="end">
                          <DropdownMenuItem onSelect={() => nav(`/cotizaciones/${c.id}`)}>
                            <Eye className="mr-2 h-4 w-4" />
                            Abrir cotización
                          </DropdownMenuItem>
                          <DropdownMenuItem onSelect={() => handleOpenPDFModal(c.id)}>
                            <Download className="mr-2 h-4 w-4" />
                            Propuesta Selecta (PDF)
                          </DropdownMenuItem>
                        </DropdownMenuContent>
                      </DropdownMenu>
                    </div>
                  </li>
                );
              })}
            </ul>
          </div>

          {totalPages > 1 && (
            <div className="flex items-center justify-center gap-4 pt-2">
              <Button variant="outline" size="sm" disabled={currentPage === 1} onClick={() => setCurrentPage(p => p - 1)}>
                Anterior
              </Button>
              <span className="text-[13px] tabular-nums text-muted-foreground">Página {currentPage} de {totalPages}</span>
              <Button variant="outline" size="sm" disabled={currentPage === totalPages} onClick={() => setCurrentPage(p => p + 1)}>
                Siguiente
              </Button>
            </div>
          )}
        </>
      )}

      {/* Modal para selección de opciones PDF */}
      {selectedCotizacion && (
        <CotizacionPDFModal
          isOpen={pdfModalOpen}
          onClose={() => {
            setPdfModalOpen(false);
            setSelectedCotizacion(null);
          }}
          versiones={selectedCotizacion.versiones}
          cotizacionName={selectedCotizacion.cotizacion.nombre_cotizacion}
          onDownload={handleGeneratePDF}
          isGenerating={downloadingPdf === selectedCotizacion.cotizacion.id}
        />
      )}
    </div>
  );
}

/** Columnas de la lista en PC: nombre, cliente, fecha, invitados, total, estado, menú. */
const COLUMNAS = "md:grid-cols-[minmax(0,2.2fr)_minmax(0,1.4fr)_96px_80px_128px_104px_36px] md:gap-x-4";

const ESTADO_COTIZACION: Record<string, { label: string; punto: string }> = {
  "Pendiente por Aprobación": { label: "Pendiente", punto: "bg-warning" },
  Enviada: { label: "Enviada", punto: "bg-muted-foreground" },
  "Cotización Aprobada": { label: "Aprobada", punto: "bg-primary" },
  Rechazada: { label: "Rechazada", punto: "bg-destructive" },
};

/** Estado discreto: un punto de color y el texto en gris. */
function EstadoCotizacion({ estado }: { estado: string }) {
  const e = ESTADO_COTIZACION[estado] ?? ESTADO_COTIZACION["Pendiente por Aprobación"];
  return (
    <span className="inline-flex items-center gap-1.5 text-[12.5px] text-muted-foreground">
      <span className={cn("h-1.5 w-1.5 rounded-full", e.punto)} aria-hidden />
      {e.label}
    </span>
  );
}

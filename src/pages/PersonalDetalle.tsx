import { useState, useEffect, useCallback } from "react";
import { Link, useParams, useNavigate } from "react-router-dom";
import { ArrowLeft, Calendar, Eye, Download, BarChart3, User, CreditCard, Filter, ChevronLeft, ChevronRight } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Badge } from "@/components/ui/badge";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Card } from "@/components/ui/card";
import { useToast } from "@/hooks/use-toast";
import { Personal, EventoPersonal, Evento } from "@/types/database";
import { RegistroPagos } from "@/components/Forms/RegistroPagos";
import { getModalidadCobroLabel } from "@/lib/calcularPagoPersonal";
import { parseLocalDate, formatLocalDate } from "@/lib/dateLocal";
import { KPI } from "@/components/Layout/PageHeader";
import { PageSkeleton } from "@/components/ui/skeletons";
import * as XLSX from "xlsx";

interface TrabajoConEvento extends EventoPersonal {
  evento: Evento;
}

const ITEMS_PER_PAGE = 10;

export default function PersonalDetalle() {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const { toast } = useToast();

  const [personal, setPersonal] = useState<Personal | null>(null);
  const [trabajos, setTrabajos] = useState<TrabajoConEvento[]>([]);
  const [loading, setLoading] = useState(true);
  const [filtroEstado, setFiltroEstado] = useState<string>("todos");
  const [currentPage, setCurrentPage] = useState(1);
  useEffect(() => {
    setCurrentPage(1);
  }, [filtroEstado]);

  const fetchPersonalData = useCallback(async () => {
    try {
      const { data, error } = await supabase
        .from("personal")
        .select("*")
        .eq("id", id)
        .single();

      if (error) throw error;
      setPersonal(data as Personal);
    } catch (error) {
      toast({
        title: "Error",
        description: (error as Error)?.message ?? "Error al cargar datos del personal",
        variant: "destructive",
      });
      navigate("/personal");
    }
  }, [id, toast, navigate]);

  const fetchTrabajos = useCallback(async () => {
    try {
      const { data, error } = await supabase
        .from("evento_personal")
        .select(`
          *,
          evento:eventos(*)
        `)
        .eq("personal_id", id)
        .order("created_at", { ascending: false });

      if (error) throw error;
      setTrabajos(data as TrabajoConEvento[] || []);
    } catch (error) {
      toast({
        title: "Error",
        description: (error as Error)?.message ?? "Error al cargar historial de trabajos",
        variant: "destructive",
      });
    } finally {
      setLoading(false);
    }
  }, [id, toast]);

  useEffect(() => {
    if (id) {
      fetchPersonalData();
      fetchTrabajos();
    }
  }, [id, fetchPersonalData, fetchTrabajos]);


  const trabajosFiltrados = trabajos.filter(trabajo => {
    if (filtroEstado === "todos") return true;
    return trabajo.estado_pago === filtroEstado;
  });

  // Pagination
  const totalPages = Math.ceil(trabajosFiltrados.length / ITEMS_PER_PAGE);
  const startIndex = (currentPage - 1) * ITEMS_PER_PAGE;
  const endIndex = startIndex + ITEMS_PER_PAGE;
  const paginatedTrabajos = trabajosFiltrados.slice(startIndex, endIndex);

  const goToPage = (page: number) => {
    setCurrentPage(Math.max(1, Math.min(page, totalPages)));
  };

  const handleExportarHistorial = () => {
    if (trabajosFiltrados.length === 0) {
      toast({
        title: "Sin datos para exportar",
        description: "No hay trabajos en el filtro actual.",
        variant: "destructive",
      });
      return;
    }

    const filas = trabajosFiltrados.map((t) => ({
      Fecha: formatLocalDate(t.evento.fecha_evento, "es-CO"),
      Evento: t.evento.nombre_evento,
      Ubicacion: t.evento.ubicacion ?? "",
      Horas: t.horas_trabajadas ?? "",
      Pago: Number(t.pago_calculado ?? 0),
      Estado: t.estado_pago === "pagado" ? "Pagado" : "Pendiente",
      "Fecha Pago": t.fecha_pago ? formatLocalDate(t.fecha_pago, "es-CO") : "",
      "Metodo Pago": t.metodo_pago ?? "",
    }));

    const ws = XLSX.utils.json_to_sheet(filas);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, "Historial");

    const safeName = (personal?.nombre_completo ?? "empleado")
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-|-$/g, "");
    const today = new Date().toISOString().slice(0, 10);
    XLSX.writeFile(wb, `historial-${safeName}-${today}.xlsx`);

    toast({
      title: "Historial exportado",
      description: `${filas.length} trabajo(s) descargado(s) en Excel.`,
    });
  };

  const totalPendiente = trabajos
    .filter(t => t.estado_pago === 'pendiente')
    .reduce((sum, t) => sum + (t.pago_calculado || 0), 0);

  const totalPagado = trabajos
    .filter(t => t.estado_pago === 'pagado')
    .reduce((sum, t) => sum + (t.pago_calculado || 0), 0);

  const totalTrabajos = trabajos.length;

  const getEstadoBadge = (estado: string, fechaEvento?: string) => {
    if (estado === 'pagado') {
      return (
        <Badge variant="secondary" className="bg-emerald-50 text-emerald-700">
          Pagado
        </Badge>
      );
    }

    if (fechaEvento) {
      const fechaEventoDate = parseLocalDate(fechaEvento) ?? new Date();
      const hoy = new Date();
      const diffDias = Math.floor((hoy.getTime() - fechaEventoDate.getTime()) / (1000 * 60 * 60 * 24));

      if (diffDias > 30) {
        return (
          <Badge variant="secondary" className="bg-red-50 text-red-700">
            Vencido ({diffDias}d)
          </Badge>
        );
      }
    }

    return (
      <Badge variant="secondary" className="bg-orange-50 text-orange-700">
        Pendiente
      </Badge>
    );
  };

  if (loading) {
    return (
      <PageSkeleton label="Cargando información..." />
    );
  }

  if (!personal) {
    return (
      <div className="flex flex-col items-center justify-center h-64 text-center">
        <User className="h-9 w-9 text-muted-foreground/60 mb-4" strokeWidth={1.5} />
        <p className="text-slate-900 font-medium">Personal no encontrado</p>
        <p className="text-slate-500 text-sm mt-1 mb-4">El empleado solicitado no existe en el sistema</p>
        <Button
          onClick={() => navigate("/personal")}
          variant="outline"
          size="sm"
        >
          <ArrowLeft className="h-4 w-4 mr-2" />
          Volver a Personal
        </Button>
      </div>
    );
  }

  const initials = personal.nombre_completo
    .split(" ")
    .map((n) => n[0])
    .join("")
    .slice(0, 2)
    .toUpperCase();

  return (
    <div className="space-y-7">
      {/* Back navigation */}
      <div className="-mt-2">
        <Button
          variant="ghost"
          size="sm"
          onClick={() => navigate("/personal")}
          className="-ml-2 h-7 gap-1.5 text-[11.5px] text-muted-foreground hover:text-foreground"
        >
          <ArrowLeft className="h-3.5 w-3.5" strokeWidth={1.75} />
          Personal
        </Button>
      </div>

      {/* Header editorial */}
      <header className="animate-rise stagger-1 flex flex-col gap-6 border-b border-border/70 pb-7 md:flex-row md:items-end md:justify-between">
        <div className="flex items-start gap-5">
          <div className="flex h-16 w-16 shrink-0 items-center justify-center rounded-full border border-border bg-accent">
            <span className="font-serif text-[20px] font-medium tracking-tight text-primary">
              {initials}
            </span>
          </div>
          <div className="min-w-0 space-y-2">
            <span className="kicker">Empleado</span>
            <h1 className="font-serif text-[32px] leading-[1.05] tracking-[-0.028em] text-foreground md:text-[40px]">
              {personal.nombre_completo}
            </h1>
            <div className="flex flex-wrap items-center gap-x-4 gap-y-1 pt-1 text-[12.5px] text-muted-foreground">
              <span className="inline-flex rounded-full border border-border bg-card px-2.5 py-0.5 text-[10.5px] font-semibold uppercase tracking-[0.14em] text-foreground">
                {personal.rol}
              </span>
              <span className="tabular-nums">CC {personal.numero_cedula}</span>
            </div>
          </div>
        </div>

        <div className="text-right">
          <div className="kicker mb-1.5">Tarifa</div>
          <div className="font-serif text-[26px] leading-none tracking-tight tabular-nums text-foreground">
            ${Number(personal.tarifa).toLocaleString("es-CO")}
          </div>
          <div className="mt-1 text-[11.5px] italic text-muted-foreground">
            {getModalidadCobroLabel(personal.modalidad_cobro)}
          </div>
        </div>
      </header>

      {/* KPIs */}
      <div className="animate-rise stagger-2 grid grid-cols-2 gap-x-8 gap-y-6 border-b border-border pb-6 md:grid-cols-4">
        <KPI kicker="Trabajos totales" value={totalTrabajos} />
        <KPI
          kicker="Pendiente"
          value={`$${totalPendiente.toLocaleString("es-CO")}`}
          tone={totalPendiente > 0 ? "warning" : "neutral"}
        />
        <KPI
          kicker="Total pagado"
          value={`$${totalPagado.toLocaleString("es-CO")}`}
          tone="primary"
        />
        <KPI
          kicker="Promedio / evento"
          value={`$${totalTrabajos > 0 ? Math.round((totalPagado + totalPendiente) / totalTrabajos).toLocaleString("es-CO") : "0"}`}
        />
      </div>

      {/* Tabs */}
      <Card>
        <Tabs defaultValue="historial">
          <div className="p-4 border-b border-slate-200">
            <TabsList className="grid w-full max-w-md grid-cols-3 h-9">
              <TabsTrigger value="historial" className="text-xs">
                <Calendar className="h-3.5 w-3.5 mr-1.5" />
                Historial
              </TabsTrigger>
              <TabsTrigger value="pagos" className="text-xs">
                <CreditCard className="h-3.5 w-3.5 mr-1.5" />
                Pagos
              </TabsTrigger>
              <TabsTrigger value="estadisticas" className="text-xs">
                <BarChart3 className="h-3.5 w-3.5 mr-1.5" />
                Stats
              </TabsTrigger>
            </TabsList>
          </div>

          {/* Tab: Historial */}
          <TabsContent value="historial" className="m-0">
            {/* Filtros */}
            <div className="p-4 border-b border-slate-200">
              <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
                <div className="flex items-center gap-3">
                  <Select value={filtroEstado} onValueChange={setFiltroEstado}>
                    <SelectTrigger className="w-48 h-9">
                      <Filter className="h-4 w-4 mr-2 text-slate-400" />
                      <SelectValue placeholder="Filtrar por estado" />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="todos">Todos los estados</SelectItem>
                      <SelectItem value="pendiente">Pendientes</SelectItem>
                      <SelectItem value="pagado">Pagados</SelectItem>
                    </SelectContent>
                  </Select>

                  <Link to="/personal/liquidacion" className="text-sm text-primary underline-offset-2 hover:underline">
                    Los pagos se hacen en la liquidación quincenal →
                  </Link>
                </div>

                <Button variant="outline" size="sm" className="h-9" onClick={handleExportarHistorial}>
                  <Download className="h-4 w-4 mr-2" />
                  Exportar
                </Button>
              </div>
            </div>

            {/* Tabla o estado vacío */}
            {trabajosFiltrados.length === 0 ? (
              <div className="flex flex-col items-center justify-center py-12 px-4 text-center">
                <Calendar className="h-9 w-9 text-muted-foreground/60 mb-4" strokeWidth={1.5} />
                <p className="text-slate-900 font-medium">
                  {trabajos.length === 0 ? "Sin trabajos registrados" : "Sin resultados"}
                </p>
                <p className="text-slate-500 text-sm mt-1">
                  {trabajos.length === 0
                    ? "Este empleado aún no tiene eventos asignados"
                    : "Intenta con otros criterios de búsqueda"
                  }
                </p>
              </div>
            ) : (
              <>
                <Table>
                  <TableHeader>
                    <TableRow className="bg-muted/40 hover:bg-muted/40">
                      <TableHead className="font-medium">Fecha</TableHead>
                      <TableHead className="font-medium">Evento</TableHead>
                      <TableHead className="font-medium">Horas</TableHead>
                      <TableHead className="font-medium">Pago</TableHead>
                      <TableHead className="font-medium">Estado</TableHead>
                      <TableHead className="w-[100px]"></TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {paginatedTrabajos.map((trabajo) => (
                      <TableRow key={trabajo.id} className="group">
                        <TableCell className="text-slate-600">
                          {formatLocalDate(trabajo.evento.fecha_evento, 'es-CO', {
                            day: '2-digit',
                            month: 'short',
                            year: 'numeric'
                          })}
                        </TableCell>
                        <TableCell>
                          <button
                            className="font-medium text-slate-900 hover:text-selecta-green transition-colors text-left"
                            onClick={() => navigate(`/eventos`)}
                          >
                            {trabajo.evento.nombre_evento}
                          </button>
                        </TableCell>
                        <TableCell className="text-slate-600">
                          {trabajo.horas_trabajadas ? `${trabajo.horas_trabajadas}h` : '-'}
                        </TableCell>
                        <TableCell>
                          <span className="font-medium text-slate-900">
                            ${Number(trabajo.pago_calculado || 0).toLocaleString("es-CO")}
                          </span>
                        </TableCell>
                        <TableCell>
                          {getEstadoBadge(trabajo.estado_pago, trabajo.evento.fecha_evento)}
                        </TableCell>
                        <TableCell>
                          <div className="flex items-center justify-end gap-1 opacity-0 group-hover:opacity-100 transition-opacity">
                            <Button aria-label="Ver detalle"
                              variant="ghost"
                              size="sm"
                              onClick={() => navigate(`/eventos/${trabajo.evento.id}`)}
                              className="h-8 w-8 p-0"
                            >
                              <Eye className="h-4 w-4 text-slate-500" />
                            </Button>
                          </div>
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>

                {/* Pagination */}
                {totalPages > 1 && (
                  <div className="flex items-center justify-between px-4 py-3 border-t border-slate-200">
                    <p className="text-sm text-slate-500">
                      {startIndex + 1}-{Math.min(endIndex, trabajosFiltrados.length)} de {trabajosFiltrados.length}
                    </p>
                    <div className="flex items-center gap-1">
                      <Button aria-label="Anterior"
                        variant="outline"
                        size="sm"
                        onClick={() => goToPage(currentPage - 1)}
                        disabled={currentPage === 1}
                        className="h-8 w-8 p-0"
                      >
                        <ChevronLeft className="h-4 w-4" />
                      </Button>

                      {Array.from({ length: totalPages }, (_, i) => i + 1)
                        .filter(page => {
                          if (totalPages <= 5) return true;
                          if (page === 1 || page === totalPages) return true;
                          if (page >= currentPage - 1 && page <= currentPage + 1) return true;
                          return false;
                        })
                        .map((page, index, array) => (
                          <span key={page} className="flex items-center">
                            {index > 0 && array[index - 1] !== page - 1 && (
                              <span className="px-1 text-slate-400">...</span>
                            )}
                            <Button
                              variant={currentPage === page ? "default" : "ghost"}
                              size="sm"
                              onClick={() => goToPage(page)}
                              className={`h-8 w-8 p-0 ${
                                currentPage === page ? "bg-selecta-green hover:bg-selecta-green/90" : ""
                              }`}
                            >
                              {page}
                            </Button>
                          </span>
                        ))
                      }

                      <Button aria-label="Siguiente"
                        variant="outline"
                        size="sm"
                        onClick={() => goToPage(currentPage + 1)}
                        disabled={currentPage === totalPages}
                        className="h-8 w-8 p-0"
                      >
                        <ChevronRight className="h-4 w-4" />
                      </Button>
                    </div>
                  </div>
                )}
              </>
            )}
          </TabsContent>

          {/* Tab: Pagos */}
          <TabsContent value="pagos" className="p-4">
            <RegistroPagos empleadoId={id!} empleadoNombre={personal.nombre_completo} />
          </TabsContent>

          {/* Tab: Estadísticas */}
          <TabsContent value="estadisticas" className="p-4">
            <div className="flex flex-col items-center justify-center py-12">
              <div className="w-12 h-12 bg-purple-50 rounded-full flex items-center justify-center mb-4">
                <BarChart3 className="h-6 w-6 text-purple-600" />
              </div>
              <p className="text-slate-900 font-medium">Estadísticas Avanzadas</p>
              <p className="text-slate-500 text-sm mt-1 mb-4">Análisis de rendimiento y métricas</p>
              <Badge variant="secondary" className="bg-purple-50 text-purple-700">
                Próximamente
              </Badge>
            </div>
          </TabsContent>
        </Tabs>
      </Card>

      {/* Dialog: Liquidación Consolidada */}
    </div>
  );
}

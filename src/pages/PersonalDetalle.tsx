import { useState, useEffect, useCallback } from "react";
import { Link, useParams, useNavigate } from "react-router-dom";
import { ArrowLeft, Calendar, Download, BarChart3, User, CreditCard, Filter, ChevronLeft, ChevronRight } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { EstadoPunto } from "@/components/Layout/EstadoPunto";
import { PestanasLista, Pestana } from "@/components/Layout/PestanasSubrayadas";
import { formatCOP } from "@/lib/formato";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Tabs, TabsContent } from "@/components/ui/tabs";
import { useToast } from "@/hooks/use-toast";
import { Personal, EventoPersonal, Evento } from "@/types/database";
import { RegistroPagos } from "@/components/Forms/RegistroPagos";
import { getModalidadCobroLabel } from "@/lib/calcularPagoPersonal";
import { parseLocalDate, formatLocalDate } from "@/lib/dateLocal";
import { KPI, KPIFila } from "@/components/Layout/PageHeader";
import { PageSkeleton } from "@/components/ui/skeletons";
import * as XLSX from "xlsx";
import { AnticiposPanel, CorregirPagoDialog, PagarTurnoDialog } from "@/components/Personal/PlanBPersonal";
import { useCan } from "@/hooks/useCan";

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
  // B6: pagar un turno suelto o corregir uno pagado.
  const [accion, setAccion] = useState<{ tipo: "pagar" | "corregir"; t: TrabajoConEvento } | null>(null);
  const can = useCan();
  const puedePagar = can(["admin", "personal", "finanzas"]);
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

  const estadoTrabajo = (estado: string, fechaEvento?: string) => {
    if (estado === 'pagado') return <EstadoPunto tono="primary">Pagado</EstadoPunto>;

    if (fechaEvento) {
      const fechaEventoDate = parseLocalDate(fechaEvento) ?? new Date();
      const hoy = new Date();
      const diffDias = Math.floor((hoy.getTime() - fechaEventoDate.getTime()) / (1000 * 60 * 60 * 24));

      if (diffDias > 30) return <EstadoPunto tono="destructive">Vencido ({diffDias}d)</EstadoPunto>;
    }

    return <EstadoPunto tono="warning">Pendiente</EstadoPunto>;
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
        <p className="font-medium text-foreground">Personal no encontrado</p>
        <p className="mb-4 mt-1 text-sm text-muted-foreground">El empleado solicitado no existe en el sistema</p>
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

      {/* Encabezado: nombre y datos en una línea; tarifa a la derecha. */}
      <header className="flex flex-col gap-4 border-b border-border pb-6 md:flex-row md:items-start md:justify-between">
        <div className="flex min-w-0 items-start gap-4">
          <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full bg-muted text-muted-foreground">
            <span className="text-[15px] font-medium">{initials}</span>
          </div>
          <div className="min-w-0 space-y-1">
            <h1 className="font-serif text-[28px] leading-[1.1] tracking-[-0.02em] text-foreground md:text-[34px]">
              {personal.nombre_completo}
            </h1>
            <p className="text-[13px] tabular-nums text-muted-foreground">
              {personal.rol} · CC {personal.numero_cedula}
            </p>
          </div>
        </div>

        <div className="shrink-0 md:text-right">
          <p className="text-[11px] font-medium uppercase tracking-[0.12em] text-muted-foreground">Tarifa</p>
          <p className="font-serif text-[26px] leading-none tracking-tight tabular-nums text-foreground">
            {formatCOP(personal.tarifa)}
          </p>
          <p className="mt-1 text-[12.5px] text-muted-foreground">{getModalidadCobroLabel(personal.modalidad_cobro)}</p>
        </div>
      </header>

      {/* KPIs */}
      <KPIFila>
        <KPI kicker="Trabajos totales" value={totalTrabajos} />
        <KPI kicker="Pendiente" value={formatCOP(totalPendiente)} tone={totalPendiente > 0 ? "warning" : "neutral"} />
        <KPI kicker="Total pagado" value={formatCOP(totalPagado)} />
        <KPI
          kicker="Promedio / evento"
          value={formatCOP(totalTrabajos > 0 ? Math.round((totalPagado + totalPendiente) / totalTrabajos) : 0)}
        />
      </KPIFila>

      {/* Pestañas */}
      <Tabs defaultValue="historial">
        <PestanasLista>
          <Pestana value="historial" icon={Calendar}>Historial</Pestana>
          <Pestana value="pagos" icon={CreditCard}>Pagos</Pestana>
          <Pestana value="estadisticas" icon={BarChart3}>Estadísticas</Pestana>
        </PestanasLista>

        {/* Tab: Historial */}
        <TabsContent value="historial" className="mt-6 space-y-4">
          {/* Filtros */}
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-3">
              <Select value={filtroEstado} onValueChange={setFiltroEstado}>
                <SelectTrigger className="h-9 w-48">
                  <Filter className="mr-2 h-4 w-4 text-muted-foreground" />
                  <SelectValue placeholder="Filtrar por estado" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="todos">Todos los estados</SelectItem>
                  <SelectItem value="pendiente">Pendientes</SelectItem>
                  <SelectItem value="pagado">Pagados</SelectItem>
                </SelectContent>
              </Select>

              <Link to="/personal/liquidacion" className="text-[13px] text-primary underline-offset-2 hover:underline">
                Los pagos se hacen en la liquidación quincenal →
              </Link>
            </div>

            <Button variant="ghost" size="sm" className="h-9" onClick={handleExportarHistorial}>
              <Download className="mr-2 h-4 w-4" />
              Exportar
            </Button>
          </div>

          {/* Lista o estado vacío */}
          {trabajosFiltrados.length === 0 ? (
            <div className="flex flex-col items-center justify-center border-y border-border px-4 py-10 text-center">
              <Calendar className="mb-2 h-6 w-6 text-muted-foreground/60" strokeWidth={1.5} />
              <p className="text-[14px] font-medium text-foreground">
                {trabajos.length === 0 ? "Sin trabajos registrados" : "Sin resultados"}
              </p>
              <p className="mt-0.5 text-[13px] text-muted-foreground">
                {trabajos.length === 0
                  ? "Este empleado aún no tiene eventos asignados"
                  : "Intenta con otros criterios de búsqueda"}
              </p>
            </div>
          ) : (
            <div>
              <Table>
                <TableHeader>
                  <TableRow className="border-border hover:bg-transparent">
                    <TableHead className="h-9 text-[12px] font-medium text-muted-foreground">Fecha</TableHead>
                    <TableHead className="h-9 text-[12px] font-medium text-muted-foreground">Evento</TableHead>
                    <TableHead className="hidden h-9 text-[12px] font-medium text-muted-foreground sm:table-cell">Horas</TableHead>
                    <TableHead className="h-9 text-right text-[12px] font-medium text-muted-foreground">Pago</TableHead>
                    <TableHead className="hidden h-9 text-[12px] font-medium text-muted-foreground sm:table-cell">Estado</TableHead>
                    {puedePagar && <TableHead className="h-9" />}
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {paginatedTrabajos.map((trabajo) => (
                    <TableRow
                      key={trabajo.id}
                      role="link"
                      tabIndex={0}
                      onClick={() => navigate(`/eventos/${trabajo.evento.id}`)}
                      onKeyDown={(e) => {
                        if (e.key === "Enter" && e.target === e.currentTarget) navigate(`/eventos/${trabajo.evento.id}`);
                      }}
                      className="cursor-pointer border-border hover:bg-muted/40 focus-visible:bg-muted/40 focus-visible:outline-none"
                    >
                      <TableCell className="whitespace-nowrap py-2.5 text-[13px] tabular-nums text-muted-foreground">
                        {formatLocalDate(trabajo.evento.fecha_evento, "es-CO", {
                          day: "2-digit",
                          month: "short",
                          year: "numeric",
                        })}
                      </TableCell>
                      <TableCell className="py-2.5">
                        <span className="text-[13.5px] font-medium text-foreground">{trabajo.evento.nombre_evento}</span>
                        {/* Celular: estado debajo del nombre */}
                        <span className="mt-0.5 block sm:hidden">{estadoTrabajo(trabajo.estado_pago, trabajo.evento.fecha_evento)}</span>
                      </TableCell>
                      <TableCell className="hidden py-2.5 text-[13px] tabular-nums text-muted-foreground sm:table-cell">
                        {trabajo.horas_trabajadas ? `${trabajo.horas_trabajadas} h` : "—"}
                      </TableCell>
                      <TableCell className="py-2.5 text-right text-[13px] font-medium tabular-nums text-foreground">
                        {formatCOP(trabajo.pago_calculado || 0)}
                      </TableCell>
                      <TableCell className="hidden py-2.5 sm:table-cell">
                        {estadoTrabajo(trabajo.estado_pago, trabajo.evento.fecha_evento)}
                      </TableCell>
                      {puedePagar && (
                        <TableCell className="py-2.5 text-right" onClick={(e) => e.stopPropagation()} onKeyDown={(e) => e.stopPropagation()}>
                          {trabajo.estado_pago === "pagado" ? (
                            <Button size="sm" variant="ghost" className="h-8 text-xs" onClick={() => setAccion({ tipo: "corregir", t: trabajo })}>
                              Corregir pago
                            </Button>
                          ) : !(trabajo as { ausente?: boolean }).ausente && parseLocalDate(trabajo.evento.fecha_evento) <= new Date() ? (
                            <Button size="sm" variant="ghost" className="h-8 text-xs" onClick={() => setAccion({ tipo: "pagar", t: trabajo })}>
                              Pagar este turno
                            </Button>
                          ) : null}
                        </TableCell>
                      )}
                    </TableRow>
                  ))}
                </TableBody>
              </Table>

              {/* Pagination */}
              {totalPages > 1 && (
                <div className="mt-4 flex items-center justify-between">
                  <p className="text-xs tabular-nums text-muted-foreground">
                    {startIndex + 1}–{Math.min(endIndex, trabajosFiltrados.length)} de {trabajosFiltrados.length}
                  </p>
                  <div className="flex items-center gap-1">
                    <Button aria-label="Anterior"
                      variant="ghost"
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
                            <span className="px-1 text-muted-foreground/60">…</span>
                          )}
                          <Button
                            variant={currentPage === page ? "secondary" : "ghost"}
                            size="sm"
                            onClick={() => goToPage(page)}
                            className="h-8 w-8 p-0 text-[12px] tabular-nums"
                          >
                            {page}
                          </Button>
                        </span>
                      ))
                    }

                    <Button aria-label="Siguiente"
                      variant="ghost"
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
            </div>
          )}
        </TabsContent>

        {/* Tab: Pagos */}
        <TabsContent value="pagos" className="mt-6">
          <div className="space-y-8">
            <AnticiposPanel personalId={id!} />
            <RegistroPagos empleadoId={id!} empleadoNombre={personal.nombre_completo} />
          </div>
        </TabsContent>

        {/* Tab: Estadísticas */}
        <TabsContent value="estadisticas" className="mt-6">
          <div className="flex flex-col items-center justify-center border-y border-border py-10 text-center">
            <BarChart3 className="mb-2 h-6 w-6 text-muted-foreground/60" strokeWidth={1.5} />
            <p className="text-[14px] font-medium text-foreground">Estadísticas avanzadas</p>
            <p className="mt-0.5 text-[13px] text-muted-foreground">Análisis de rendimiento y métricas · próximamente</p>
          </div>
        </TabsContent>
      </Tabs>
      {accion?.tipo === "pagar" && (
        <PagarTurnoDialog
          abierto
          eventoPersonalId={accion.t.id}
          evento={`${accion.t.evento.nombre_evento} · ${formatLocalDate(accion.t.evento.fecha_evento, "es-CO")}`}
          onCerrar={() => { setAccion(null); fetchTrabajos(); }}
        />
      )}
      {accion?.tipo === "corregir" && (
        <CorregirPagoDialog
          abierto
          eventoPersonalId={accion.t.id}
          evento={`${accion.t.evento.nombre_evento} · ${formatLocalDate(accion.t.evento.fecha_evento, "es-CO")}`}
          pagado={Number(accion.t.pago_calculado ?? 0)}
          onCerrar={() => { setAccion(null); fetchTrabajos(); }}
        />
      )}
    </div>
  );
}

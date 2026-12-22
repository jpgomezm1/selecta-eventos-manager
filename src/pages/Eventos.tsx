import { ESTADO_EVENTO_LABEL } from "@/lib/estadosEvento";
import { useState, useEffect, useMemo, useCallback } from "react";
import { Calendar, DollarSign, List, CalendarDays, Search, ChevronLeft, ChevronRight } from "lucide-react";
import { format, parse, startOfWeek, getDay } from "date-fns";
import { es } from "date-fns/locale";
import { Calendar as BigCalendar, dateFnsLocalizer, Views } from 'react-big-calendar';
import { listEventosConPersonal } from "@/integrations/supabase/apiPersonal";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { useToast } from "@/hooks/use-toast";
import { EventoConPersonal } from "@/types/database";
import { fetchChecklistDataBatch } from "@/integrations/supabase/apiEventoChecklist";
import { computeChecklist } from "@/lib/eventoChecklist";
import type { ChecklistResult } from "@/lib/eventoChecklist";
import 'react-big-calendar/lib/css/react-big-calendar.css';
import { useNavigate } from "react-router-dom";
import { parseLocalDate } from "@/lib/dateLocal";
import { PageHeader } from "@/components/Layout/PageHeader";
import { PageSkeleton } from "@/components/ui/skeletons";
import { EstadoPunto, type TonoEstado } from "@/components/Layout/EstadoPunto";
import { formatCOP } from "@/lib/formato";
import { useCan } from "@/hooks/useCan";
import { ACCESO } from "@/types/roles";
import { cn } from "@/lib/utils";

const localizer = dateFnsLocalizer({
  format,
  parse,
  // startOfWeek debe respetar la fecha que recibe (NO usar new Date());
  // si no, el grid del calendario muestra los eventos en columna equivocada.
  startOfWeek: (date: Date) => startOfWeek(date, { weekStartsOn: 1 }),
  getDay,
  locales: { es },
});

const ITEMS_PER_PAGE = 25;

interface CalendarEvent {
  id: string;
  title: string;
  start: Date;
  end: Date;
  resource: EventoConPersonal;
}

export default function EventosPage() {
  const verPrecios = useCan()(ACCESO.preciosVenta);
  const nav = useNavigate();
  const [eventos, setEventos] = useState<EventoConPersonal[]>([]);
  const [loading, setLoading] = useState(true);
  const [viewMode, setViewMode] = useState<'grid' | 'calendar'>('grid');
  const [searchTerm, setSearchTerm] = useState('');
  const [estadoFilter, setEstadoFilter] = useState<'all' | 'proximo' | 'hoy' | 'pasado_pendiente' | 'pasado_liquidado'>('all');
  const [currentPage, setCurrentPage] = useState(1);
  const [checklistMap, setChecklistMap] = useState<Record<string, ChecklistResult>>({});
  const { toast } = useToast();

  const fetchEventos = useCallback(async () => {
    try {
      const eventosConPersonal = await listEventosConPersonal();
      setEventos(eventosConPersonal);

      // Fetch checklist data for all events
      const ids = eventosConPersonal.map((e) => e.id);
      if (ids.length > 0) {
        try {
          const batch = await fetchChecklistDataBatch(ids);
          const map: Record<string, ChecklistResult> = {};
          for (const id of ids) {
            if (batch[id]) {
              map[id] = computeChecklist(batch[id]);
            }
          }
          setChecklistMap(map);
        } catch (err) {
          toast({
            title: "Progreso no disponible",
            description: err?.message ?? "No se pudo cargar el checklist de los eventos.",
            variant: "destructive",
          });
        }
      }
    } catch (error) {
      toast({
        title: "Error",
        description: (error as Error)?.message ?? "Error al cargar los eventos",
        variant: "destructive",
      });
    } finally {
      setLoading(false);
    }
  }, [toast]);

  useEffect(() => {
    fetchEventos();
  }, [fetchEventos]);

  const getEventStatus = useCallback((fechaEvento: string) => {
    const eventDate = parseLocalDate(fechaEvento);
    if (!eventDate)
      return {
        status: "Sin fecha",
        variant: "border-border bg-muted/40 text-muted-foreground",
      };
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    eventDate.setHours(0, 0, 0, 0);
    if (eventDate < today)
      return {
        status: "Pasado",
        variant: "border-border bg-muted/40 text-muted-foreground",
      };
    if (eventDate.getTime() === today.getTime())
      return {
        status: "Hoy",
        variant: "border-primary/30 bg-primary/10 text-primary",
      };
    return {
      status: "Próximo",
      variant: "border-primary/25 bg-primary/10 text-primary",
    };
  }, []);

  // Filtrar eventos
  const filteredEventos = useMemo(() => {
    const term = searchTerm.toLowerCase();
    return eventos.filter((evento) => {
      const matchesSearch = term === '' ||
        evento.nombre_evento.toLowerCase().includes(term) ||
        evento.ubicacion?.toLowerCase().includes(term);

      let matchesEstado = true;
      if (estadoFilter !== 'all') {
        const { status } = getEventStatus(evento.fecha_evento);
        const liquidado = evento.estado_liquidacion === 'liquidado';
        switch (estadoFilter) {
          case 'proximo':
            matchesEstado = status === 'Próximo';
            break;
          case 'hoy':
            matchesEstado = status === 'Hoy';
            break;
          case 'pasado_pendiente':
            matchesEstado = status === 'Pasado' && !liquidado;
            break;
          case 'pasado_liquidado':
            matchesEstado = status === 'Pasado' && liquidado;
            break;
        }
      }

      return matchesSearch && matchesEstado;
    });
  }, [eventos, searchTerm, estadoFilter, getEventStatus]);

  useEffect(() => {
    setCurrentPage(1);
  }, [searchTerm, estadoFilter]);

  const totalPages = Math.ceil(filteredEventos.length / ITEMS_PER_PAGE);
  const startIndex = (currentPage - 1) * ITEMS_PER_PAGE;
  const paginatedEventos = filteredEventos.slice(startIndex, startIndex + ITEMS_PER_PAGE);

  const calendarEvents: CalendarEvent[] = useMemo(
    () =>
      filteredEventos
        .map((evento) => {
          const date = parseLocalDate(evento.fecha_evento);
          if (!date) return null;
          return {
            id: evento.id,
            title: evento.nombre_evento,
            start: date,
            end: date,
            resource: evento,
          };
        })
        .filter((e): e is CalendarEvent => e !== null),
    [filteredEventos]
  );

  const eventStyleGetter = (event: CalendarEvent) => {
    const { status } = getEventStatus(event.resource.fecha_evento);
    const isLiquidado = event.resource.estado_liquidacion === "liquidado";

    // Colores de marca 2026. Pasado sin liquidar: pétalo (pendiente); próximo: oliva; liquidado: cielo.
    let backgroundColor = "hsl(var(--selecta-petalo) / 0.45)";
    let borderColor = "hsl(var(--selecta-petalo-oscuro))";
    let textColor = "hsl(var(--foreground))";

    if (status === "Hoy" || status === "Próximo") {
      backgroundColor = "hsl(var(--primary))";
      borderColor = "hsl(var(--selecta-magenta))";
      textColor = "hsl(var(--primary-foreground))";
    }
    if (isLiquidado) {
      backgroundColor = "hsl(var(--selecta-cielo))";
      borderColor = "hsl(var(--selecta-cielo-oscuro))";
      textColor = "hsl(var(--foreground))";
    }

    return {
      style: {
        backgroundColor,
        borderLeft: `3px solid ${borderColor}`,
        borderRadius: "6px",
        color: textColor,
        fontSize: "12px",
        padding: "2px 6px",
      },
    };
  };

  const getIncompleteHints = (eventoId: string): string[] => {
    const cl = checklistMap[eventoId];
    if (!cl) return [];
    return cl.items.filter((i) => !i.completed).map((i) => i.label).slice(0, 2);
  };

  const estadoDe = (evento: EventoConPersonal): { label: string; tono: TonoEstado } => {
    if (evento.estado === "cancelado") return { label: ESTADO_EVENTO_LABEL.cancelado, tono: "destructive" };
    if (evento.estado === "tentativo") return { label: ESTADO_EVENTO_LABEL.tentativo, tono: "warning" };
    const { status } = getEventStatus(evento.fecha_evento);
    return { label: status, tono: status === "Hoy" || status === "Próximo" ? "primary" : "muted" };
  };

  const fechaCorta = (fecha: string) => {
    const d = parseLocalDate(fecha);
    return d ? format(d, "EEE d MMM yyyy", { locale: es }) : "Sin fecha";
  };

  const abrir = (id: string) => nav(`/eventos/${id}`);

  if (loading) {
    return (
      <PageSkeleton label="Cargando eventos..." />
    );
  }

  return (
    <div className="space-y-6">
      <PageHeader
        title="Eventos"
        description={`${eventos.length} ${eventos.length === 1 ? "evento registrado" : "eventos registrados"} · se crean al aprobar una cotización`}
      />

      {/* Filtros: una sola barra compacta */}
      <div className="flex flex-wrap items-center gap-2">
        <div className="relative min-w-[180px] flex-1 sm:max-w-xs">
          <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            placeholder="Buscar evento o lugar…"
            aria-label="Buscar evento"
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
            className="h-9 pl-9"
          />
        </div>
        <Select value={estadoFilter} onValueChange={(v) => setEstadoFilter(v as typeof estadoFilter)}>
          <SelectTrigger className="h-9 w-auto min-w-[150px] sm:w-56" aria-label="Estado">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">Todos los estados</SelectItem>
            <SelectItem value="proximo">Próximos</SelectItem>
            <SelectItem value="hoy">Hoy</SelectItem>
            <SelectItem value="pasado_pendiente">Pasados · pendientes de liquidar</SelectItem>
            <SelectItem value="pasado_liquidado">Pasados · liquidados</SelectItem>
          </SelectContent>
        </Select>
        <div className="ml-auto flex items-center rounded-md border border-border p-0.5">
          <Button
            variant="ghost"
            size="sm"
            onClick={() => setViewMode('grid')}
            aria-pressed={viewMode === 'grid'}
            className={cn("h-8 px-2.5", viewMode === 'grid' ? "bg-muted text-foreground hover:bg-muted" : "text-muted-foreground")}
          >
            <List className="h-4 w-4 sm:mr-1.5" />
            <span className="hidden sm:inline">Lista</span>
          </Button>
          <Button
            variant="ghost"
            size="sm"
            onClick={() => setViewMode('calendar')}
            aria-pressed={viewMode === 'calendar'}
            className={cn("h-8 px-2.5", viewMode === 'calendar' ? "bg-muted text-foreground hover:bg-muted" : "text-muted-foreground")}
          >
            <CalendarDays className="h-4 w-4 sm:mr-1.5" />
            <span className="hidden sm:inline">Calendario</span>
          </Button>
        </div>
      </div>

      {/* Content */}
      {viewMode === 'calendar' ? (
        <div className="h-[620px] overflow-hidden">
          <style>{`
            .rbc-calendar {
              font-family: inherit;
            }
            .rbc-toolbar {
              margin-bottom: 16px;
            }
            .rbc-header {
              background: hsl(var(--muted) / 0.4);
              border-bottom: 1px solid hsl(var(--border));
              color: hsl(var(--muted-foreground));
              font-weight: 500;
              font-size: 12px;
              padding: 10px 8px;
            }
            .rbc-month-view, .rbc-time-view {
              border-color: hsl(var(--border));
              border-radius: 6px;
            }
            .rbc-day-bg + .rbc-day-bg,
            .rbc-month-row + .rbc-month-row,
            .rbc-time-header-content,
            .rbc-time-content > * + * > * {
              border-color: hsl(var(--border));
            }
            .rbc-today {
              background-color: hsl(var(--primary) / 0.06);
            }
            .rbc-off-range-bg {
              background-color: hsl(var(--muted) / 0.3);
            }
            .rbc-off-range {
              color: hsl(var(--muted-foreground) / 0.5);
            }
            .rbc-event {
              font-size: 12px;
              font-weight: 500;
            }
            .rbc-event:hover {
              opacity: 0.85;
              cursor: pointer;
            }
            .rbc-date-cell {
              padding: 8px;
              color: hsl(var(--foreground));
            }
            .rbc-button-link {
              color: hsl(var(--foreground));
            }
            .rbc-show-more {
              color: hsl(var(--primary));
              font-weight: 500;
            }
            .rbc-toolbar button {
              color: hsl(var(--foreground));
              border-color: hsl(var(--border));
              border-radius: 6px;
              font-size: 13px;
            }
            .rbc-toolbar button:hover,
            .rbc-toolbar button:focus {
              background-color: hsl(var(--muted) / 0.5);
              border-color: hsl(var(--border));
            }
            .rbc-toolbar button.rbc-active,
            .rbc-toolbar button.rbc-active:hover {
              background-color: hsl(var(--primary));
              border-color: hsl(var(--primary));
              color: hsl(var(--primary-foreground));
            }
            .rbc-toolbar-label {
              font-family: var(--font-serif, serif);
              font-size: 17px;
              color: hsl(var(--foreground));
            }
          `}</style>
          <BigCalendar
            localizer={localizer}
            culture="es"
            events={calendarEvents}
            startAccessor="start"
            endAccessor="end"
            views={[Views.MONTH, Views.WEEK, Views.AGENDA]}
            defaultView={Views.MONTH}
            messages={{
              next: "Siguiente",
              previous: "Anterior",
              today: "Hoy",
              month: "Mes",
              week: "Semana",
              agenda: "Agenda",
              date: "Fecha",
              time: "Hora",
              event: "Evento",
              noEventsInRange: "No hay eventos en este rango",
              showMore: (total) => `+ ${total} más`,
            }}
            eventPropGetter={eventStyleGetter}
            onSelectEvent={(event) => nav(`/eventos/${event.resource.id}`)}
            popup
          />
        </div>
      ) : filteredEventos.length === 0 ? (
        <div className="flex flex-col items-center justify-center border-y border-border px-4 py-16 text-center">
          <Calendar className="mb-3 h-8 w-8 text-muted-foreground/40" strokeWidth={1.25} />
          <h3 className="text-[15px] font-medium text-foreground">
            {eventos.length === 0 ? "No hay eventos registrados" : "Sin resultados"}
          </h3>
          <p className="mt-1 text-sm text-muted-foreground">
            {eventos.length === 0
              ? "Los eventos se crean al aprobar una cotización."
              : "Intenta con otros criterios de búsqueda."}
          </p>
        </div>
      ) : (
        <div>
          {/* Encabezado de columnas (solo PC) */}
          <div className="hidden grid-cols-[minmax(0,1fr)_150px_130px_150px_130px_32px] items-center gap-4 border-b border-border px-2 pb-2 text-[12px] text-muted-foreground md:grid">
            <span>Evento</span>
            <span>Fecha</span>
            <span>Estado</span>
            <span>Progreso</span>
            <span className="text-right">{verPrecios ? "Cotizado" : ""}</span>
            <span />
          </div>

          <ul>
            {paginatedEventos.map((evento) => {
              const estado = estadoDe(evento);
              const cl = checklistMap[evento.id];
              const hints = getIncompleteHints(evento.id);
              const liquidado = evento.estado_liquidacion === "liquidado";
              const pagarPersonal = !liquidado && evento.personal.length > 0;

              return (
                <li
                  key={evento.id}
                  role="link"
                  tabIndex={0}
                  onClick={() => abrir(evento.id)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") abrir(evento.id);
                  }}
                  className="group cursor-pointer border-b border-border px-2 py-3 transition-colors hover:bg-muted/40 focus-visible:bg-muted/40 focus-visible:outline-none md:grid md:grid-cols-[minmax(0,1fr)_150px_130px_150px_130px_32px] md:items-center md:gap-4"
                >
                  {/* Nombre + lugar (en celular, también fecha y estado) */}
                  <div className="min-w-0">
                    <div className="flex items-start justify-between gap-3">
                      <p className="truncate text-[14px] font-medium text-foreground">{evento.nombre_evento}</p>
                      <EstadoPunto tono={estado.tono} className="md:hidden">{estado.label}</EstadoPunto>
                    </div>
                    <p className="mt-0.5 truncate text-[12.5px] text-muted-foreground">
                      <span className="first-letter:uppercase md:hidden">{fechaCorta(evento.fecha_evento)} · </span>
                      {evento.ubicacion || "Sin ubicación"}
                      {" · "}
                      {evento.personal?.length || 0} empleados
                    </p>
                    {/* Celular: progreso y valor en una línea */}
                    <div className="mt-1.5 flex items-center gap-3 text-[12px] text-muted-foreground md:hidden">
                      {cl && (
                        <span className="tabular-nums">
                          {cl.completedCount}/{cl.totalCount} tareas
                        </span>
                      )}
                      {liquidado && <span>Liquidado</span>}
                      {verPrecios && <span className="ml-auto tabular-nums text-foreground">{formatCOP(evento.costo_total || 0)}</span>}
                    </div>
                  </div>

                  <span className="hidden text-[13px] tabular-nums text-muted-foreground first-letter:uppercase md:block">
                    {fechaCorta(evento.fecha_evento)}
                  </span>

                  <div className="hidden flex-col gap-0.5 md:flex">
                    <EstadoPunto tono={estado.tono}>{estado.label}</EstadoPunto>
                    {liquidado && <span className="pl-3 text-[11.5px] text-muted-foreground">Liquidado</span>}
                  </div>

                  <div className="hidden min-w-0 md:block" title={hints.length ? `Falta: ${hints.join(", ")}` : undefined}>
                    {cl ? (
                      <div className="flex items-center gap-2">
                        <span className="h-1 flex-1 overflow-hidden rounded-full bg-muted">
                          <span className="block h-full rounded-full bg-primary/80" style={{ width: `${cl.percent}%` }} />
                        </span>
                        <span className="w-9 text-right text-[12px] tabular-nums text-muted-foreground">{cl.percent}%</span>
                      </div>
                    ) : (
                      <span className="text-[12px] text-muted-foreground">—</span>
                    )}
                  </div>

                  <span className="hidden text-right text-[13px] tabular-nums text-foreground md:block">
                    {verPrecios ? formatCOP(evento.costo_total || 0) : null}
                  </span>

                  <div className="hidden justify-end md:flex">
                    {pagarPersonal && (
                      <Button
                        variant="ghost"
                        size="sm"
                        onClick={(e) => {
                          e.stopPropagation();
                          nav("/personal/liquidacion");
                        }}
                        className="h-7 w-7 p-0 text-muted-foreground opacity-0 transition-opacity hover:text-foreground focus-visible:opacity-100 group-hover:opacity-100"
                        aria-label="Pagar al personal en la liquidación quincenal"
                        title="El personal se paga en la liquidación quincenal"
                      >
                        <DollarSign className="h-4 w-4" />
                      </Button>
                    )}
                  </div>
                </li>
              );
            })}
          </ul>

          {/* Pagination */}
          {totalPages > 1 && (
            <div className="mt-4 flex items-center justify-between">
              <p className="text-xs tabular-nums text-muted-foreground">
                {startIndex + 1}–{Math.min(startIndex + ITEMS_PER_PAGE, filteredEventos.length)} de{" "}
                {filteredEventos.length}
              </p>
              <div className="flex items-center gap-1">
                <Button aria-label="Anterior"
                  variant="ghost"
                  size="sm"
                  onClick={() => setCurrentPage((p) => Math.max(1, p - 1))}
                  disabled={currentPage === 1}
                  className="h-8 w-8 p-0"
                >
                  <ChevronLeft className="h-4 w-4" />
                </Button>
                {Array.from({ length: totalPages }, (_, i) => i + 1)
                  .filter((page) => {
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
                        onClick={() => setCurrentPage(page)}
                        className="h-8 w-8 p-0 tabular-nums"
                      >
                        {page}
                      </Button>
                    </span>
                  ))}
                <Button aria-label="Siguiente"
                  variant="ghost"
                  size="sm"
                  onClick={() => setCurrentPage((p) => Math.min(totalPages, p + 1))}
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
    </div>
  );
}

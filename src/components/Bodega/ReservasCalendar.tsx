import { mensajeError } from "@/lib/errores";
import { useEffect, useMemo, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { reservasCalendario } from "@/integrations/supabase/apiMenaje";
import { MenajeReservaCal } from "@/types/menaje";
import { Calendar as BigCalendar, dateFnsLocalizer, Views } from "react-big-calendar";
import { format, parse, startOfWeek, getDay } from "date-fns";
import { es } from "date-fns/locale";
import "react-big-calendar/lib/css/react-big-calendar.css";
import { CalendarX } from "lucide-react";
import { VacioPlano } from "@/components/Layout/SeccionPlana";
import ReservaDetalleDialog from "./ReservaDetalleDialog";
import { KPI, KPIFila } from "@/components/Layout/PageHeader";
import { parseLocalDate } from "@/lib/dateLocal";
import { useToast } from "@/hooks/use-toast";

const localizer = dateFnsLocalizer({
  format,
  parse,
  // startOfWeek debe respetar la fecha que recibe (NO usar new Date());
  // si no, el grid del calendario muestra los eventos en columna equivocada.
  startOfWeek: (date: Date) => startOfWeek(date, { weekStartsOn: 1 }),
  getDay,
  locales: { es },
});

type CalEvent = {
  id: string;
  title: string;
  start: Date;
  end: Date;
  resource: MenajeReservaCal;
};

export default function ReservasCalendar() {
  const qc = useQueryClient();
  const { toast } = useToast();
  const [range, setRange] = useState<{ from: Date; to: Date }>(() => {
    const now = new Date();
    const start = new Date(now.getFullYear(), now.getMonth(), 1);
    const end = new Date(now.getFullYear(), now.getMonth() + 1, 0);
    return { from: start, to: end };
  });

  const [selectedReserva, setSelectedReserva] = useState<MenajeReservaCal | null>(null);
  const [dialogOpen, setDialogOpen] = useState(false);

  const fromStr = format(range.from, "yyyy-MM-dd");
  const toStr = format(range.to, "yyyy-MM-dd");

  const { data: reservas, isLoading, error } = useQuery({
    queryKey: ["bodega-cal", fromStr, toStr],
    queryFn: () => reservasCalendario(fromStr, toStr),
  });

  useEffect(() => {
    if (error) {
      toast({
        title: "No se pudo cargar el calendario de reservas",
        description: mensajeError(error),
        variant: "destructive",
      });
    }
  }, [error, toast]);

  const events: CalEvent[] = useMemo(() => {
    return (reservas ?? []).map((r) => ({
      id: r.reserva_id,
      title: `${r.nombre_evento} • ${r.items.length} ${r.items.length === 1 ? "ítem" : "ítems"}`,
      start: parseLocalDate(r.fecha_inicio) ?? new Date(),
      end: parseLocalDate(r.fecha_fin) ?? new Date(),
      resource: r,
    }));
  }, [reservas]);

  // Stats
  const stats = useMemo(() => {
    const totalReservas = reservas?.length ?? 0;
    const totalItems = reservas?.reduce((sum, r) => sum + r.items.length, 0) ?? 0;
    const now = new Date();
    const eventosActivos = reservas?.filter((r) => {
      const start = parseLocalDate(r.fecha_inicio);
      const end = parseLocalDate(r.fecha_fin);
      return start && end && start <= now && end >= now;
    }).length ?? 0;

    return { totalReservas, totalItems, eventosActivos };
  }, [reservas]);

  const onRangeChange = (r) => {
    if (Array.isArray(r)) {
      const from = r[0];
      const to = r[r.length - 1];
      setRange({ from, to });
    } else if (r.start && r.end) {
      setRange({ from: r.start, to: r.end });
    }
  };

  const onSelectEvent = (e: CalEvent) => {
    setSelectedReserva(e.resource);
    setDialogOpen(true);
  };

  // Color por estado, con los tokens del tema
  const eventStyleGetter = (event: CalEvent) => {
    const estado = event.resource.estado;
    let backgroundColor: string;

    switch (estado) {
      case "confirmado":
        backgroundColor = "hsl(var(--primary))";
        break;
      case "devuelto":
        backgroundColor = "hsl(var(--muted-foreground))";
        break;
      default:
        backgroundColor = "hsl(var(--warning))"; // borrador
    }

    return {
      style: {
        backgroundColor,
        borderRadius: "6px",
        opacity: 0.95,
        color: "hsl(var(--primary-foreground))",
        border: "0px",
        display: "block",
        fontSize: "12px",
        padding: "2px 8px",
      },
    };
  };

  return (
    <div className="space-y-6">
      <KPIFila>
        <KPI kicker="Reservas en el periodo" value={stats.totalReservas} />
        <KPI
          kicker="Eventos activos hoy"
          value={stats.eventosActivos}
          tone={stats.eventosActivos > 0 ? "primary" : "neutral"}
        />
        <KPI kicker="Elementos reservados" value={stats.totalItems} />
      </KPIFila>

      {/* Leyenda inline */}
      <div className="flex flex-wrap items-center gap-x-5 gap-y-2 text-[12px]">
        <div className="flex items-center gap-2">
          <span className="inline-block h-2 w-2 rounded-full bg-warning" />
          <span className="text-muted-foreground">Borrador</span>
        </div>
        <div className="flex items-center gap-2">
          <span className="inline-block h-2 w-2 rounded-full bg-primary" />
          <span className="text-muted-foreground">Confirmado</span>
        </div>
        <div className="flex items-center gap-2">
          <span className="inline-block h-2 w-2 rounded-full bg-muted-foreground" />
          <span className="text-muted-foreground">Devuelto</span>
        </div>
        <div className="ml-auto flex items-center gap-3 text-xs">
          <span className="tabular-nums text-muted-foreground">
            {format(range.from, "MMM yyyy", { locale: es })}
          </span>
          {isLoading && <span className="text-muted-foreground">Cargando…</span>}
        </div>
      </div>

      {/* Calendario */}
      <div>
        <div className="h-[620px] overflow-hidden">
          <style>{`
              .rbc-calendar {
                font-family: inherit;
              }
              .rbc-header {
                background: transparent;
                border-bottom: 1px solid hsl(var(--border));
                color: hsl(var(--muted-foreground));
                font-weight: 500;
                font-size: 12px;
                padding: 8px;
              }
              .rbc-month-view, .rbc-time-view {
                border-color: hsl(var(--border));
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
              events={events}
              startAccessor="start"
              endAccessor="end"
              views={[Views.MONTH, Views.WEEK, Views.AGENDA]}
              defaultView={Views.MONTH}
              onRangeChange={onRangeChange}
              onSelectEvent={onSelectEvent}
              eventPropGetter={eventStyleGetter}
              popup
              popupOffset={{ x: 10, y: 10 }}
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
                noEventsInRange: "No hay eventos en este rango de fechas",
                showMore: (total) => `+${total} mas`,
              }}
            />
        </div>
      </div>

      {/* Empty state */}
      {!isLoading && reservas && reservas.length === 0 && (
        <VacioPlano
          icono={CalendarX}
          titulo="No hay reservas en este periodo"
          texto="Selecciona un rango diferente o verifica que existan eventos programados."
        />
      )}

      {/* Reserva detail dialog */}
      {selectedReserva && (
        <ReservaDetalleDialog
          open={dialogOpen}
          onOpenChange={setDialogOpen}
          reservaCal={selectedReserva}
          onUpdated={() => qc.invalidateQueries({ queryKey: ["bodega-cal"] })}
        />
      )}
    </div>
  );
}

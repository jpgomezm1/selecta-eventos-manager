import { useState, useEffect, useCallback } from "react";
import { useNavigate } from "react-router-dom";
import {
  MapPin,
  Search,
  Eye,
  Mail,
  MessageSquare,
  FileText,
  CalendarOff,
  Clock,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Input } from "@/components/ui/input";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { supabase } from "@/integrations/supabase/client";
import { useToast } from "@/hooks/use-toast";
import { EventoConPersonal, Personal } from "@/types/database";
import { parseLocalDate, formatLocalDate } from "@/lib/dateLocal";
import { KPI, KPIFila } from "@/components/Layout/PageHeader";
import { EstadoPunto, type TonoEstado } from "@/components/Layout/EstadoPunto";
import { cn } from "@/lib/utils";

type EstadoEvento = "sin-personal" | "sin-horarios" | "completo";

const ESTADO_LABEL: Record<EstadoEvento, string> = {
  "sin-personal": "Sin personal",
  "sin-horarios": "Sin horarios",
  completo: "Listo",
};

export function ProximosEventos() {
  const [eventos, setEventos] = useState<EventoConPersonal[]>([]);
  const [personal, setPersonal] = useState<Personal[]>([]);
  const [loading, setLoading] = useState(true);
  const [filtroTiempo, setFiltroTiempo] = useState("proximos-7");
  const [filtroEmpleado, setFiltroEmpleado] = useState("todos");
  const [filtroEstado, setFiltroEstado] = useState("todos");
  const [busqueda, setBusqueda] = useState("");
  const [empleadoSeleccionado, setEmpleadoSeleccionado] = useState<Personal | null>(null);
  const [eventosEmpleado, setEventosEmpleado] = useState<EventoConPersonal[]>([]);
  const [isModalEmpleadoOpen, setIsModalEmpleadoOpen] = useState(false);
  const navigate = useNavigate();
  const { toast } = useToast();

  const cargarDatos = useCallback(async () => {
    try {
      const { data: personalData } = await supabase
        .from("personal")
        .select("*")
        .order("nombre_completo");

      const hoy = new Date();
      const fechaFin = new Date();

      switch (filtroTiempo) {
        case "proximos-3":
          fechaFin.setDate(hoy.getDate() + 3);
          break;
        case "proximos-7":
          fechaFin.setDate(hoy.getDate() + 7);
          break;
        case "proximos-30":
          fechaFin.setDate(hoy.getDate() + 30);
          break;
        default:
          fechaFin.setFullYear(hoy.getFullYear() + 1);
      }

      const { data: eventosData } = await supabase
        .from("eventos")
        .select(
          `
          *,
          evento_personal(
            *,
            personal(*)
          )
        `
        )
        .neq("estado", "cancelado") // F0.5.8
        .gte("fecha_evento", hoy.toISOString().split("T")[0])
        .lte("fecha_evento", fechaFin.toISOString().split("T")[0])
        .order("fecha_evento", { ascending: true });

      const eventosTransformados =
        eventosData?.map((evento) => ({
          ...evento,
          personal:
            evento.evento_personal?.map((ep) => ({
              ...ep.personal,
              ...ep,
              evento_personal_id: ep.id,
            })) || [],
        })) || [];

      setPersonal((personalData as Personal[]) || []);
      setEventos(eventosTransformados as EventoConPersonal[]);
    } catch (error) {
      console.error("Error cargando datos:", error);
      toast({
        title: "Error",
        description: (error as Error)?.message ?? "Error al cargar los datos",
        variant: "destructive",
      });
    } finally {
      setLoading(false);
    }
  }, [filtroTiempo, toast]);

  const cargarEventosEmpleado = useCallback(async () => {
    if (!empleadoSeleccionado) return;

    try {
      const fechaFin = new Date();
      fechaFin.setDate(fechaFin.getDate() + 30);

      const { data } = await supabase
        .from("eventos")
        .select(
          `
          *,
          evento_personal!inner(
            *,
            personal(*)
          )
        `
        )
        .neq("estado", "cancelado") // F0.5.8
        .eq("evento_personal.personal_id", empleadoSeleccionado.id)
        .gte("fecha_evento", new Date().toISOString().split("T")[0])
        .lte("fecha_evento", fechaFin.toISOString().split("T")[0])
        .order("fecha_evento", { ascending: true });

      const eventosTransformados =
        data?.map((evento) => ({
          ...evento,
          personal:
            evento.evento_personal?.map((ep) => ({
              ...ep.personal,
              ...ep,
              evento_personal_id: ep.id,
            })) || [],
        })) || [];

      setEventosEmpleado(eventosTransformados as EventoConPersonal[]);
    } catch (error) {
      console.error("Error cargando eventos del empleado:", error);
    }
  }, [empleadoSeleccionado]);

  useEffect(() => {
    cargarDatos();
  }, [cargarDatos]);

  useEffect(() => {
    if (empleadoSeleccionado) cargarEventosEmpleado();
  }, [empleadoSeleccionado, cargarEventosEmpleado]);

  const getEstadoEvento = (evento: EventoConPersonal): EstadoEvento => {
    const personalAsignado = evento.personal?.length || 0;
    if (personalAsignado === 0) return "sin-personal";
    const sinHorarios = evento.personal?.filter((p) => !p.hora_inicio || !p.hora_fin).length || 0;
    if (sinHorarios > 0) return "sin-horarios";
    return "completo";
  };

  const eventosFiltrados = eventos.filter((evento) => {
    if (filtroEmpleado !== "todos") {
      const tieneEmpleado = evento.personal?.some((p) => p.id === filtroEmpleado);
      if (!tieneEmpleado) return false;
    }
    if (filtroEstado !== "todos") {
      const estado = getEstadoEvento(evento);
      if (estado !== filtroEstado) return false;
    }
    if (busqueda) {
      const termino = busqueda.toLowerCase();
      const coincide =
        evento.nombre_evento.toLowerCase().includes(termino) ||
        evento.ubicacion.toLowerCase().includes(termino) ||
        evento.personal?.some((p) => p.nombre_completo.toLowerCase().includes(termino));
      if (!coincide) return false;
    }
    return true;
  });

  const generarMensajeWhatsApp = (empleado: Personal) => {
    if (eventosEmpleado.length === 0) return;

    const mensaje =
      `Hola ${empleado.nombre_completo}, tu cronograma para los próximos eventos:\n\n` +
      eventosEmpleado
        .map((evento) => {
          const fecha = formatLocalDate(evento.fecha_evento, "es-CO", {
            weekday: "long",
            day: "numeric",
            month: "long",
          });
          const personal = evento.personal?.find((p) => p.id === empleado.id);
          const horario =
            personal?.hora_inicio && personal?.hora_fin
              ? `${personal.hora_inicio}-${personal.hora_fin}`
              : "Horario por confirmar";
          return `· ${fecha.charAt(0).toUpperCase() + fecha.slice(1)} — ${evento.nombre_evento} (${evento.ubicacion}) ${horario}`;
        })
        .join("\n") +
      `\n\nTotal eventos: ${eventosEmpleado.length}`;

    navigator.clipboard.writeText(mensaje);
    toast({
      title: "Mensaje copiado",
      description: "Cronograma listo para enviar por WhatsApp",
    });
  };

  const stats = {
    total: eventosFiltrados.length,
    sinPersonal: eventosFiltrados.filter((e) => getEstadoEvento(e) === "sin-personal").length,
    sinHorarios: eventosFiltrados.filter((e) => getEstadoEvento(e) === "sin-horarios").length,
    completos: eventosFiltrados.filter((e) => getEstadoEvento(e) === "completo").length,
  };

  if (loading) {
    return (
      <div>
        <SeccionTitulo titulo="Próximos eventos" detalle="Cargando…" />
        <div className="mt-5 space-y-2">
          {[1, 2, 3].map((i) => (
            <div key={i} className="h-12 animate-pulse rounded-md bg-muted/70" />
          ))}
        </div>
      </div>
    );
  }

  return (
    <div>
      <SeccionTitulo titulo="Próximos eventos" detalle="Servicios programados y su cobertura de personal" />

      {/* KPIs: números sin cajas */}
      <KPIFila className="mt-5">
        <KPI kicker="Eventos" value={stats.total} />
        <KPI kicker="Sin personal" value={stats.sinPersonal} tone={stats.sinPersonal > 0 ? "destructive" : "neutral"} />
        <KPI kicker="Sin horarios" value={stats.sinHorarios} tone={stats.sinHorarios > 0 ? "warning" : "neutral"} />
        <KPI kicker="Listos" value={stats.completos} />
      </KPIFila>

      {/* Filtros: una sola barra compacta */}
      <div className="mt-6 flex flex-wrap items-center gap-2">
        <div className="relative min-w-[180px] flex-1">
          <Search className="absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" strokeWidth={1.75} />
          <Input
            placeholder="Buscar evento, lugar o empleado…"
            aria-label="Buscar"
            value={busqueda}
            onChange={(e) => setBusqueda(e.target.value)}
            className="h-9 pl-9 text-[13px]"
          />
        </div>
        <Select value={filtroTiempo} onValueChange={setFiltroTiempo}>
          <SelectTrigger className="h-9 w-auto min-w-[140px] text-[13px]" aria-label="Periodo">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="proximos-3">Próximos 3 días</SelectItem>
            <SelectItem value="proximos-7">Próximos 7 días</SelectItem>
            <SelectItem value="proximos-30">Próximos 30 días</SelectItem>
            <SelectItem value="todos">Todos</SelectItem>
          </SelectContent>
        </Select>
        <Select value={filtroEstado} onValueChange={setFiltroEstado}>
          <SelectTrigger className="h-9 w-auto min-w-[120px] text-[13px]" aria-label="Estado">
            <SelectValue placeholder="Estado" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="todos">Todos los estados</SelectItem>
            <SelectItem value="sin-personal">Sin personal</SelectItem>
            <SelectItem value="sin-horarios">Sin horarios</SelectItem>
            <SelectItem value="completo">Listos</SelectItem>
          </SelectContent>
        </Select>
        <Select value={filtroEmpleado} onValueChange={setFiltroEmpleado}>
          <SelectTrigger className="h-9 w-auto min-w-[130px] max-w-[200px] text-[13px]" aria-label="Empleado">
            <SelectValue placeholder="Empleado" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="todos">Todo el personal</SelectItem>
            {personal.map((p) => (
              <SelectItem key={p.id} value={p.id}>
                {p.nombre_completo}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        {filtroEmpleado !== "todos" && (
          <Button
            variant="ghost"
            size="sm"
            className="h-9 gap-1.5 px-2.5 text-[12.5px] text-muted-foreground hover:text-foreground"
            onClick={() => {
              const empleado = personal.find((p) => p.id === filtroEmpleado);
              if (empleado) {
                setEmpleadoSeleccionado(empleado);
                setIsModalEmpleadoOpen(true);
              }
            }}
          >
            <Eye className="h-3.5 w-3.5" strokeWidth={1.75} />
            Cronograma del empleado
          </Button>
        )}
      </div>

      {/* Eventos */}
      {eventosFiltrados.length === 0 ? (
        <div className="mt-4 flex flex-col items-center border-y border-border py-12 text-center">
          <CalendarOff className="mb-3 h-8 w-8 text-muted-foreground/60" strokeWidth={1.5} />
          <p className="text-[15px] font-medium text-foreground">
            {eventos.length === 0 ? "Aún no hay eventos" : "Sin resultados"}
          </p>
          <p className="mt-1 max-w-[40ch] text-[12.5px] text-muted-foreground">
            {eventos.length === 0
              ? "Cuando se programen eventos, aparecerán aquí con su estado y personal asignado."
              : "Ajusta los filtros para encontrar los eventos buscados."}
          </p>
        </div>
      ) : (
        <ul className="mt-4 border-t border-border">
          {eventosFiltrados.map((evento) => (
            <EventoRow
              key={evento.id}
              evento={evento}
              estado={getEstadoEvento(evento)}
              onAbrir={() => navigate(`/eventos/${evento.id}`)}
            />
          ))}
        </ul>
      )}

      {/* Modal cronograma empleado */}
      <Dialog open={isModalEmpleadoOpen} onOpenChange={setIsModalEmpleadoOpen}>
        <DialogContent className="sm:max-w-2xl">
          <DialogHeader>
            <span className="kicker">Cronograma</span>
            <DialogTitle className="font-serif text-[26px] font-normal tracking-tight">
              {empleadoSeleccionado?.nombre_completo}
            </DialogTitle>
            <DialogDescription>
              {empleadoSeleccionado?.rol} · Próximos 30 días
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-5">
            {eventosEmpleado.length === 0 ? (
              <div className="py-10 text-center">
                <CalendarOff className="mx-auto mb-3 h-8 w-8 text-muted-foreground/60" strokeWidth={1.5} />
                <p className="font-serif text-[17px] text-foreground">Sin eventos asignados</p>
                <p className="mt-1 text-[12.5px] text-muted-foreground">
                  No hay servicios programados en los próximos 30 días.
                </p>
              </div>
            ) : (
              <>
                <ul className="max-h-80 divide-y divide-border overflow-y-auto rounded-md border border-border">
                  {eventosEmpleado.map((evento) => {
                    const personalData = evento.personal?.find(
                      (p) => p.id === empleadoSeleccionado?.id
                    );
                    const horario =
                      personalData?.hora_inicio && personalData?.hora_fin
                        ? `${personalData.hora_inicio}–${personalData.hora_fin}`
                        : "Por confirmar";

                    return (
                      <li key={evento.id} className="flex items-start justify-between gap-3 px-4 py-3">
                        <div className="min-w-0">
                          <div className="font-serif text-[15px] tracking-tight text-foreground">
                            {evento.nombre_evento}
                          </div>
                          <div className="mt-1 flex items-center gap-1 text-[11.5px] text-muted-foreground">
                            <MapPin className="h-3 w-3" strokeWidth={1.75} />
                            <span className="truncate">{evento.ubicacion}</span>
                          </div>
                          <div className="mt-0.5 text-[11.5px] text-muted-foreground first-letter:uppercase">
                            {formatLocalDate(evento.fecha_evento, "es-CO", {
                              weekday: "long",
                              day: "numeric",
                              month: "long",
                            })}
                          </div>
                        </div>
                        <div className="shrink-0 text-right">
                          <div className="inline-flex items-center gap-1 text-[12px] tabular-nums text-foreground">
                            <Clock className="h-3 w-3" strokeWidth={1.75} />
                            {horario}
                          </div>
                          {personalData?.horas_trabajadas ? (
                            <div className="mt-1 text-[10.5px] tabular-nums text-muted-foreground">
                              {personalData.horas_trabajadas}h trabajadas
                            </div>
                          ) : null}
                        </div>
                      </li>
                    );
                  })}
                </ul>

                <div className="grid grid-cols-2 gap-6 border-t border-border pt-4">
                  <FooterStat label="Eventos asignados" value={eventosEmpleado.length} tone="primary" />
                  <FooterStat
                    label="Total horas"
                    value={eventosEmpleado.reduce((sum, ev) => {
                      const pd = ev.personal?.find((p) => p.id === empleadoSeleccionado?.id);
                      return sum + (pd?.horas_trabajadas || 0);
                    }, 0)}
                    tone="primary"
                    suffix="h"
                  />
                </div>

                <div className="flex flex-wrap gap-2 border-t border-border pt-4">
                  <Button
                    variant="outline"
                    size="sm"
                    className="gap-2"
                    onClick={() =>
                      toast({
                        title: "Función en desarrollo",
                        description: "El envío por email estará disponible pronto",
                      })
                    }
                  >
                    <Mail className="h-3.5 w-3.5" strokeWidth={1.75} />
                    Enviar por email
                  </Button>
                  <Button
                    variant="outline"
                    size="sm"
                    className="gap-2"
                    onClick={() => empleadoSeleccionado && generarMensajeWhatsApp(empleadoSeleccionado)}
                  >
                    <MessageSquare className="h-3.5 w-3.5" strokeWidth={1.75} />
                    Copiar para WhatsApp
                  </Button>
                  <Button
                    variant="outline"
                    size="sm"
                    className="gap-2"
                    onClick={() =>
                      toast({
                        title: "Función en desarrollo",
                        description: "La exportación PDF estará disponible pronto",
                      })
                    }
                  >
                    <FileText className="h-3.5 w-3.5" strokeWidth={1.75} />
                    Exportar PDF
                  </Button>
                </div>
              </>
            )}
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}

const ESTADO_TONO: Record<EstadoEvento, TonoEstado> = {
  "sin-personal": "destructive",
  "sin-horarios": "warning",
  completo: "primary",
};

function SeccionTitulo({ titulo, detalle }: { titulo: string; detalle?: string }) {
  return (
    <div>
      <h2 className="text-[16px] font-medium tracking-tight text-foreground">{titulo}</h2>
      {detalle && <p className="mt-0.5 text-[12.5px] text-muted-foreground">{detalle}</p>}
    </div>
  );
}

function EventoRow({
  evento,
  estado,
  onAbrir,
}: {
  evento: EventoConPersonal;
  estado: EstadoEvento;
  onAbrir: () => void;
}) {
  const personalAsignado = evento.personal?.length || 0;
  const dia = formatLocalDate(evento.fecha_evento, "es-CO", { day: "numeric", month: "short" }).replace(".", "");
  const weekday = formatLocalDate(evento.fecha_evento, "es-CO", { weekday: "short" }).replace(".", "");

  return (
    <li
      role="link"
      tabIndex={0}
      onClick={onAbrir}
      onKeyDown={(e) => {
        if (e.key === "Enter") onAbrir();
      }}
      className="flex cursor-pointer items-center gap-4 border-b border-border px-2 py-3 transition-colors hover:bg-muted/40 focus-visible:bg-muted/40 focus-visible:outline-none"
    >
      {/* Fecha */}
      <div className="w-14 shrink-0">
        <div className="text-[13px] font-medium tabular-nums text-foreground">{dia}</div>
        <div className="text-[11.5px] capitalize text-muted-foreground">{weekday}</div>
      </div>

      {/* Evento */}
      <div className="min-w-0 flex-1">
        <p className="truncate text-[14px] font-medium text-foreground">{evento.nombre_evento}</p>
        <p className="mt-0.5 truncate text-[12.5px] text-muted-foreground">
          {evento.ubicacion}
          {" · "}
          {personalAsignado === 0 ? (
            "sin personal"
          ) : (
            <>
              {personalAsignado} {personalAsignado === 1 ? "empleado" : "empleados"}
              {evento.personal
                ?.slice(0, 2)
                .map((p, i) => `${i === 0 ? " (" : ", "}${p.nombre_completo?.split(" ")[0] ?? ""}`)
                .join("")}
              {personalAsignado > 2 ? ` +${personalAsignado - 2}` : ""}
              {personalAsignado > 0 ? ")" : ""}
            </>
          )}
        </p>
      </div>

      <EstadoPunto tono={ESTADO_TONO[estado]} className="shrink-0">
        {ESTADO_LABEL[estado]}
      </EstadoPunto>
    </li>
  );
}

function FooterStat({
  label,
  value,
  tone = "neutral",
  suffix,
}: {
  label: string;
  value: number;
  tone?: "neutral" | "primary" | "destructive";
  suffix?: string;
}) {
  return (
    <div>
      <div
        className={cn(
          "font-serif text-2xl tracking-tight tabular-nums",
          tone === "primary" && "text-primary",
          tone === "destructive" && value > 0 && "text-destructive",
          tone === "neutral" && "text-foreground"
        )}
      >
        {value}
        {suffix && <span className="text-lg text-muted-foreground">{suffix}</span>}
      </div>
      <div className="mt-0.5 text-[12px] text-muted-foreground">{label}</div>
    </div>
  );
}

import { useParametro } from "@/hooks/useParametro";
import { useState } from "react";
import { Link } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { CalendarDays, Clock, MapPin, Phone, Users } from "lucide-react";
import { Button } from "@/components/ui/button";
import { EstadoPunto } from "@/components/Layout/EstadoPunto";
import { VacioPlano } from "@/components/Layout/SeccionPlana";
import { cn } from "@/lib/utils";
import { Switch } from "@/components/ui/switch";
import { Label } from "@/components/ui/label";
import { EstadoError } from "@/components/EstadoError";
import { enlaceMapa, misEventos, type EventoDelDia } from "@/integrations/supabase/apiEncargado";
import { useCan } from "@/hooks/useCan";
import { formatFechaLarga } from "@/lib/formato";
import { PedirEnvioUrgente } from "@/components/Bodega/PedirEnvioUrgente";

const iso = (d: Date) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;

function Telefono({ etiqueta, nombre, tel }: { etiqueta: string; nombre?: string | null; tel?: string | null }) {
  if (!nombre && !tel) return null;
  return (
    <div className="flex min-h-[44px] items-center justify-between gap-2 text-sm">
      <span className="min-w-0">
        <span className="text-muted-foreground">{etiqueta}: </span>
        {nombre ?? "—"}
      </span>
      {tel && (
        <Button asChild size="sm" variant="ghost" className="h-11 shrink-0 text-primary">
          <a href={`tel:${tel.replace(/\s/g, "")}`} aria-label={`Llamar a ${nombre ?? etiqueta}`}>
            <Phone className="mr-1 h-4 w-4" />
            Llamar
          </a>
        </Button>
      )}
    </div>
  );
}

function TarjetaEvento({ e }: { e: EventoDelDia }) {
  const actaActiva = Number(useParametro("acta_cierre_activa", 1)) !== 0;
  const mapa = enlaceMapa(e);
  const cronograma = [
    e.hora_montaje && `Montaje ${e.hora_montaje}`,
    e.hora_inicio && `Inicio ${e.hora_inicio}`,
    e.hora_fin && `Fin ${e.hora_fin}`,
  ].filter(Boolean);
  return (
    <section className="space-y-4 border-b border-border py-5">
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <h2 className="text-[17px] font-semibold leading-snug text-foreground">{e.nombre}</h2>
          {e.cliente && <p className="text-[13px] text-muted-foreground">{e.cliente.nombre}</p>}
        </div>
        <EstadoPunto tono="muted" className="shrink-0 capitalize">{e.estado.replace(/_/g, " ")}</EstadoPunto>
      </div>

      <div className="flex flex-wrap gap-x-4 gap-y-1 text-sm">
        {cronograma.length > 0 && (
          <span className="inline-flex items-center gap-1"><Clock className="h-4 w-4 text-muted-foreground" />{cronograma.join(" · ")}</span>
        )}
        {e.invitados != null && (
          <span className="inline-flex items-center gap-1"><Users className="h-4 w-4 text-muted-foreground" />{e.invitados} invitados</span>
        )}
      </div>

      <div className="space-y-1 text-sm">
        <p className="flex items-start gap-1.5">
          <MapPin className="mt-0.5 h-4 w-4 shrink-0 text-muted-foreground" />
          <span>
            <span className="font-medium">{e.lugar?.nombre ?? e.ubicacion ?? "Sin lugar"}</span>
            {e.lugar?.direccion && <span className="block text-muted-foreground">{[e.lugar.direccion, e.lugar.ciudad].filter(Boolean).join(", ")}</span>}
          </span>
        </p>
        {e.lugar?.notas_logistica && <p className="pl-[22px] text-[12.5px] text-muted-foreground">Logística: {e.lugar.notas_logistica}</p>}
        {e.lugar?.horario_cargue && (
          <p className="pl-[22px] text-[12.5px] text-muted-foreground">
            Cargue: {typeof e.lugar.horario_cargue === "string" ? e.lugar.horario_cargue : `${e.lugar.horario_cargue.desde}–${e.lugar.horario_cargue.hasta}`}
          </p>
        )}
        {mapa && (
          <Button asChild size="sm" variant="ghost" className="-ml-1 h-11 text-primary">
            <a href={mapa} target="_blank" rel="noopener noreferrer"><MapPin className="mr-1 h-4 w-4" />Abrir en el mapa</a>
          </Button>
        )}
      </div>

      <div className="divide-y divide-border border-y border-border">
        <Telefono etiqueta={e.contacto?.cargo || "Contacto"} nombre={e.contacto?.nombre} tel={e.contacto?.telefono} />
        {!e.contacto && <Telefono etiqueta="Cliente" nombre={e.cliente?.nombre} tel={e.cliente?.telefono} />}
        <Telefono etiqueta="Comercial" nombre={e.comercial?.nombre} tel={e.comercial?.telefono} />
      </div>

      {/* Una acción principal (el personal del turno); el envío urgente al lado y lo demás como enlaces. */}
      <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
        <Button asChild className="h-11">
          <Link to={`/hoy/personal/${e.id}`}><Users className="mr-2 h-4 w-4" />Personal</Link>
        </Button>
        {/* El menaje se cuenta solo en bodega; en el lugar se pide lo que haga falta. */}
        {e.remision && <PedirEnvioUrgente eventoId={e.id} remisionId={e.remision.id} nombreEvento={e.nombre} />}
      </div>
      <div className="flex flex-wrap gap-x-1 text-[13.5px] font-medium">
        {/* Recorrido #99 · el gasto en el sitio (hielo, algo que faltó) se registra con foto del recibo */}
        <Link to={`/eventos/${e.id}?tab=consumos&nuevo=compra`} className="flex min-h-[44px] items-center rounded-md px-2 text-primary hover:bg-muted/40">Registrar un gasto</Link>
        <Link to={`/eventos/${e.id}?tab=consumos`} className="flex min-h-[44px] items-center rounded-md px-2 text-primary hover:bg-muted/40">Consumos e incidentes</Link>
        {actaActiva && (
          <Link to={`/acta/${e.id}`} className="flex min-h-[44px] items-center rounded-md px-2 text-primary hover:bg-muted/40">Reporte del encargado</Link>
        )}
        <Link to={`/eventos/${e.id}`} className="flex min-h-[44px] items-center rounded-md px-2 text-muted-foreground hover:bg-muted/40 hover:text-foreground">Ver el evento</Link>
      </div>
      {!e.remision && <p className="text-[12.5px] text-muted-foreground">Todavía no hay remisión de bodega para este evento.</p>}
    </section>
  );
}

/** F1.4.1 · "Mis eventos de hoy": pantalla del encargado, primero para celular. */
export default function HoyPage() {
  const can = useCan();
  const puedeVerTodos = can(["admin", "comercial"]);
  const [dia, setDia] = useState<"hoy" | "manana">("hoy");
  const [todos, setTodos] = useState(false);
  const fecha = new Date();
  if (dia === "manana") fecha.setDate(fecha.getDate() + 1);
  const f = iso(fecha);
  const { data = [], isLoading, error, refetch } = useQuery({
    queryKey: ["mis-eventos", f, todos],
    queryFn: () => misEventos(f, todos),
  });

  return (
    <div className="mx-auto max-w-xl space-y-5">
      <div>
        <h1 className="font-serif text-[26px] leading-tight tracking-[-0.015em] text-foreground md:text-[28px]">{dia === "hoy" ? "Mis eventos de hoy" : "Mis eventos de mañana"}</h1>
        <p className="text-[13px] text-muted-foreground first-letter:uppercase">{formatFechaLarga(f)}</p>
      </div>
      <div className="flex flex-wrap items-end justify-between gap-x-3 gap-y-2 border-b border-border">
        <div className="flex" role="group" aria-label="Día">
          {([["hoy", "Hoy"], ["manana", "Mañana"]] as const).map(([k, t]) => (
            <button
              key={k}
              type="button"
              aria-pressed={dia === k}
              onClick={() => setDia(k)}
              className={cn(
                "-mb-px min-h-[44px] border-b-2 px-4 text-[13px] font-medium",
                dia === k ? "border-primary text-foreground" : "border-transparent text-muted-foreground"
              )}
            >
              {t}
            </button>
          ))}
        </div>
        {puedeVerTodos && (
          <div className="flex min-h-[44px] items-center gap-2">
            <Switch id="hoy-todos" checked={todos} onCheckedChange={setTodos} />
            <Label htmlFor="hoy-todos" className="text-sm">Ver todos los eventos</Label>
          </div>
        )}
      </div>

      {error ? (
        <EstadoError titulo="No se pudieron cargar los eventos" error={error} onRetry={() => refetch()} />
      ) : isLoading ? (
        <p className="py-10 text-center text-sm text-muted-foreground">Cargando…</p>
      ) : data.length === 0 ? (
        <VacioPlano
          icono={CalendarDays}
          titulo={todos ? "No hay eventos ese día" : "No eres encargado de eventos ese día"}
          texto={!todos ? "El comercial asigna el encargado desde la pantalla del evento." : undefined}
        />
      ) : (
        <div className="-mt-5">
          {data.map((e) => (
            <TarjetaEvento key={e.id} e={e} />
          ))}
        </div>
      )}
    </div>
  );
}

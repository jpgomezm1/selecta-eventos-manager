import { useParametro } from "@/hooks/useParametro";
import { useState } from "react";
import { Link } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { CalendarDays, ClipboardCheck, Clock, MapPin, PackageCheck, Phone, Users } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Switch } from "@/components/ui/switch";
import { Label } from "@/components/ui/label";
import { EstadoError } from "@/components/EstadoError";
import { enlaceMapa, misEventos, type EventoDelDia } from "@/integrations/supabase/apiEncargado";
import { useCan } from "@/hooks/useCan";
import { formatFechaLarga } from "@/lib/formato";

const iso = (d: Date) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;

function Telefono({ etiqueta, nombre, tel }: { etiqueta: string; nombre?: string | null; tel?: string | null }) {
  if (!nombre && !tel) return null;
  return (
    <div className="flex items-center justify-between gap-2 text-sm">
      <span className="min-w-0">
        <span className="text-muted-foreground">{etiqueta}: </span>
        {nombre ?? "—"}
      </span>
      {tel && (
        <Button asChild size="sm" variant="outline" className="h-9 shrink-0">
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
    <Card className="space-y-3 p-4">
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <h2 className="font-serif text-xl leading-tight">{e.nombre}</h2>
          {e.cliente && <p className="text-sm text-muted-foreground">{e.cliente.nombre}</p>}
        </div>
        <Badge variant="outline" className="shrink-0 font-normal capitalize">{e.estado}</Badge>
      </div>

      <div className="flex flex-wrap gap-x-4 gap-y-1 text-sm">
        {cronograma.length > 0 && (
          <span className="inline-flex items-center gap-1"><Clock className="h-4 w-4 text-muted-foreground" />{cronograma.join(" · ")}</span>
        )}
        {e.invitados != null && (
          <span className="inline-flex items-center gap-1"><Users className="h-4 w-4 text-muted-foreground" />{e.invitados} invitados</span>
        )}
      </div>

      <div className="space-y-1 rounded-md bg-muted/40 p-3 text-sm">
        <p className="flex items-start gap-1.5">
          <MapPin className="mt-0.5 h-4 w-4 shrink-0 text-muted-foreground" />
          <span>
            <span className="font-medium">{e.lugar?.nombre ?? e.ubicacion ?? "Sin lugar"}</span>
            {e.lugar?.direccion && <span className="block text-muted-foreground">{[e.lugar.direccion, e.lugar.ciudad].filter(Boolean).join(", ")}</span>}
          </span>
        </p>
        {e.lugar?.notas_logistica && <p className="text-xs text-muted-foreground">Logística: {e.lugar.notas_logistica}</p>}
        {e.lugar?.horario_cargue && <p className="text-xs text-muted-foreground">Cargue: {e.lugar.horario_cargue}</p>}
        {mapa && (
          <Button asChild size="sm" variant="outline" className="mt-1 h-9">
            <a href={mapa} target="_blank" rel="noopener noreferrer"><MapPin className="mr-1 h-4 w-4" />Abrir en el mapa</a>
          </Button>
        )}
      </div>

      <div className="space-y-2">
        <Telefono etiqueta={e.contacto?.cargo || "Contacto"} nombre={e.contacto?.nombre} tel={e.contacto?.telefono} />
        {!e.contacto && <Telefono etiqueta="Cliente" nombre={e.cliente?.nombre} tel={e.cliente?.telefono} />}
        <Telefono etiqueta="Comercial" nombre={e.comercial?.nombre} tel={e.comercial?.telefono} />
      </div>

      <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
        {e.remision && !e.remision.recibida && (
          <Button asChild className="h-11">
            <Link to={`/conteo/${e.remision.id}?tipo=recepcion`}><PackageCheck className="mr-2 h-4 w-4" />Recibir menaje</Link>
          </Button>
        )}
        {e.remision?.recibida && (
          <p className="flex h-11 items-center justify-center rounded-md border border-primary/30 text-sm text-primary">Menaje recibido</p>
        )}
        {e.remision && !e.remision.contada && (
          <Button asChild variant="outline" className="h-11">
            <Link to={`/conteo/${e.remision.id}`}><ClipboardCheck className="mr-2 h-4 w-4" />Contar al recoger</Link>
          </Button>
        )}
        <Button asChild variant="outline" className="h-11">
          <Link to={`/hoy/personal/${e.id}`}><Users className="mr-2 h-4 w-4" />Personal</Link>
        </Button>
        <Button asChild variant="outline" className="h-11">
          <Link to={`/eventos/${e.id}?tab=consumos`}>Consumos, compras e incidentes</Link>
        </Button>
        {actaActiva && (
          <Button asChild variant="outline" className="h-11">
            <Link to={`/acta/${e.id}`}>Acta de cierre</Link>
          </Button>
        )}
        <Button asChild variant="ghost" className="h-11">
          <Link to={`/eventos/${e.id}`}>Ver el evento</Link>
        </Button>
      </div>
      {!e.remision && <p className="text-xs text-muted-foreground">Todavía no hay remisión de bodega para este evento.</p>}
    </Card>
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
    <div className="mx-auto max-w-xl space-y-4">
      <div>
        <p className="kicker text-muted-foreground">Encargado del evento</p>
        <h1 className="font-serif text-2xl">{dia === "hoy" ? "Mis eventos de hoy" : "Mis eventos de mañana"}</h1>
        <p className="text-sm text-muted-foreground first-letter:uppercase">{formatFechaLarga(f)}</p>
      </div>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="inline-flex rounded-md border border-border p-0.5" role="group" aria-label="Día">
          <Button size="sm" variant={dia === "hoy" ? "secondary" : "ghost"} onClick={() => setDia("hoy")}>Hoy</Button>
          <Button size="sm" variant={dia === "manana" ? "secondary" : "ghost"} onClick={() => setDia("manana")}>Mañana</Button>
        </div>
        {puedeVerTodos && (
          <div className="flex items-center gap-2">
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
        <Card className="flex flex-col items-center gap-2 py-12 text-center">
          <CalendarDays className="h-8 w-8 text-muted-foreground/60" strokeWidth={1.5} />
          <p className="font-serif text-lg">{todos ? "No hay eventos ese día" : "No eres encargado de eventos ese día"}</p>
          {!todos && <p className="max-w-xs text-sm text-muted-foreground">El comercial asigna el encargado desde la pantalla del evento.</p>}
        </Card>
      ) : (
        <div className="space-y-3">
          {data.map((e) => (
            <TarjetaEvento key={e.id} e={e} />
          ))}
        </div>
      )}
    </div>
  );
}

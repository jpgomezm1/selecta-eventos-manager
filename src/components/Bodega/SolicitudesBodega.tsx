import { EnviosUrgentes } from "./EnviosUrgentes";
import { useState } from "react";
import { Link } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { AlertTriangle, ChevronRight, ClipboardList } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { EstadoError } from "@/components/EstadoError";
import { bandejaBodega, ESTADO_SOLICITUD, type EstadoSolicitud } from "@/integrations/supabase/apiBodega";
import { formatFecha, formatNumero } from "@/lib/formato";
import { cn } from "@/lib/utils";

const TONO: Record<EstadoSolicitud, string> = {
  pendiente: "border-warning/40 bg-warning/10 text-foreground",
  en_alistamiento: "border-primary/30 bg-primary/10 text-primary",
  lista: "border-primary/40 bg-primary/15 text-foreground",
  despachada: "border-border bg-muted/40 text-muted-foreground",
  cancelada: "border-border bg-muted/40 text-muted-foreground line-through",
};

/** Bandeja de bodega (F1.3.4): solicitudes ordenadas por fecha de salida. */
export default function SolicitudesBodega() {
  const [verCerradas, setVerCerradas] = useState(false);
  const { data = [], isLoading, error, refetch } = useQuery({ queryKey: ["bodega-bandeja"], queryFn: bandejaBodega });

  if (error) return <EstadoError titulo="No se pudieron cargar las solicitudes" error={error} onRetry={() => refetch()} />;

  const abiertas = data.filter((s) => s.estado !== "despachada" && s.estado !== "cancelada");
  const cerradas = data.filter((s) => s.estado === "despachada" || s.estado === "cancelada");
  const lista = verCerradas ? cerradas : abiertas;

  return (
    <div className="space-y-4">
      <EnviosUrgentes />
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-sm text-muted-foreground">
          {abiertas.length} {abiertas.length === 1 ? "solicitud abierta" : "solicitudes abiertas"}, ordenadas por fecha de salida.
        </p>
        <Button variant="ghost" size="sm" onClick={() => setVerCerradas((v) => !v)}>
          {verCerradas ? "Ver abiertas" : `Ver despachadas y canceladas (${cerradas.length})`}
        </Button>
      </div>

      {isLoading ? (
        <p className="py-10 text-center text-sm text-muted-foreground">Cargando solicitudes…</p>
      ) : lista.length === 0 ? (
        <Card className="flex flex-col items-center gap-2 py-12 text-center">
          <ClipboardList className="h-8 w-8 text-muted-foreground/60" strokeWidth={1.5} />
          <p className="font-serif text-lg">{verCerradas ? "Nada despachado todavía" : "No hay solicitudes abiertas"}</p>
          <p className="max-w-sm text-sm text-muted-foreground">
            Una solicitud aparece sola cuando un evento con menaje reservado queda confirmado.
          </p>
        </Card>
      ) : (
        <ul className="space-y-2">
          {lista.map((s) => (
            <li key={s.id}>
              <Link
                to={`/bodega/alistamiento/${s.id}`}
                className="flex items-center gap-3 rounded-3xl border border-border bg-card p-4 transition-colors hover:bg-muted/30 active:bg-muted/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring sm:gap-4 sm:rounded-lg sm:px-4 sm:py-3"
              >
                <div className="w-16 shrink-0 text-center sm:w-20">
                  <p className="kicker text-muted-foreground">Sale</p>
                  <p className="font-mono text-sm font-semibold tabular-nums">{formatFecha(s.fecha_salida)}</p>
                </div>
                <div className="min-w-0 flex-1">
                  <p className="font-semibold leading-snug text-foreground sm:truncate sm:font-medium">{s.nombre_evento}</p>
                  <p className="text-xs text-muted-foreground tabular-nums">
                    Evento {formatFecha(s.fecha_evento)} · {s.items} ítems · {s.embalajes} embalajes
                    <span className="hidden sm:inline"> · {formatNumero(s.unidades)} unidades · {formatNumero(s.volumen_m3)} m³ · {formatNumero(s.peso_kg)} kg</span>
                  </p>
                  <div className="mt-1.5 flex flex-wrap items-center gap-2 sm:hidden">
                    <Badge variant="outline" className={cn("font-normal", TONO[s.estado])}>{ESTADO_SOLICITUD[s.estado]}</Badge>
                    {s.con_faltantes && <span className="flex items-center gap-1 text-xs text-warning"><AlertTriangle className="h-3.5 w-3.5" />Con faltantes</span>}
                  </div>
                </div>
                {s.con_faltantes && (
                  <span className="hidden items-center gap-1 text-xs text-warning sm:flex">
                    <AlertTriangle className="h-3.5 w-3.5" /> Con faltantes
                  </span>
                )}
                <Badge variant="outline" className={cn("hidden shrink-0 font-normal sm:inline-flex", TONO[s.estado])}>
                  {ESTADO_SOLICITUD[s.estado]}
                </Badge>
                <ChevronRight className="h-4 w-4 shrink-0 text-muted-foreground" />
              </Link>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

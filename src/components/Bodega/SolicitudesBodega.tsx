import { EnviosUrgentes } from "./EnviosUrgentes";
import { useState } from "react";
import { Link } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { AlertTriangle, ChevronRight, ClipboardList } from "lucide-react";
import { Button } from "@/components/ui/button";
import { EstadoError } from "@/components/EstadoError";
import { bandejaBodega, ESTADO_SOLICITUD, type EstadoSolicitud } from "@/integrations/supabase/apiBodega";
import { formatFecha, formatNumero } from "@/lib/formato";
import { EstadoPunto, type TonoEstado } from "@/components/Layout/EstadoPunto";
import { VacioPlano } from "@/components/Layout/SeccionPlana";

const TONO: Record<EstadoSolicitud, TonoEstado> = {
  pendiente: "warning",
  en_alistamiento: "primary",
  lista: "primary",
  despachada: "muted",
  cancelada: "muted",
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
        <p className="text-[13px] text-muted-foreground">
          {abiertas.length} {abiertas.length === 1 ? "solicitud abierta" : "solicitudes abiertas"}, ordenadas por fecha de salida.
        </p>
        <Button variant="ghost" size="sm" onClick={() => setVerCerradas((v) => !v)}>
          {verCerradas ? "Ver abiertas" : `Ver despachadas y canceladas (${cerradas.length})`}
        </Button>
      </div>

      {isLoading ? (
        <p className="py-10 text-center text-sm text-muted-foreground">Cargando solicitudes…</p>
      ) : lista.length === 0 ? (
        <VacioPlano
          icono={ClipboardList}
          titulo={verCerradas ? "Nada despachado todavía" : "No hay solicitudes abiertas"}
          texto="Una solicitud aparece sola cuando un evento con menaje reservado queda confirmado."
        />
      ) : (
        <ul className="border-t border-border">
          {lista.map((s) => (
            <li key={s.id}>
              <Link
                to={`/bodega/alistamiento/${s.id}`}
                className="flex min-h-[56px] items-center gap-3 border-b border-border px-2 py-3 transition-colors hover:bg-muted/40 active:bg-muted/60 focus-visible:bg-muted/40 focus-visible:outline-none sm:gap-4 sm:py-2.5"
              >
                <div className="w-14 shrink-0 sm:w-16">
                  <p className="text-[11px] text-muted-foreground">Sale</p>
                  <p className="text-[13px] font-medium tabular-nums text-foreground">{formatFecha(s.fecha_salida)}</p>
                </div>
                <div className="min-w-0 flex-1">
                  <p className="text-[14px] font-medium leading-snug text-foreground sm:truncate">{s.nombre_evento}</p>
                  <p className="text-[12px] tabular-nums text-muted-foreground">
                    Evento {formatFecha(s.fecha_evento)} · {s.items} ítems · {s.embalajes} embalajes
                    <span className="hidden md:inline"> · {formatNumero(s.unidades)} unidades · {formatNumero(s.volumen_m3)} m³ · {formatNumero(s.peso_kg)} kg</span>
                  </p>
                  <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 sm:hidden">
                    <EstadoPunto tono={TONO[s.estado]} className={s.estado === "cancelada" ? "line-through" : undefined}>{ESTADO_SOLICITUD[s.estado]}</EstadoPunto>
                    {s.con_faltantes && <span className="flex items-center gap-1 text-[12px] text-warning"><AlertTriangle className="h-3.5 w-3.5" />Con faltantes</span>}
                  </div>
                </div>
                {s.con_faltantes && (
                  <span className="hidden items-center gap-1 text-[12px] text-warning sm:flex">
                    <AlertTriangle className="h-3.5 w-3.5" /> Con faltantes
                  </span>
                )}
                <EstadoPunto tono={TONO[s.estado]} className={s.estado === "cancelada" ? "hidden line-through sm:inline-flex" : "hidden sm:inline-flex"}>
                  {ESTADO_SOLICITUD[s.estado]}
                </EstadoPunto>
                <ChevronRight className="h-4 w-4 shrink-0 text-muted-foreground" />
              </Link>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

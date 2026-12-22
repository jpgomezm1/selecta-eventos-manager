import { MapPin, CalendarDays } from "lucide-react";
import { format } from "date-fns";
import { es } from "date-fns/locale";
import { parseLocalDate } from "@/lib/dateLocal";
import type { EventoProduccion } from "@/integrations/supabase/apiCocina";
import PlatoExpandibleRow from "./PlatoExpandibleRow";
import { LugarPlatoSelector } from "./LugarPlato";

interface Props {
  evento: EventoProduccion;
  onOpenPlato: (platoId: string, cantidad: number, nombre: string) => void;
}

export default function EventoProduccionCard({ evento, onOpenPlato }: Props) {
  const fecha = parseLocalDate(evento.fecha_evento);
  const fechaLabel = fecha ? format(fecha, "EEEE d 'de' MMMM", { locale: es }) : evento.fecha_evento;
  const totalPlatos = evento.platos.reduce((sum, p) => sum + p.cantidad, 0);

  return (
    <article className="space-y-2">
      <header className="flex items-start justify-between gap-3">
        <div className="min-w-0 space-y-0.5">
          <h3 className="text-[15px] font-semibold leading-snug text-foreground">{evento.nombre_evento}</h3>
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[12px] text-muted-foreground">
            <span className="inline-flex items-center gap-1.5">
              <CalendarDays className="h-3.5 w-3.5" strokeWidth={1.75} />
              <span className="inline-block first-letter:uppercase">{fechaLabel}</span>
            </span>
            {evento.ubicacion && (
              <span className="inline-flex items-center gap-1.5">
                <MapPin className="h-3.5 w-3.5" strokeWidth={1.75} />
                {evento.ubicacion}
              </span>
            )}
          </div>
        </div>
        <div className="shrink-0 text-right">
          <div className="text-[18px] font-semibold leading-none tabular-nums text-foreground">{totalPlatos}</div>
          <div className="mt-1 text-[12px] text-muted-foreground">a preparar</div>
        </div>
      </header>

      <div className="border-t border-border">
        {evento.platos.length === 0 ? (
          <p className="border-b border-border px-2 py-3 text-center text-[12.5px] italic text-muted-foreground">
            Sin platos asignados a este evento.
          </p>
        ) : (
          evento.platos.map((p) => (
            <div key={p.req_id}>
              <PlatoExpandibleRow
                nombre={p.nombre}
                cantidad={p.cantidad}
                tiempoPreparacion={p.tiempo_preparacion}
                onOpen={() => onOpenPlato(p.plato_id, p.cantidad, p.nombre)}
              />
              <LugarPlatoSelector eventoId={evento.id} platoId={p.plato_id} />
            </div>
          ))
        )}
      </div>
    </article>
  );
}

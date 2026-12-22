import { useState } from "react";
import { CalendarX2, Truck } from "lucide-react";
import { cn } from "@/lib/utils";
import { formatFecha, formatNumero } from "@/lib/formato";
import { hoyJornada, paradaActual } from "@/lib/hojaRuta";
import { Vacio } from "@/components/movil/Estados";
import type { RutaHoja } from "@/integrations/supabase/apiHojaRuta";
import { TarjetaParada } from "./TarjetaParada";
import { hora } from "./formatoParada";

/** Lista de la ruta del día: pestañas "Por hacer / Hechas", la parada actual resaltada. */
export function VistaRuta({ rutas, fecha, esLogistica, onAbrir }: {
  rutas: RutaHoja[];
  fecha: string;
  esLogistica: boolean;
  onAbrir: (paradaId: string) => void;
}) {
  const [ver, setVer] = useState<"pendientes" | "hechas">("pendientes");
  if (rutas.length === 0) {
    return (
      <Vacio
        icono={CalendarX2}
        titulo={esLogistica ? "No hay plan aprobado" : "No tienes ruta este día"}
        texto={`${formatFecha(fecha)}. Cuando logística apruebe el plan, tus paradas aparecen aquí.`}
      />
    );
  }
  const todas = rutas.flatMap((r) => r.paradas);
  const hechas = todas.filter((p) => p.estado === "hecha" || p.estado === "omitida").length;
  const pendientes = todas.length - hechas;

  return (
    <div className="space-y-5">
      <div className="flex border-b border-border" role="group" aria-label="Ver paradas">
        {([["pendientes", "Por hacer", pendientes], ["hechas", "Hechas", hechas]] as const).map(([k, t, n]) => (
          <button
            key={k}
            type="button"
            onClick={() => setVer(k)}
            aria-pressed={ver === k}
            className={cn(
              "-mb-px flex min-h-[44px] flex-1 items-center justify-center gap-1.5 border-b-2 px-3 text-[13px] font-medium sm:flex-none",
              ver === k ? "border-primary text-foreground" : "border-transparent text-muted-foreground"
            )}
          >
            {t}
            <span className="text-[12px] tabular-nums text-muted-foreground">{n}</span>
          </button>
        ))}
      </div>

      {rutas.map((ruta) => {
        // QA 21-dic (hallazgo 23): una ruta de un día pasado no tiene parada "Ahora".
        const actual = fecha < hoyJornada() ? null : paradaActual(ruta.paradas);
        const lista = ruta.paradas.filter((p) => (ver === "hechas") === (p.estado === "hecha" || p.estado === "omitida"));
        return (
          <section key={ruta.id} className="space-y-2">
            <p className="flex flex-wrap items-center gap-x-2 text-[13px] text-muted-foreground">
              <span className="flex items-center gap-1.5 text-[15px] font-semibold text-foreground"><Truck className="h-4 w-4 text-muted-foreground" />{ruta.vehiculo}{ruta.placa ? ` · ${ruta.placa}` : ""}</span>
              <span>· sale {hora(ruta.salida)} · {formatNumero(ruta.km)} km · {ruta.estado === "terminada" ? "terminada" : ruta.estado === "en_curso" ? "en curso" : "por arrancar"}</span>
            </p>
            {ruta.avisos.length > 0 && ver === "pendientes" && <p className="text-[12.5px] text-warning">{ruta.avisos.join(" · ")}</p>}
            {lista.length === 0 ? (
              <p className="py-6 text-center text-sm text-muted-foreground">{ver === "hechas" ? "Todavía no has cerrado paradas." : "¡Terminaste la ruta!"}</p>
            ) : (
              <div className="border-t border-border">
                {lista.map((p) => <TarjetaParada key={p.id} p={p} actual={actual?.id === p.id} onAbrir={() => onAbrir(p.id)} />)}
              </div>
            )}
          </section>
        );
      })}
    </div>
  );
}

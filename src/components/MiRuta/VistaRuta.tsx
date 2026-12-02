import { useState } from "react";
import { CalendarX2, Truck } from "lucide-react";
import { cn } from "@/lib/utils";
import { formatFecha, formatNumero } from "@/lib/formato";
import { paradaActual } from "@/lib/hojaRuta";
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
    <div className="space-y-4">
      <div className="grid grid-cols-2 rounded-2xl bg-muted p-1">
        {([["pendientes", "Por hacer", pendientes], ["hechas", "Hechas", hechas]] as const).map(([k, t, n]) => (
          <button
            key={k}
            type="button"
            onClick={() => setVer(k)}
            aria-pressed={ver === k}
            className={cn("flex flex-col items-center rounded-xl py-2 text-sm font-medium", ver === k ? "bg-card shadow-sm" : "text-muted-foreground")}
          >
            {t}
            <span className={cn("mt-0.5 min-w-6 rounded-full px-2 text-xs", ver === k && n > 0 ? "bg-primary text-primary-foreground" : "bg-background/60")}>{n}</span>
          </button>
        ))}
      </div>

      {rutas.map((ruta) => {
        const actual = paradaActual(ruta.paradas);
        const lista = ruta.paradas.filter((p) => (ver === "hechas") === (p.estado === "hecha" || p.estado === "omitida"));
        return (
          <section key={ruta.id} className="space-y-3">
            <p className="flex flex-wrap items-center gap-x-2 text-xs font-medium uppercase tracking-[0.14em] text-muted-foreground">
              <Truck className="h-4 w-4" />{ruta.vehiculo}{ruta.placa ? ` · ${ruta.placa}` : ""}
              <span className="normal-case tracking-normal">· sale {hora(ruta.salida)} · {formatNumero(ruta.km)} km · {ruta.estado === "terminada" ? "terminada" : ruta.estado === "en_curso" ? "en curso" : "por arrancar"}</span>
            </p>
            {ruta.avisos.length > 0 && ver === "pendientes" && <p className="text-xs text-warning">{ruta.avisos.join(" · ")}</p>}
            {lista.length === 0 ? (
              <p className="py-6 text-center text-sm text-muted-foreground">{ver === "hechas" ? "Todavía no has cerrado paradas." : "¡Terminaste la ruta!"}</p>
            ) : (
              <div className="grid gap-3 lg:grid-cols-2">
                {lista.map((p) => <TarjetaParada key={p.id} p={p} actual={actual?.id === p.id} onAbrir={() => onAbrir(p.id)} />)}
              </div>
            )}
          </section>
        );
      })}
    </div>
  );
}

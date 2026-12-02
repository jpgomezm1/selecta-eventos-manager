import { ChevronRight, MapPin, Navigation, Phone, TriangleAlert } from "lucide-react";
import { cn } from "@/lib/utils";
import { enlaceGoogleMaps, enlaceTelefono, esRecogerEnEvento, etiquetaParada } from "@/lib/hojaRuta";
import { ESTADO_PARADA, hora, resumenCarga } from "./formatoParada";
import type { ParadaHoja } from "@/integrations/supabase/apiHojaRuta";

function resumenRestriccion(p: ParadaHoja): string | null {
  const r = p.restricciones;
  if (!r) return null;
  if (r.horario_cargue && (r.horario_cargue.desde || r.horario_cargue.hasta)) return `Descargue de ${r.horario_cargue.desde ?? "—"} a ${r.horario_cargue.hasta ?? "—"}`;
  return r.acceso_camion || r.notas || null;
}

/** Tarjeta de una parada en la lista: toda la tarjeta abre el detalle; abajo, cómo llegar y llamar. */
export function TarjetaParada({ p, actual, onAbrir }: { p: ParadaHoja; actual: boolean; onAbrir: () => void }) {
  const cerrada = p.estado === "hecha" || p.estado === "omitida";
  const tel = enlaceTelefono(p.contacto?.telefono) ?? enlaceTelefono(p.contacto?.encargado_telefono);
  const carga = resumenCarga(p);
  const restriccion = resumenRestriccion(p);
  const destino = p.restricciones?.direccion ?? p.lugar;

  return (
    <article className={cn("overflow-hidden rounded-3xl border bg-card shadow-sm", actual ? "border-primary ring-2 ring-primary/20" : "border-border", cerrada && "opacity-70")}>
      <button type="button" onClick={onAbrir} className="block w-full p-4 text-left active:bg-muted/60">
        <div className="flex items-start gap-3">
          <span className={cn("mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-sm font-semibold", actual ? "bg-primary text-primary-foreground" : "bg-muted text-foreground")}>
            {p.orden}
          </span>
          <div className="min-w-0 flex-1 space-y-0.5">
            <p className="font-mono text-xs text-muted-foreground">
              {actual ? "Ahora · " : ""}{etiquetaParada(p.tipo, p.tramo_tipo)} · {hora(p.llegada_estimada)}
            </p>
            <p className="text-lg font-semibold leading-snug">{p.evento ?? p.lugar}</p>
            {p.evento && (
              <p className="flex items-start gap-1 text-[15px] text-muted-foreground">
                <MapPin className="mt-1 h-4 w-4 shrink-0" />
                <span className="line-clamp-2">{destino}</span>
              </p>
            )}
          </div>
          <div className="flex shrink-0 flex-col items-end gap-2">
            <span className="rounded-full bg-muted px-2.5 py-1 text-xs font-medium">{ESTADO_PARADA[p.estado]}</span>
            <ChevronRight className="h-5 w-5 text-muted-foreground" />
          </div>
        </div>
        {(carga || (restriccion && !cerrada)) && (
          <div className="mt-3 space-y-2 pl-11">
            {carga && <p className="text-sm font-medium">{carga}</p>}
            {restriccion && !cerrada && (
              <p className="flex items-start gap-2 rounded-2xl bg-warning/10 px-3 py-2 text-sm">
                <TriangleAlert className="mt-0.5 h-4 w-4 shrink-0 text-warning" />{restriccion}
              </p>
            )}
          </div>
        )}
      </button>
      {!cerrada && (esRecogerEnEvento(p.tipo, p.tramo_tipo) || (p.tipo !== "cargue" && p.tipo !== "regreso" && p.tipo !== "recogida")) && (
        <div className="grid grid-cols-2 divide-x divide-border border-t border-border text-sm font-medium">
          <a href={enlaceGoogleMaps(p.lat, p.lng, destino)} target="_blank" rel="noopener noreferrer" className="flex items-center justify-center gap-2 py-3.5 active:bg-muted">
            <Navigation className="h-4 w-4" />Cómo llegar
          </a>
          {tel ? (
            <a href={tel} className="flex items-center justify-center gap-2 py-3.5 active:bg-muted"><Phone className="h-4 w-4" />Llamar</a>
          ) : (
            <span className="flex items-center justify-center gap-2 py-3.5 text-muted-foreground"><Phone className="h-4 w-4" />Sin teléfono</span>
          )}
        </div>
      )}
    </article>
  );
}

import { ChevronRight, MapPin, Navigation, Phone, TriangleAlert } from "lucide-react";
import { cn } from "@/lib/utils";
import { EstadoPunto } from "@/components/Layout/EstadoPunto";
import { direccionParada, enlaceGoogleMaps, enlaceTelefono, esRecogerEnEvento, etiquetaParada, lugarParaMostrar } from "@/lib/hojaRuta";
import { ESTADO_PARADA, hora, resumenCarga } from "./formatoParada";
import type { ParadaHoja } from "@/integrations/supabase/apiHojaRuta";

function resumenRestriccion(p: ParadaHoja): string | null {
  const r = p.restricciones;
  if (!r) return null;
  if (r.horario_cargue && (r.horario_cargue.desde || r.horario_cargue.hasta)) return `Descargue de ${r.horario_cargue.desde ?? "—"} a ${r.horario_cargue.hasta ?? "—"}`;
  return r.acceso_camion || r.notas || null;
}

/** Fila de una parada en la lista: toda la fila abre el detalle; abajo, cómo llegar y llamar. */
export function TarjetaParada({ p, actual, onAbrir }: { p: ParadaHoja; actual: boolean; onAbrir: () => void }) {
  const cerrada = p.estado === "hecha" || p.estado === "omitida";
  const tel = enlaceTelefono(p.contacto?.telefono) ?? enlaceTelefono(p.contacto?.encargado_telefono);
  const carga = resumenCarga(p);
  const restriccion = resumenRestriccion(p);
  const destino = direccionParada(p);

  return (
    <article className={cn("border-b border-border", actual && "border-l-2 border-l-primary", cerrada && "opacity-70")}>
      <button type="button" onClick={onAbrir} className="block w-full px-2 py-3.5 text-left transition-colors hover:bg-muted/40 active:bg-muted/60">
        <div className="flex items-start gap-3">
          <span className={cn("mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-[13px] font-semibold tabular-nums", actual ? "bg-primary text-primary-foreground" : "bg-muted text-foreground")}>
            {p.orden}
          </span>
          <div className="min-w-0 flex-1 space-y-0.5">
            <p className={cn("text-[12.5px] tabular-nums", actual ? "font-medium text-primary" : "text-muted-foreground")}>
              {actual ? "Ahora · " : ""}{etiquetaParada(p.tipo, p.tramo_tipo)} · {hora(p.llegada_estimada)}
            </p>
            <p className="text-[16px] font-medium leading-snug text-foreground">{p.evento ?? p.lugar}</p>
            {p.evento && (
              <p className="flex items-start gap-1 text-[14px] text-muted-foreground">
                <MapPin className="mt-1 h-4 w-4 shrink-0" />
                <span className="line-clamp-2">{lugarParaMostrar(p)}</span>
              </p>
            )}
          </div>
          <div className="flex shrink-0 flex-col items-end gap-2">
            <EstadoPunto tono={p.estado === "hecha" ? "primary" : p.estado === "omitida" ? "muted" : p.estado === "pendiente" ? "muted" : "warning"}>{ESTADO_PARADA[p.estado]}</EstadoPunto>
            <ChevronRight className="h-5 w-5 text-muted-foreground" />
          </div>
        </div>
        {(carga || (restriccion && !cerrada)) && (
          <div className="mt-2 space-y-1.5 pl-10">
            {carga && <p className="text-[14px] font-medium text-foreground">{carga}</p>}
            {restriccion && !cerrada && (
              <p className="flex items-start gap-2 text-[13.5px] text-foreground">
                <TriangleAlert className="mt-0.5 h-4 w-4 shrink-0 text-warning" />{restriccion}
              </p>
            )}
          </div>
        )}
      </button>
      {!cerrada && (esRecogerEnEvento(p.tipo, p.tramo_tipo) || (p.tipo !== "cargue" && p.tipo !== "regreso" && p.tipo !== "recogida")) && (
        <div className="flex gap-1 pb-2 pl-10 text-[13.5px] font-medium">
          <a href={enlaceGoogleMaps(p.lat, p.lng, destino)} target="_blank" rel="noopener noreferrer" className="flex min-h-[44px] items-center gap-2 rounded-md px-3 text-primary hover:bg-muted/40 active:bg-muted">
            <Navigation className="h-4 w-4" />Cómo llegar
          </a>
          {tel ? (
            <a href={tel} className="flex min-h-[44px] items-center gap-2 rounded-md px-3 text-primary hover:bg-muted/40 active:bg-muted"><Phone className="h-4 w-4" />Llamar</a>
          ) : (
            <span className="flex min-h-[44px] items-center gap-2 px-3 text-muted-foreground"><Phone className="h-4 w-4" />Sin teléfono</span>
          )}
        </div>
      )}
    </article>
  );
}

import { useState, type ReactNode } from "react";
import { CheckCircle2, Clock, Loader2, Map as MapaIcono, MapPin, Navigation, Phone, Shirt } from "lucide-react";
import { Button } from "@/components/ui/button";
import { BarraAccion } from "@/components/movil/BarraAccion";
import { formatFechaLarga } from "@/lib/formato";
import { enlaceTelefono } from "@/lib/hojaRuta";
import { direccionLimpia, horaTurno } from "@/lib/turno";
import type { TurnoPublico } from "@/integrations/supabase/apiTurno";

/**
 * Link del turno para el personal rotativo (meseros, cocina, montaje), pensado para el celular: sin usuario
 * ni contraseña. Arriba el cuándo y el dónde; abajo, fija, la acción del momento (confirmar, llegué, salí).
 */
export function VistaTurno({ data, marcas, equipo, onConfirmar, confirmando, errorConfirmar }: {
  data: TurnoPublico;
  /** QA2 #35 · el equipo del evento, solo en el link de un capitán. */
  equipo?: ReactNode;
  /** Entrada y salida (MarcasTurno) cuando ya se puede marcar. */
  marcas?: ReactNode;
  onConfirmar: () => void;
  confirmando: boolean;
  errorConfirmar?: string | null;
}) {
  const l = data.lugar;
  const direccion = direccionLimpia(l?.direccion, l?.ciudad) || direccionLimpia(data.ubicacion);
  const consulta = l?.lat != null && l?.lng != null ? `${l.lat},${l.lng}` : direccion ?? "";
  const mapa = consulta ? `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(consulta)}` : null;
  const embebido = consulta ? `https://maps.google.com/maps?q=${encodeURIComponent(consulta)}&z=15&output=embed` : null;
  const contacto = data.contacto ?? (data.encargado?.telefono ? { ...data.encargado, rol: "Encargado" } : null);
  const tel = enlaceTelefono(contacto?.telefono);
  // Recorrido #62 · el mapa embebido tardaba y dejaba un hueco: se abre solo si la persona lo pide.
  const [verMapa, setVerMapa] = useState(false);
  const cancelado = data.estado_evento === "cancelado";
  const inicio = horaTurno(data.hora_inicio);
  const fin = horaTurno(data.hora_fin);

  return (
    <div className="min-h-dvh bg-background pb-8">
      <header className="bg-sidebar px-5 pb-10 pt-[max(1.5rem,env(safe-area-inset-top))] text-sidebar-foreground">
        <div className="mx-auto max-w-md">
          <p className="text-[11px] font-medium uppercase tracking-[0.18em] text-sidebar-foreground/60">Selecta · tu turno</p>
          <h1 className="mt-2 font-serif text-4xl leading-none tracking-tight">{data.evento}</h1>
          <p className="mt-2 text-[15px] text-sidebar-foreground/80">{data.nombre} · {data.cargo}</p>
        </div>
      </header>

      <main className="relative mx-auto -mt-5 max-w-md space-y-5 rounded-t-3xl bg-background px-4 pt-5">
        {cancelado && (
          <p className="border-l-2 border-destructive py-1 pl-3 font-medium text-destructive">Este evento fue cancelado. No tienes que ir.</p>
        )}

        <section className="border-b border-border pb-5">
          <p className="text-sm text-muted-foreground first-letter:uppercase">{formatFechaLarga(data.fecha)}</p>
          <p className="mt-1 flex flex-wrap items-baseline gap-x-2 text-2xl font-semibold tabular-nums">
            <Clock className="h-5 w-5 self-center text-muted-foreground" />
            {inicio ? (
              <>
                <span className="whitespace-nowrap">{inicio}</span>
                {fin && <span className="whitespace-nowrap text-lg font-normal text-muted-foreground">a {fin}</span>}
              </>
            ) : "Hora por confirmar"}
          </p>
        </section>

        <section className="space-y-3 border-b border-border pb-4">
          {embebido && verMapa && (
            <iframe title="Mapa del lugar" src={embebido} className="h-44 w-full rounded-lg border-0 bg-muted" referrerPolicy="no-referrer-when-downgrade" />
          )}
          <div className="space-y-2">
            {(l?.nombre || direccion) && (
              <p className="flex items-start gap-2">
                <MapPin className="mt-1 h-5 w-5 shrink-0 text-muted-foreground" />
                <span>
                  {l?.nombre && <span className="block text-lg font-semibold">{l.nombre}</span>}
                  <span className="text-[15px] text-muted-foreground">{direccion}</span>
                </span>
              </p>
            )}
            {l?.notas_logistica && <p className="border-l-2 border-warning py-0.5 pl-3 text-sm">{l.notas_logistica}</p>}
            {contacto?.nombre && (
              <p className="text-sm text-muted-foreground">
                {contacto.rol ?? "Contacto"}: <span className="font-medium text-foreground">{contacto.nombre}</span>
              </p>
            )}
          </div>
          {(mapa || tel) && (
            <div className="-ml-3 flex flex-wrap gap-1 text-sm font-medium">
              {mapa && (
                <a href={mapa} target="_blank" rel="noreferrer" className="flex min-h-[44px] items-center gap-2 rounded-md px-3 text-primary active:bg-muted"><Navigation className="h-4 w-4" />Cómo llegar</a>
              )}
              {embebido && !verMapa && (
                <button type="button" onClick={() => setVerMapa(true)} className="flex min-h-[44px] items-center gap-2 rounded-md px-3 text-primary active:bg-muted"><MapaIcono className="h-4 w-4" />Ver mapa</button>
              )}
              {tel && (
                <a href={tel} className="flex min-h-[44px] items-center gap-2 rounded-md px-3 text-primary active:bg-muted"><Phone className="h-4 w-4" />Llamar{contacto?.nombre ? ` a ${contacto.nombre.split(" ")[0]}` : ""}</a>
              )}
            </div>
          )}
        </section>

        {data.indicaciones && !cancelado && (
          <section className="flex items-start gap-2 border-b border-border pb-4">
            <Shirt className="mt-0.5 h-5 w-5 shrink-0 text-muted-foreground" />
            <span>
              <span className="block text-[13px] font-medium text-muted-foreground">Qué ponerte y qué llevar</span>
              <span className="text-[15px]">{data.indicaciones}</span>
            </span>
          </section>
        )}

        {data.puede_marcar && !cancelado ? (
          marcas
        ) : data.confirmado_at ? (
          <p className="flex items-center gap-2 font-medium text-primary">
            <CheckCircle2 className="h-5 w-5" />Confirmaste. ¡Te esperamos!
          </p>
        ) : data.vencido ? (
          <p className="text-center text-sm text-muted-foreground">Este turno ya pasó.</p>
        ) : !cancelado ? (
          <>
            {errorConfirmar && <p className="text-center text-sm text-destructive">{errorConfirmar}</p>}
            <BarraAccion sinPestanas estado="¿Vas a ir?" detalle="Confírmanos">
              <Button size="lg" disabled={confirmando} onClick={onConfirmar} className="rounded-full bg-primary-foreground px-6 text-base text-primary hover:bg-primary-foreground/90">
                {confirmando && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}Confirmo que voy
              </Button>
            </BarraAccion>
          </>
        ) : null}
        {!cancelado && equipo}
      </main>
    </div>
  );
}

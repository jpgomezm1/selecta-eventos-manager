import type { ReactNode } from "react";
import { CheckCircle2, Clock, Loader2, MapPin, Navigation, Phone } from "lucide-react";
import { Button } from "@/components/ui/button";
import { BarraAccion } from "@/components/movil/BarraAccion";
import { formatFechaLarga } from "@/lib/formato";
import { enlaceTelefono } from "@/lib/hojaRuta";
import { horaTurno } from "@/lib/turno";
import type { TurnoPublico } from "@/integrations/supabase/apiTurno";

/**
 * Link del turno para el personal rotativo (meseros, cocina, montaje), pensado para el celular: sin usuario
 * ni contraseña. Arriba el cuándo y el dónde; abajo, fija, la acción del momento (confirmar, llegué, salí).
 */
export function VistaTurno({ data, marcas, onConfirmar, confirmando, errorConfirmar }: {
  data: TurnoPublico;
  /** Entrada y salida (MarcasTurno) cuando ya se puede marcar. */
  marcas?: ReactNode;
  onConfirmar: () => void;
  confirmando: boolean;
  errorConfirmar?: string | null;
}) {
  const l = data.lugar;
  const direccion = [l?.direccion, l?.ciudad].filter(Boolean).join(", ") || data.ubicacion;
  const consulta = l?.lat != null && l?.lng != null ? `${l.lat},${l.lng}` : direccion ?? "";
  const mapa = consulta ? `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(consulta)}` : null;
  const embebido = consulta ? `https://maps.google.com/maps?q=${encodeURIComponent(consulta)}&z=15&output=embed` : null;
  const tel = enlaceTelefono(data.encargado?.telefono);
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

      <main className="relative mx-auto -mt-5 max-w-md space-y-4 rounded-t-3xl bg-background px-4 pt-5">
        {cancelado && (
          <p className="rounded-3xl border border-destructive/40 bg-destructive/5 p-4 font-medium text-destructive">Este evento fue cancelado. No tienes que ir.</p>
        )}

        <section className="rounded-3xl border border-border bg-card p-5">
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

        <section className="overflow-hidden rounded-3xl border border-border bg-card">
          {embebido && (
            <iframe title="Mapa del lugar" src={embebido} className="h-44 w-full border-0" loading="lazy" referrerPolicy="no-referrer-when-downgrade" />
          )}
          <div className="space-y-2 p-5">
            {(l?.nombre || direccion) && (
              <p className="flex items-start gap-2">
                <MapPin className="mt-1 h-5 w-5 shrink-0 text-muted-foreground" />
                <span>
                  {l?.nombre && <span className="block text-lg font-semibold">{l.nombre}</span>}
                  <span className="text-[15px] text-muted-foreground">{direccion}</span>
                </span>
              </p>
            )}
            {l?.notas_logistica && <p className="rounded-2xl bg-warning/10 px-3 py-2 text-sm">{l.notas_logistica}</p>}
            {data.encargado?.nombre && <p className="text-sm text-muted-foreground">Encargado: <span className="font-medium text-foreground">{data.encargado.nombre}</span></p>}
          </div>
          {(mapa || tel) && (
            <div className="grid grid-cols-2 divide-x divide-border border-t border-border text-sm font-medium">
              {mapa ? (
                <a href={mapa} target="_blank" rel="noreferrer" className="flex items-center justify-center gap-2 py-4 active:bg-muted"><Navigation className="h-4 w-4" />Cómo llegar</a>
              ) : <span />}
              {tel ? (
                <a href={tel} className="flex items-center justify-center gap-2 py-4 active:bg-muted"><Phone className="h-4 w-4" />Llamar al encargado</a>
              ) : (
                <span className="flex items-center justify-center gap-2 py-4 text-muted-foreground"><Phone className="h-4 w-4" />Sin teléfono</span>
              )}
            </div>
          )}
        </section>

        {data.puede_marcar && !cancelado ? (
          marcas
        ) : data.confirmado_at ? (
          <p className="flex items-center gap-2 rounded-3xl bg-primary/10 p-4 font-medium text-primary">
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
      </main>
    </div>
  );
}

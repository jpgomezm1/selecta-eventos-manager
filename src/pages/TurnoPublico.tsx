import { useParams } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { CalendarDays, CheckCircle2, Clock, Loader2, MapPin, Navigation, Phone } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { confirmarTurno, turnoPublico } from "@/integrations/supabase/apiTurno";
import { mensajeError } from "@/lib/errores";
import { MarcasTurno } from "@/components/Personal/MarcasTurno";
import { formatFechaLarga } from "@/lib/formato";

/**
 * Página pública del turno (F2.1.3): la persona abre su link sin iniciar sesión,
 * ve fecha, hora, dirección y mapa, y confirma que va.
 */
export default function TurnoPublico() {
  const { token = "" } = useParams();
  const qc = useQueryClient();
  const { data, isLoading, error } = useQuery({ queryKey: ["turno", token], queryFn: () => turnoPublico(token), retry: 1 });
  const confirmar = useMutation({
    mutationFn: () => confirmarTurno(token),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["turno", token] }),
  });

  if (isLoading) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-background">
        <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
      </div>
    );
  }
  if (error || !data || data.error) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-background px-6 text-center">
        <div>
          <p className="font-serif text-xl">Este link no existe</p>
          <p className="mt-2 text-sm text-muted-foreground">Pídele a quien te programó que te lo envíe de nuevo.</p>
        </div>
      </div>
    );
  }

  const l = data.lugar;
  const direccion = [l?.direccion, l?.ciudad].filter(Boolean).join(", ") || data.ubicacion;
  const tieneCoords = l?.lat != null && l?.lng != null;
  const consulta = tieneCoords ? `${l!.lat},${l!.lng}` : direccion ?? "";
  const mapa = consulta ? `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(consulta)}` : null;
  const embebido = consulta ? `https://maps.google.com/maps?q=${encodeURIComponent(consulta)}&z=15&output=embed` : null;
  const cancelado = data.estado_evento === "cancelado";

  return (
    <div className="min-h-screen bg-background">
      <div className="mx-auto max-w-md space-y-4 px-4 py-6">
        <div>
          <p className="kicker text-muted-foreground">Selecta · tu turno</p>
          <h1 className="font-serif text-2xl leading-tight">{data.evento}</h1>
          <p className="text-sm text-muted-foreground">
            {data.nombre} · {data.cargo}
          </p>
        </div>

        {cancelado && (
          <Card className="border-destructive/40 p-4 text-sm text-destructive">Este evento fue cancelado. No tienes que ir.</Card>
        )}

        <Card className="space-y-3 p-4">
          <p className="flex items-center gap-2 text-sm">
            <CalendarDays className="h-4 w-4 text-muted-foreground" />
            <span className="first-letter:uppercase">{formatFechaLarga(data.fecha)}</span>
          </p>
          <p className="flex items-center gap-2 text-sm">
            <Clock className="h-4 w-4 text-muted-foreground" />
            {data.hora_inicio ? `De ${data.hora_inicio}${data.hora_fin ? ` a ${data.hora_fin}` : ""}` : "Hora por confirmar"}
          </p>
          {(l?.nombre || direccion) && (
            <p className="flex items-start gap-2 text-sm">
              <MapPin className="mt-0.5 h-4 w-4 shrink-0 text-muted-foreground" />
              <span>
                {l?.nombre && <span className="block font-medium">{l.nombre}</span>}
                {direccion}
              </span>
            </p>
          )}
          {l?.notas_logistica && <p className="rounded-md bg-muted/50 p-2 text-xs">{l.notas_logistica}</p>}
          {data.encargado?.nombre && (
            <p className="flex items-center gap-2 text-sm">
              <Phone className="h-4 w-4 text-muted-foreground" />
              Encargado: {data.encargado.nombre}
              {data.encargado.telefono && (
                <a className="text-primary underline" href={`tel:${data.encargado.telefono}`}>
                  {data.encargado.telefono}
                </a>
              )}
            </p>
          )}
        </Card>

        {embebido && (
          <div className="overflow-hidden rounded-lg border border-border">
            <iframe title="Mapa del lugar" src={embebido} className="h-56 w-full" loading="lazy" referrerPolicy="no-referrer-when-downgrade" />
          </div>
        )}
        {mapa && (
          <Button asChild variant="outline" className="w-full">
            <a href={mapa} target="_blank" rel="noreferrer">
              <Navigation className="mr-2 h-4 w-4" />Cómo llegar
            </a>
          </Button>
        )}

        {data.puede_marcar && !cancelado && (
          <MarcasTurno token={token} entradaAt={data.entrada_at} salidaAt={data.salida_at} />
        )}

        {data.puede_marcar && !cancelado ? null : data.confirmado_at ? (
          <Card className="flex items-center gap-2 border-primary/40 p-4 text-sm text-primary">
            <CheckCircle2 className="h-5 w-5" />Confirmaste. ¡Te esperamos!
          </Card>
        ) : data.vencido ? (
          <p className="text-center text-sm text-muted-foreground">Este turno ya pasó.</p>
        ) : !cancelado ? (
          <>
            <Button className="h-12 w-full text-base" disabled={confirmar.isPending} onClick={() => confirmar.mutate()}>
              {confirmar.isPending && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
              Confirmo que voy
            </Button>
            {confirmar.error && <p className="text-center text-sm text-destructive">{mensajeError(confirmar.error)}</p>}
          </>
        ) : null}
      </div>
    </div>
  );
}

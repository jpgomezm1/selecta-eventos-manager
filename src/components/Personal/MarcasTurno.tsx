import { useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { CheckCircle2, Loader2, LogIn, LogOut, MapPinOff } from "lucide-react";
import { Button } from "@/components/ui/button";
import { BarraAccion } from "@/components/movil/BarraAccion";
import { marcarTurno, type ResultadoMarca } from "@/integrations/supabase/apiTurno";
import { mensajeError } from "@/lib/errores";
import { textoDistancia } from "@/lib/turno";
import { cn } from "@/lib/utils";

type Pos = { lat: number; lng: number; precision: number };

function ubicacion(): Promise<Pos> {
  return new Promise((resolve, reject) => {
    if (!("geolocation" in navigator)) return reject(new Error("Este celular no da la ubicación."));
    navigator.geolocation.getCurrentPosition(
      (p) => resolve({ lat: p.coords.latitude, lng: p.coords.longitude, precision: p.coords.accuracy }),
      (e) => reject(new Error(e.code === e.PERMISSION_DENIED ? "No diste permiso para usar la ubicación." : "No se pudo leer la ubicación.")),
      { enableHighAccuracy: true, timeout: 15000, maximumAge: 60000 }
    );
  });
}

const hora = (iso: string) => new Date(iso).toLocaleTimeString("es-CO", { hour: "numeric", minute: "2-digit", timeZone: "America/Bogota" });

function aviso(r: ResultadoMarca): string | null {
  if (r.validacion === "fuera") return `Quedó registrada, pero el celular dice que estás a ${textoDistancia(r.distancia_m)} del lugar. El encargado la va a revisar.`;
  if (r.validacion === "sin_ubicacion") return "Quedó registrada sin ubicación. El encargado la va a revisar.";
  return null;
}

/**
 * Entrada y salida desde el link (F2.1.5): toma la ubicación del celular y la manda; el servidor calcula
 * la distancia al lugar. Si no hay permiso de ubicación, se puede marcar igual (queda para revisión).
 * En el celular, la acción ("Llegué" / "Salí") va en la barra fija de abajo.
 */
export function MarcasTurno({ token, entradaAt, salidaAt }: { token: string; entradaAt: string | null; salidaAt: string | null }) {
  const qc = useQueryClient();
  const [sinGps, setSinGps] = useState<{ tipo: "entrada" | "salida"; motivo: string } | null>(null);
  const [resultado, setResultado] = useState<ResultadoMarca | null>(null);

  const marcar = useMutation({
    mutationFn: async ({ tipo, forzarSinGps }: { tipo: "entrada" | "salida"; forzarSinGps?: boolean }) => {
      let pos: Pos | null = null;
      if (!forzarSinGps) {
        try {
          pos = await ubicacion();
        } catch (e) {
          setSinGps({ tipo, motivo: e instanceof Error ? e.message : "No se pudo leer la ubicación." });
          return null;
        }
      }
      return marcarTurno(token, tipo, pos);
    },
    onSuccess: (r) => {
      if (!r) return;
      setSinGps(null);
      setResultado(r);
      qc.invalidateQueries({ queryKey: ["turno", token] });
    },
  });

  const avisoActual = resultado ? aviso(resultado) : null;
  const tipo: "entrada" | "salida" | null = !entradaAt ? "entrada" : !salidaAt ? "salida" : null;

  return (
    <section className="space-y-3">
      <div className="grid grid-cols-2 gap-3">
        {([["Llegada", entradaAt], ["Salida", salidaAt]] as const).map(([t, v]) => (
          <div key={t} className={cn("rounded-3xl border p-4", v ? "border-primary/40 bg-primary/5" : "border-border bg-card")}>
            <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">{t}</p>
            <p className="mt-1 text-2xl font-semibold tabular-nums">{v ? hora(v) : "—"}</p>
          </div>
        ))}
      </div>

      {!tipo && (
        <p className="flex items-center gap-2 rounded-3xl bg-primary/10 p-4 font-medium text-primary">
          <CheckCircle2 className="h-5 w-5" />Turno completo. ¡Gracias!
        </p>
      )}

      {sinGps && (
        <div className="space-y-3 rounded-3xl bg-warning/10 p-4 text-[15px]">
          <p className="flex items-start gap-2">
            <MapPinOff className="mt-0.5 h-5 w-5 shrink-0 text-warning" />
            {sinGps.motivo} Activa la ubicación del navegador e intenta otra vez, o márcala sin ubicación.
          </p>
          <div className="grid grid-cols-2 gap-2">
            <Button className="h-11 rounded-full" onClick={() => marcar.mutate({ tipo: sinGps.tipo })} disabled={marcar.isPending}>Intentar otra vez</Button>
            <Button className="h-11 rounded-full" variant="outline" onClick={() => marcar.mutate({ tipo: sinGps.tipo, forzarSinGps: true })} disabled={marcar.isPending}>
              Sin ubicación
            </Button>
          </div>
        </div>
      )}
      {avisoActual && <p className="rounded-3xl bg-warning/10 p-4 text-sm">{avisoActual}</p>}
      {marcar.error && <p className="text-sm text-destructive">{mensajeError(marcar.error)}</p>}

      {tipo && !sinGps && (
        <BarraAccion sinPestanas estado={tipo === "entrada" ? "Cuando llegues" : "Al terminar"} detalle={tipo === "entrada" ? "Marca tu llegada en el lugar" : "Marca tu salida"}>
          <Button
            size="lg"
            disabled={marcar.isPending}
            onClick={() => marcar.mutate({ tipo })}
            className="rounded-full bg-primary-foreground px-6 text-base text-primary hover:bg-primary-foreground/90"
          >
            {marcar.isPending ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : tipo === "entrada" ? <LogIn className="mr-2 h-5 w-5" /> : <LogOut className="mr-2 h-5 w-5" />}
            {tipo === "entrada" ? "Llegué" : "Salí"}
          </Button>
        </BarraAccion>
      )}
    </section>
  );
}

import { useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { CheckCircle2, Loader2, LogIn, LogOut, MapPinOff } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { marcarTurno, type ResultadoMarca } from "@/integrations/supabase/apiTurno";
import { mensajeError } from "@/lib/errores";
import { textoDistancia } from "@/lib/turno";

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

const hora = (iso: string) => new Date(iso).toLocaleTimeString("es-CO", { hour: "2-digit", minute: "2-digit", timeZone: "America/Bogota" });

function aviso(r: ResultadoMarca): string | null {
  if (r.validacion === "fuera") return `Quedó registrada, pero el celular dice que estás a ${textoDistancia(r.distancia_m)} del lugar. El encargado la va a revisar.`;
  if (r.validacion === "sin_ubicacion") return "Quedó registrada sin ubicación. El encargado la va a revisar.";
  return null;
}

/**
 * Entrada y salida desde el link (F2.1.5): toma la ubicación del celular y la
 * manda; el servidor calcula la distancia al lugar. Si no hay permiso de
 * ubicación, se puede marcar igual (queda para revisión del encargado).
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

  return (
    <Card className="space-y-3 p-4">
      <div className="grid grid-cols-2 gap-3 text-sm">
        <div>
          <p className="text-xs text-muted-foreground">Entrada</p>
          <p className="font-medium">{entradaAt ? hora(entradaAt) : "—"}</p>
        </div>
        <div>
          <p className="text-xs text-muted-foreground">Salida</p>
          <p className="font-medium">{salidaAt ? hora(salidaAt) : "—"}</p>
        </div>
      </div>

      {!entradaAt ? (
        <Button className="h-12 w-full text-base" disabled={marcar.isPending} onClick={() => marcar.mutate({ tipo: "entrada" })}>
          {marcar.isPending ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <LogIn className="mr-2 h-5 w-5" />}
          Llegué
        </Button>
      ) : !salidaAt ? (
        <Button className="h-12 w-full text-base" variant="outline" disabled={marcar.isPending} onClick={() => marcar.mutate({ tipo: "salida" })}>
          {marcar.isPending ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <LogOut className="mr-2 h-5 w-5" />}
          Salí
        </Button>
      ) : (
        <p className="flex items-center gap-2 text-sm text-primary">
          <CheckCircle2 className="h-4 w-4" />Turno completo. ¡Gracias!
        </p>
      )}

      {sinGps && (
        <div className="space-y-2 rounded-md bg-muted/50 p-3 text-sm">
          <p className="flex items-start gap-2">
            <MapPinOff className="mt-0.5 h-4 w-4 shrink-0 text-warning" />
            {sinGps.motivo} Activa la ubicación del navegador e intenta otra vez, o márcala sin ubicación.
          </p>
          <div className="flex gap-2">
            <Button size="sm" onClick={() => marcar.mutate({ tipo: sinGps.tipo })} disabled={marcar.isPending}>Intentar otra vez</Button>
            <Button size="sm" variant="ghost" onClick={() => marcar.mutate({ tipo: sinGps.tipo, forzarSinGps: true })} disabled={marcar.isPending}>
              Marcar sin ubicación
            </Button>
          </div>
        </div>
      )}
      {avisoActual && <p className="text-xs text-warning">{avisoActual}</p>}
      {marcar.error && <p className="text-sm text-destructive">{mensajeError(marcar.error)}</p>}
    </Card>
  );
}

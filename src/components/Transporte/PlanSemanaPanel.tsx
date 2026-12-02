import { useState } from "react";
import { useMutation } from "@tanstack/react-query";
import { AlertTriangle, CalendarRange, Route } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useAuth } from "@/hooks/useAuth";
import { hasAnyRole } from "@/types/roles";
import { formatCOP, formatFechaLarga, formatNumero } from "@/lib/formato";
import { mensajeError } from "@/lib/errores";
import { planearSemana } from "@/integrations/supabase/apiOptimizador";

const ETIQUETA: Record<string, string> = {
  cargue: "Carga en",
  entrega_bodega: "Entrega (bodega) en",
  entrega_cocina: "Entrega (comida) en",
  recogida: "Recoge en",
  urgente: "Envío urgente a",
  regreso: "Regresa a",
};

/** Hora de Colombia (UTC−5) de un instante. */
const hora = (ms: number) => new Date(ms - 5 * 3_600_000).toISOString().slice(11, 16);

function lunesDe(d: Date): string {
  const x = new Date(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()));
  const dow = x.getUTCDay() || 7;
  x.setUTCDate(x.getUTCDate() - dow + 1);
  return x.toISOString().slice(0, 10);
}

const sumarDias = (fecha: string, n: number) => {
  const d = new Date(`${fecha}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
};

/** F3.1.1 · plan de la semana de los camiones con el optimizador propio. */
export function PlanSemanaPanel() {
  const { roles } = useAuth();
  const [lunes, setLunes] = useState(() => lunesDe(new Date()));
  const plan = useMutation({
    mutationFn: () => planearSemana(lunes, sumarDias(lunes, 6)),
    onError: (e) => toast.error("No se pudo planear la semana", { description: mensajeError(e) }),
  });
  if (!hasAnyRole(roles, ["admin", "logistica", "bodega"])) return null;
  const p = plan.data;

  return (
    <section className="space-y-3">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 className="kicker">Planear la semana</h2>
          <p className="text-[13px] text-muted-foreground">
            Reparte los tramos entre los camiones: ventanas, capacidad, pico y placa, comida solo en camiones aptos y jornada.
          </p>
        </div>
        <div className="flex items-end gap-2">
          <label className="space-y-1">
            <span className="block text-xs text-muted-foreground">Semana del lunes</span>
            <Input type="date" className="h-9 w-40" value={lunes} onChange={(e) => e.target.value && setLunes(lunesDe(new Date(`${e.target.value}T12:00:00`)))} />
          </label>
          <Button onClick={() => plan.mutate()} disabled={plan.isPending}>
            <CalendarRange className="mr-2 h-4 w-4" /> {plan.isPending ? "Planeando…" : "Planear"}
          </Button>
        </div>
      </div>

      {p && (
        <div className="space-y-3">
          <p className="text-xs text-muted-foreground">
            {p.tramos} {p.tramos === 1 ? "tramo" : "tramos"} en la semana · tiempos: {p.tiempos.cache} de la caché, {p.tiempos.google} consultados a Google
            {p.tiempos.estimados > 0 ? `, ${p.tiempos.estimados} estimados por distancia` : ""}.
          </p>
          {p.vehiculosSinBase.length > 0 && (
            <p className="text-[13px] text-warning">Sin base con ubicación (no se usan): {p.vehiculosSinBase.join(", ")}.</p>
          )}
          {p.sinDatos.length > 0 && (
            <p className="text-[13px] text-warning">
              No se pueden planear: {p.sinDatos.map((s) => `${s.evento} (${s.motivo.toLowerCase()})`).join(", ")}.
            </p>
          )}
          {p.dias.length === 0 && p.sinDatos.length === 0 && <p className="text-sm text-muted-foreground">No hay tramos de camión esta semana.</p>}
          {p.dias.map((d) => (
            <div key={d.fecha} className="rounded-md border border-border p-3">
              <h3 className="mb-2 font-medium capitalize">{formatFechaLarga(d.fecha)}</h3>
              <div className="grid gap-3 md:grid-cols-2">
                {d.rutas.map((r) => (
                  <div key={r.vehiculo.id} className={`rounded-md border p-3 text-[13px] ${r.vehiculo.apoyo ? "border-warning/50" : "border-border"}`}>
                    <div className="mb-1 flex items-center justify-between gap-2">
                      <span className="flex items-center gap-1.5 font-medium"><Route className="h-3.5 w-3.5 text-primary" /> {r.vehiculo.nombre}</span>
                      <span className="text-muted-foreground">{formatNumero(r.km)} km · {formatCOP(r.costo)}</span>
                    </div>
                    <ol className="space-y-0.5">
                      {r.paradas.map((s, i) => (
                        <li key={i} className="flex gap-2">
                          <span className="w-12 shrink-0 tabular-nums text-muted-foreground">{hora(s.llegada)}</span>
                          <span>
                            {ETIQUETA[s.tipo] ?? s.tipo} {s.lugar}
                            {s.evento && s.tipo !== "cargue" ? <span className="text-muted-foreground"> · {s.evento}</span> : null}
                          </span>
                        </li>
                      ))}
                    </ol>
                    <p className="mt-1 text-xs text-muted-foreground">
                      Sale {hora(r.salidaBase)} · jornada {formatNumero(r.jornadaHoras)} h
                    </p>
                    {r.avisos.map((a) => (
                      <p key={a} className="mt-0.5 flex items-center gap-1 text-xs text-warning"><AlertTriangle className="h-3 w-3" /> {a}</p>
                    ))}
                  </div>
                ))}
              </div>
              {d.sinAsignar.length > 0 && (
                <ul className="mt-2 space-y-0.5 text-[13px] text-destructive">
                  {d.sinAsignar.map((s) => (
                    <li key={s.trabajo.id}>No cabe: {s.trabajo.evento} ({s.trabajo.destinoNombre}) · {s.motivo}</li>
                  ))}
                </ul>
              )}
            </div>
          ))}
        </div>
      )}
    </section>
  );
}

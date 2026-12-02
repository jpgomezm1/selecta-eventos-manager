import { useState } from "react";
import { Link, useParams } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { AlertTriangle, ArrowLeft, Loader2, LogIn, LogOut, Pencil, Phone, Users, UserX } from "lucide-react";
import { EsqueletoTarjetas, Vacio } from "@/components/movil/Estados";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { EstadoError } from "@/components/EstadoError";
import { HorasExtraCard } from "@/components/Personal/HorasExtraCard";
import { marcarAusente, marcarCapitan, personalDelEvento, type PersonaEvento } from "@/integrations/supabase/apiAsistencia";
import { confirmar } from "@/lib/confirmar";
import { mensajeError } from "@/lib/errores";
import { textoDistancia } from "@/lib/turno";
import { cn } from "@/lib/utils";

const horaCO = (iso: string | null) =>
  iso ? new Date(iso).toLocaleTimeString("es-CO", { hour: "2-digit", minute: "2-digit", hourCycle: "h23", timeZone: "America/Bogota" }) : null;
const hhmm = (t: string | null) => (t ? t.slice(0, 5) : null);
const minutos = (a: string, b: string) => Math.abs(new Date(a).getTime() - new Date(b).getTime()) / 60000;

function Fila({ p, eventoId }: { p: PersonaEvento; eventoId: string }) {
  const qc = useQueryClient();
  const [corrigiendo, setCorrigiendo] = useState(false);
  const [hEntrada, setHEntrada] = useState(horaCO(p.entrada) ?? "");
  const [hSalida, setHSalida] = useState(horaCO(p.salida) ?? "");
  const refrescar = () => qc.invalidateQueries({ queryKey: ["personal-evento", eventoId] });

  const marcar = useMutation({
    mutationFn: async (m: { tipo: "entrada" | "salida"; hora: string | null }) => marcarCapitan(p.evento_personal_id, m.tipo, m.hora),
    onSuccess: refrescar,
    onError: (e) => toast.error("No se pudo registrar", { description: mensajeError(e) }),
  });
  const guardarCorreccion = useMutation({
    mutationFn: async () => {
      if (hEntrada && hEntrada !== horaCO(p.entrada)) await marcarCapitan(p.evento_personal_id, "entrada", hEntrada);
      if (hSalida && hSalida !== horaCO(p.salida)) await marcarCapitan(p.evento_personal_id, "salida", hSalida);
    },
    onSuccess: () => {
      setCorrigiendo(false);
      refrescar();
    },
    onError: (e) => toast.error("No se pudo corregir", { description: mensajeError(e) }),
  });
  const ausente = useMutation({
    mutationFn: (v: boolean) => marcarAusente(p.evento_personal_id, v),
    onSuccess: refrescar,
    onError: (e) => toast.error("No se pudo registrar", { description: mensajeError(e) }),
  });

  // Lo del link que difiere de lo del capitán, o que llegó con aviso.
  const avisos: string[] = [];
  if (p.capitan_entrada && p.link_entrada && minutos(p.capitan_entrada, p.link_entrada) > 15) avisos.push(`Por el link marcó llegada a las ${horaCO(p.link_entrada)}`);
  if (p.capitan_salida && p.link_salida && minutos(p.capitan_salida, p.link_salida) > 15) avisos.push(`Por el link marcó salida a las ${horaCO(p.link_salida)}`);
  if (!p.capitan_entrada && p.link_entrada_validacion === "fuera") avisos.push(`Marcó llegada a ${textoDistancia(p.link_entrada_distancia)} del lugar`);
  if (!p.capitan_entrada && p.link_entrada_validacion === "sin_ubicacion") avisos.push("Marcó llegada sin ubicación");
  if (!p.capitan_salida && p.link_salida_validacion === "fuera") avisos.push(`Marcó salida a ${textoDistancia(p.link_salida_distancia)} del lugar`);

  const ocupado = marcar.isPending || ausente.isPending || guardarCorreccion.isPending;

  return (
    <Card className={cn("space-y-3 rounded-3xl p-4", p.ausente && "opacity-70")}>
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <p className="text-[17px] font-semibold leading-tight">{p.nombre}</p>
          <p className="text-xs text-muted-foreground">
            {p.cargo}
            {hhmm(p.hora_inicio) && ` · ${hhmm(p.hora_inicio)}–${hhmm(p.hora_fin) ?? ""}`}
          </p>
        </div>
        {p.telefono && (
          <Button asChild size="icon" variant="outline" className="h-11 w-11 shrink-0 rounded-full">
            <a href={`tel:${p.telefono.replace(/\s/g, "")}`} aria-label={`Llamar a ${p.nombre}`}><Phone className="h-4 w-4" /></a>
          </Button>
        )}
      </div>

      {p.ausente ? (
        <div className="flex items-center justify-between gap-2">
          <Badge variant="outline" className="gap-1 border-destructive/40 font-normal text-destructive"><UserX className="h-3 w-3" />No vino</Badge>
          <Button size="sm" variant="ghost" disabled={ocupado} onClick={() => ausente.mutate(false)}>Deshacer</Button>
        </div>
      ) : corrigiendo ? (
        <div className="space-y-2">
          <div className="grid grid-cols-2 gap-2">
            <label className="space-y-1 text-xs">
              <span className="text-muted-foreground">Llegó</span>
              <Input type="time" value={hEntrada} onChange={(e) => setHEntrada(e.target.value)} />
            </label>
            <label className="space-y-1 text-xs">
              <span className="text-muted-foreground">Salió</span>
              <Input type="time" value={hSalida} onChange={(e) => setHSalida(e.target.value)} disabled={!hEntrada} />
            </label>
          </div>
          <div className="flex justify-end gap-2">
            <Button size="sm" variant="ghost" onClick={() => setCorrigiendo(false)}>Cancelar</Button>
            <Button size="sm" disabled={!hEntrada || ocupado} onClick={() => guardarCorreccion.mutate()}>Guardar</Button>
          </div>
        </div>
      ) : (
        <>
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-sm">
            <span className="inline-flex items-center gap-1"><LogIn className="h-3.5 w-3.5 text-muted-foreground" />{horaCO(p.entrada) ?? "—"}</span>
            <span className="inline-flex items-center gap-1"><LogOut className="h-3.5 w-3.5 text-muted-foreground" />{horaCO(p.salida) ?? "—"}</span>
            {p.horas_reales != null && <span className="text-muted-foreground">{String(p.horas_reales).replace(".", ",")} h</span>}
            {(p.entrada && !p.capitan_entrada) && <span className="text-xs text-muted-foreground">(por el link)</span>}
          </div>
          <div className="flex flex-wrap gap-2">
            {!p.entrada && (
              <Button className="h-11 flex-1 rounded-full" disabled={ocupado} onClick={() => marcar.mutate({ tipo: "entrada", hora: null })}>
                {marcar.isPending ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <LogIn className="mr-2 h-4 w-4" />}Llegó
              </Button>
            )}
            {p.entrada && !p.salida && (
              <Button className="h-11 flex-1 rounded-full" variant="outline" disabled={ocupado} onClick={() => marcar.mutate({ tipo: "salida", hora: null })}>
                {marcar.isPending ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <LogOut className="mr-2 h-4 w-4" />}Salió
              </Button>
            )}
            {p.entrada && !p.capitan_entrada && (
              <Button className="h-11 rounded-full" variant="outline" disabled={ocupado} onClick={() => marcar.mutate({ tipo: "entrada", hora: horaCO(p.entrada) })}>
                Confirmar llegada
              </Button>
            )}
            <Button className="h-11 rounded-full" variant="ghost" disabled={ocupado} onClick={() => { setHEntrada(horaCO(p.entrada) ?? ""); setHSalida(horaCO(p.salida) ?? ""); setCorrigiendo(true); }}>
              <Pencil className="mr-1 h-4 w-4" />Corregir
            </Button>
            {!p.entrada && (
              <Button
                className="h-11 rounded-full"
                variant="ghost"
                disabled={ocupado}
                onClick={async () => {
                  if (await confirmar({ title: `¿${p.nombre} no vino?`, description: "Queda registrado para la liquidación.", confirmText: "No vino", destructive: true })) ausente.mutate(true);
                }}
              >
                <UserX className="mr-1 h-4 w-4" />No vino
              </Button>
            )}
          </div>
        </>
      )}
      {avisos.map((a) => (
        <p key={a} className="flex items-center gap-1 text-xs text-warning"><AlertTriangle className="h-3 w-3" />{a}</p>
      ))}
    </Card>
  );
}

/** F2.1.6 · el capitán registra la entrada y salida de su personal (prima sobre el link). */
export default function PersonalEventoPage() {
  const { eventoId = "" } = useParams();
  const [ver, setVer] = useState<"faltan" | "llegaron" | "ausentes">("faltan");
  const { data = [], isLoading, error, refetch } = useQuery({
    queryKey: ["personal-evento", eventoId],
    queryFn: () => personalDelEvento(eventoId),
    refetchInterval: 60000,
  });
  const llegaron = data.filter((p) => p.entrada).length;
  const faltan = data.filter((p) => !p.entrada && !p.ausente).length;
  const noVinieron = data.filter((p) => p.ausente).length;

  return (
    <div className="mx-auto max-w-xl space-y-4">
      <Button asChild variant="ghost" size="sm" className="-ml-2">
        <Link to="/hoy"><ArrowLeft className="mr-1 h-4 w-4" />Mis eventos de hoy</Link>
      </Button>
      <div>
        <p className="kicker text-muted-foreground">Encargado del evento</p>
        <h1 className="font-serif text-4xl leading-none tracking-tight">tu personal.</h1>
        {data.length > 0 && (
          <p className="text-sm text-muted-foreground">
            {llegaron} llegaron · {faltan} por llegar{noVinieron ? ` · ${noVinieron} no vinieron` : ""}
          </p>
        )}
      </div>
      {error ? (
        <EstadoError titulo="No se pudo cargar el personal" error={error} onRetry={() => refetch()} />
      ) : isLoading ? (
        <EsqueletoTarjetas n={4} />
      ) : data.length === 0 ? (
        <Vacio icono={Users} titulo="Todavía no hay personal asignado" texto="Cuando Personal asigne los turnos, aparecen aquí para marcar llegada y salida." />
      ) : (
        <div className="space-y-3">
          <div className="grid grid-cols-3 rounded-2xl bg-muted p-1">
            {([["faltan", "Por llegar", faltan], ["llegaron", "Llegaron", llegaron], ["ausentes", "No vinieron", noVinieron]] as const).map(([k, t, n]) => (
              <button
                key={k}
                type="button"
                aria-pressed={ver === k}
                onClick={() => setVer(k)}
                className={cn("flex flex-col items-center rounded-xl py-2 text-sm font-medium", ver === k ? "bg-card shadow-sm" : "text-muted-foreground")}
              >
                {t}
                <span className={cn("mt-0.5 min-w-6 rounded-full px-2 text-xs", ver === k && n > 0 ? "bg-primary text-primary-foreground" : "bg-background/60")}>{n}</span>
              </button>
            ))}
          </div>
          {data
            .filter((p) => (ver === "ausentes" ? p.ausente : ver === "llegaron" ? !!p.entrada && !p.ausente : !p.entrada && !p.ausente))
            .map((p) => (
              <Fila key={p.evento_personal_id} p={p} eventoId={eventoId} />
            ))}
          <HorasExtraCard eventoId={eventoId} />
        </div>
      )}
    </div>
  );
}

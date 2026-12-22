import { useState } from "react";
import { Link, useParams } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { AlertTriangle, ArrowLeft, Loader2, LogIn, LogOut, Pencil, Phone, Users, UserX } from "lucide-react";
import { EsqueletoTarjetas, Vacio } from "@/components/movil/Estados";
import { Button } from "@/components/ui/button";
import { EstadoPunto } from "@/components/Layout/EstadoPunto";
import { Input } from "@/components/ui/input";
import { EstadoError } from "@/components/EstadoError";
import { HorasExtraCard } from "@/components/Personal/HorasExtraCard";
import { ReemplazoForm } from "@/components/Personal/PlanBPersonal";
import { marcarAusente, marcarCapitan, personalDelEvento, resumenPersonalEvento, type PersonaEvento } from "@/integrations/supabase/apiAsistencia";
import { formatFechaLarga, hoyISO } from "@/lib/formato";
import { confirmar } from "@/lib/confirmar";
import { mensajeError } from "@/lib/errores";
import { textoDistancia } from "@/lib/turno";
import { cn } from "@/lib/utils";

const horaCO = (iso: string | null) =>
  iso ? new Date(iso).toLocaleTimeString("es-CO", { hour: "2-digit", minute: "2-digit", hourCycle: "h23", timeZone: "America/Bogota" }) : null;
const hhmm = (t: string | null) => (t ? t.slice(0, 5) : null);
const minutos = (a: string, b: string) => Math.abs(new Date(a).getTime() - new Date(b).getTime()) / 60000;

function Fila({ p, eventoId, antesDelEvento }: { p: PersonaEvento; eventoId: string; antesDelEvento: boolean }) {
  const qc = useQueryClient();
  const [corrigiendo, setCorrigiendo] = useState(false);
  const [hEntrada, setHEntrada] = useState(horaCO(p.entrada) ?? "");
  const [hSalida, setHSalida] = useState(horaCO(p.salida) ?? "");
  // Recorrido #98 · al marcar "no vino" el reemplazo se ofrece ahí mismo
  const [reemplazar, setReemplazar] = useState(false);
  const refrescar = () => {
    qc.invalidateQueries({ queryKey: ["personal-evento", eventoId] });
    qc.invalidateQueries({ queryKey: ["personal-evento-resumen", eventoId] });
  };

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
    onSuccess: (_, v) => {
      if (v) setReemplazar(true);
      refrescar();
    },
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
    <div className={cn("space-y-3 border-b border-border py-4", p.ausente && "opacity-70")}>
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <p className="text-[16px] font-medium leading-tight text-foreground">{p.nombre}</p>
          <p className="text-[12.5px] text-muted-foreground">
            {p.cargo}
            {hhmm(p.hora_inicio) && ` · ${hhmm(p.hora_inicio)}–${hhmm(p.hora_fin) ?? ""}`}
          </p>
          {p.reemplaza_a && <p className="text-[12.5px] text-muted-foreground">Reemplaza a {p.reemplaza_a}</p>}
        </div>
        {p.telefono && (
          <Button asChild size="icon" variant="ghost" className="h-11 w-11 shrink-0 text-primary">
            <a href={`tel:${p.telefono.replace(/\s/g, "")}`} aria-label={`Llamar a ${p.nombre}`}><Phone className="h-4 w-4" /></a>
          </Button>
        )}
      </div>

      {p.ausente ? (
        <div className="flex flex-wrap items-center justify-between gap-2">
          <EstadoPunto tono="destructive">{p.cubierto_por ? `No vino · lo cubrió ${p.cubierto_por}` : "No vino"}</EstadoPunto>
          {!p.cubierto_por && (
            <>
              <div className="flex gap-2">
                <Button size="sm" variant="ghost" className="h-11" disabled={ocupado} onClick={() => ausente.mutate(false)}>Deshacer</Button>
              </div>
              <ReemplazoForm
                key={reemplazar ? "abierto" : "cerrado"}
                eventoPersonalId={p.evento_personal_id}
                nombreAusente={p.nombre}
                eventoId={eventoId}
                abiertoInicial={reemplazar}
                onListo={() => { setReemplazar(false); refrescar(); }}
              />
            </>
          )}
        </div>
      ) : corrigiendo ? (
        <div className="space-y-2">
          <div className="grid grid-cols-2 gap-2">
            <label className="space-y-1 text-xs">
              <span className="text-muted-foreground">Llegó</span>
              <Input type="time" className="h-11 text-base" value={hEntrada} onChange={(e) => setHEntrada(e.target.value)} />
            </label>
            <label className="space-y-1 text-xs">
              <span className="text-muted-foreground">Salió</span>
              <Input type="time" className="h-11 text-base" value={hSalida} onChange={(e) => setHSalida(e.target.value)} disabled={!hEntrada} />
            </label>
          </div>
          <div className="flex justify-end gap-2">
            <Button size="sm" variant="ghost" className="h-11" onClick={() => setCorrigiendo(false)}>Cancelar</Button>
            <Button size="sm" className="h-11" disabled={!hEntrada || ocupado} onClick={() => guardarCorreccion.mutate()}>Guardar</Button>
          </div>
        </div>
      ) : (
        <>
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-sm">
            <span className="inline-flex items-center gap-1"><LogIn className="h-3.5 w-3.5 text-muted-foreground" />{horaCO(p.entrada) ?? "—"}</span>
            <span className="inline-flex items-center gap-1"><LogOut className="h-3.5 w-3.5 text-muted-foreground" />{horaCO(p.salida) ?? "—"}</span>
            {p.horas_reales != null && <span className="text-muted-foreground">{String(p.horas_reales).replace(".", ",")} h</span>}
            {(p.entrada && !p.capitan_entrada) && <span className="text-[12px] text-muted-foreground">(por el link)</span>}
          </div>
          <div className="flex flex-wrap gap-2">
            {!p.entrada && !antesDelEvento && (
              <Button className="h-11 flex-1" disabled={ocupado} onClick={() => marcar.mutate({ tipo: "entrada", hora: null })}>
                {marcar.isPending ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <LogIn className="mr-2 h-4 w-4" />}Llegó
              </Button>
            )}
            {p.entrada && !p.salida && (
              <Button className="h-11 flex-1" variant="outline" disabled={ocupado} onClick={() => marcar.mutate({ tipo: "salida", hora: null })}>
                {marcar.isPending ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <LogOut className="mr-2 h-4 w-4" />}Salió
              </Button>
            )}
            {p.entrada && !p.capitan_entrada && (
              <Button className="h-11" variant="outline" disabled={ocupado} onClick={() => marcar.mutate({ tipo: "entrada", hora: horaCO(p.entrada) })}>
                Confirmar llegada
              </Button>
            )}
            <Button className="h-11" variant="ghost" disabled={ocupado} onClick={() => { setHEntrada(horaCO(p.entrada) ?? ""); setHSalida(horaCO(p.salida) ?? ""); setCorrigiendo(true); }}>
              <Pencil className="mr-1 h-4 w-4" />Corregir
            </Button>
            {!p.entrada && !antesDelEvento && (
              <Button
                className="h-11"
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
        <p key={a} className="flex items-center gap-1 text-[12.5px] text-warning"><AlertTriangle className="h-3 w-3" />{a}</p>
      ))}
    </div>
  );
}

function sinPermiso(e: unknown): boolean {
  const x = e as { code?: string; status?: number } | null;
  return !!x && (x.code === "42501" || x.status === 403);
}

/** F2.1.6 · el capitán registra la entrada y salida de su personal (prima sobre el link). */
export default function PersonalEventoPage() {
  const { eventoId = "" } = useParams();
  const [ver, setVer] = useState<"faltan" | "llegaron" | "ausentes">("faltan");
  const { data = [], isLoading, error, refetch } = useQuery({
    queryKey: ["personal-evento", eventoId],
    queryFn: () => personalDelEvento(eventoId),
    refetchInterval: (q) => (sinPermiso(q.state.error) ? false : 60000),
    // QA 21-dic (hallazgo 22): sin permiso no se reintenta 9 segundos; se dice de una.
    retry: (n, e) => !sinPermiso(e) && n < 2,
  });
  const resumen = useQuery({
    queryKey: ["personal-evento-resumen", eventoId],
    queryFn: () => resumenPersonalEvento(eventoId),
    retry: (n, e) => !sinPermiso(e) && n < 2,
  });
  const antesDelEvento = !!resumen.data && resumen.data.fecha > hoyISO();
  const sinCubrir = resumen.data?.sin_cubrir ?? [];
  const llegaron = data.filter((p) => p.entrada).length;
  const faltan = data.filter((p) => !p.entrada && !p.ausente).length;
  const noVinieron = data.filter((p) => p.ausente).length;

  return (
    <div className="mx-auto max-w-xl space-y-5">
      <Button asChild variant="ghost" size="sm" className="-ml-2 h-11 gap-1.5 text-[12.5px] text-muted-foreground hover:text-foreground sm:h-9">
        <Link to="/hoy"><ArrowLeft className="h-3.5 w-3.5" strokeWidth={1.75} />Mis eventos de hoy</Link>
      </Button>
      <div>
        <h1 className="font-serif text-[26px] leading-tight tracking-[-0.015em] text-foreground md:text-[28px]">Tu personal</h1>
        {resumen.data && (
          <p className="text-[14px] text-foreground">
            {resumen.data.nombre} · <span className="inline-block first-letter:uppercase">{formatFechaLarga(resumen.data.fecha)}</span>
          </p>
        )}
        {antesDelEvento && (
          <p className="text-[12.5px] text-muted-foreground">El evento todavía no es hoy: llegada, salida y "no vino" se marcan ese día.</p>
        )}
        {sinCubrir.length > 0 && (
          <p className="flex items-start gap-1 text-[12.5px] text-warning">
            <AlertTriangle className="mt-0.5 h-3 w-3 shrink-0" />
            Sin persona asignada: {sinCubrir.map((c) => `${c.faltan} ${c.cargo.toLowerCase()}`).join(", ")}. Personal los asigna.
          </p>
        )}
        {data.length > 0 && (
          <p className="text-[13px] text-muted-foreground">
            {llegaron} llegaron · {faltan} por llegar{noVinieron ? ` · ${noVinieron} no vinieron` : ""}
          </p>
        )}
      </div>
      {sinPermiso(error) ? (
        <Vacio icono={Users} titulo="Esta pantalla es del encargado del evento" texto="Aquí el capitán marca la llegada y la salida de su personal. Si te toca ese evento, pídele a Personal que te ponga de encargado." />
      ) : error ? (
        <EstadoError titulo="No se pudo cargar el personal" error={error} onRetry={() => refetch()} />
      ) : isLoading ? (
        <EsqueletoTarjetas n={4} />
      ) : data.length === 0 ? (
        <Vacio icono={Users} titulo="Todavía no hay personal asignado" texto="Cuando Personal asigne los turnos, aparecen aquí para marcar llegada y salida." />
      ) : (
        <div className="space-y-6">
          <div>
          <div className="flex border-b border-border" role="group" aria-label="Ver personal">
            {([["faltan", "Por llegar", faltan], ["llegaron", "Llegaron", llegaron], ["ausentes", "No vinieron", noVinieron]] as const).map(([k, t, n]) => (
              <button
                key={k}
                type="button"
                aria-pressed={ver === k}
                onClick={() => setVer(k)}
                className={cn(
                  "-mb-px flex min-h-[44px] flex-1 items-center justify-center gap-1.5 border-b-2 px-2 text-[13px] font-medium sm:flex-none sm:px-3",
                  ver === k ? "border-primary text-foreground" : "border-transparent text-muted-foreground"
                )}
              >
                {t}
                <span className={cn("text-[12px] tabular-nums", k === "ausentes" && n > 0 ? "text-destructive" : "text-muted-foreground")}>{n}</span>
              </button>
            ))}
          </div>
          {data
            .filter((p) => (ver === "ausentes" ? p.ausente : ver === "llegaron" ? !!p.entrada && !p.ausente : !p.entrada && !p.ausente))
            .map((p) => (
              <Fila key={p.evento_personal_id} p={p} eventoId={eventoId} antesDelEvento={antesDelEvento} />
            ))}
          </div>
          <HorasExtraCard eventoId={eventoId} />
        </div>
      )}
    </div>
  );
}

import { useMemo, useState } from "react";
import { CampoFecha } from "@/components/Forms/CampoFecha";
import { Link } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { AlertTriangle, CalendarDays, CheckCircle2, Clock, Link2, Loader2, MapPin, Plus, UserPlus, X } from "lucide-react";
import { LinksTurnoDialog } from "@/components/Personal/LinksTurnoDialog";
import { PageHeader } from "@/components/Layout/PageHeader";
import { Button } from "@/components/ui/button";
import { EstadoPunto } from "@/components/Layout/EstadoPunto";
import { MasAcciones } from "@/components/Layout/MasAcciones";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Checkbox } from "@/components/ui/checkbox";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { EstadoError } from "@/components/EstadoError";
import {
  asignarCupo,
  crearCupo,
  sugerenciasCocinaSitio,
  hhmm,
  listBandejaCupos,
  listEquivalencias,
  quitarAsignacion,
  seCruzan,
  horasQuincena, turnosDelDia,
  type CupoBandeja,
} from "@/integrations/supabase/apiCupos";
import { listPersonal } from "@/integrations/supabase/apiPersonal";
import { confirmar } from "@/lib/confirmar";
import { mensajeError } from "@/lib/errores";
import { fechaLocal, formatFechaLarga, formatNumero } from "@/lib/formato";
import { cn } from "@/lib/utils";

const iso = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
const enDias = (n: number) => {
  const d = new Date();
  d.setDate(d.getDate() + n);
  return iso(d);
};

/** QA2 #34 · el desmontaje no tiene hora de fin: "desde las 02:00 hasta terminar", no "02:00–—". */
const rangoCupo = (ini: string | null, fin: string | null) =>
  fin ? `${hhmm(ini)}–${hhmm(fin)}` : ini ? `desde las ${hhmm(ini)}, hasta terminar` : "sin hora";

function AsignarDialog({ cupo, sugeridos, onClose }: { cupo: CupoBandeja; sugeridos: string[]; onClose: () => void }) {
  const qc = useQueryClient();
  const [busca, setBusca] = useState("");
  const [soloSugeridos, setSoloSugeridos] = useState(sugeridos.length > 0);
  const [elegidos, setElegidos] = useState<string[]>([]);
  const libres = cupo.cantidad - cupo.asignados.length;
  const personal = useQuery({ queryKey: ["personal"], queryFn: listPersonal });
  const turnos = useQuery({ queryKey: ["turnos-dia", cupo.fecha_evento], queryFn: () => turnosDelDia(cupo.fecha_evento) });
  const quincena = useQuery({ queryKey: ["horas-quincena", cupo.fecha_evento], queryFn: () => horasQuincena(cupo.fecha_evento) });

  const yaEnEvento = new Set(cupo.asignados.map((a) => a.personal_id));
  const lista = useMemo(() => {
    const q = busca.trim().toLowerCase();
    return (personal.data ?? [])
      .filter((p) => !soloSugeridos || sugeridos.includes(p.rol ?? ""))
      .filter((p) => !q || p.nombre_completo.toLowerCase().includes(q) || (p.numero_cedula ?? "").includes(q))
      .map((p) => {
        const delDia = (turnos.data ?? []).filter((t) => t.personal_id === p.id);
        const enEste = delDia.some((t) => t.evento_id === cupo.evento_id) || yaEnEvento.has(p.id);
        const cruces = delDia.filter((t) => t.evento_id !== cupo.evento_id && seCruzan(t.hora_inicio, t.hora_fin, cupo.hora_inicio, cupo.hora_fin));
        const otros = delDia.filter((t) => t.evento_id !== cupo.evento_id && !cruces.includes(t));
        return { p, enEste, cruces, otros };
      })
      .sort((a, b) => Number(a.enEste) - Number(b.enEste) || a.cruces.length - b.cruces.length || a.p.nombre_completo.localeCompare(b.p.nombre_completo));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [personal.data, turnos.data, busca, soloSugeridos]);

  const asignar = useMutation({
    mutationFn: () => asignarCupo(cupo.cupo_id, elegidos),
    onSuccess: (n) => {
      toast.success(`${n} ${n === 1 ? "persona asignada" : "personas asignadas"} a ${cupo.cargo}`);
      qc.invalidateQueries({ queryKey: ["bandeja-cupos"] });
      qc.invalidateQueries({ queryKey: ["turnos-dia"] });
      onClose();
    },
    onError: (e) => toast.error("No se pudo asignar", { description: mensajeError(e) }),
  });

  const alternar = (id: string) =>
    setElegidos((s) => (s.includes(id) ? s.filter((x) => x !== id) : s.length >= libres ? s : [...s, id]));

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-w-lg">
        <DialogHeader>
          <DialogTitle className="text-base">
            {cupo.cargo} · {cupo.evento_nombre}
          </DialogTitle>
          <p className="text-xs text-muted-foreground">
            {formatFechaLarga(cupo.fecha_evento)} · {rangoCupo(cupo.hora_inicio, cupo.hora_fin)} · {libres} {libres === 1 ? "cupo libre" : "cupos libres"}
          </p>
        </DialogHeader>
        <div className="flex flex-wrap items-center gap-3">
          <Input className="flex-1" placeholder="Buscar por nombre o cédula" value={busca} onChange={(e) => setBusca(e.target.value)} autoFocus />
          {sugeridos.length > 0 && (
            <div className="flex items-center gap-2 text-xs">
              <Switch id="solo-sugeridos" checked={soloSugeridos} onCheckedChange={setSoloSugeridos} />
              <Label htmlFor="solo-sugeridos">Solo {sugeridos.join(" / ")}</Label>
            </div>
          )}
        </div>
        <div className="max-h-[50vh] divide-y divide-border overflow-y-auto border-y border-border">
          {personal.isLoading || turnos.isLoading ? (
            <p className="py-8 text-center text-sm text-muted-foreground">Cargando…</p>
          ) : lista.length === 0 ? (
            <p className="py-8 text-center text-sm text-muted-foreground">Nadie coincide.</p>
          ) : (
            lista.map(({ p, enEste, cruces, otros }) => {
              const marcado = elegidos.includes(p.id);
              const lleno = !marcado && elegidos.length >= libres;
              return (
                <label
                  key={p.id}
                  className={cn("flex cursor-pointer items-start gap-3 px-3 py-2 text-sm", (enEste || lleno) && "cursor-not-allowed opacity-60", marcado && "bg-primary/5")}
                >
                  <Checkbox className="mt-0.5" checked={marcado} disabled={enEste || lleno} onCheckedChange={() => alternar(p.id)} />
                  <span className="min-w-0 flex-1">
                    <span className="font-medium">{p.nombre_completo}</span>
                    <span className="text-xs text-muted-foreground"> · {p.rol}</span>
                    <span className="block text-xs text-muted-foreground">
                      {(() => {
                        const q = quincena.data?.get(p.id);
                        return q ? `Lleva ${formatNumero(q.horas)} h en la quincena (${q.turnos} ${q.turnos === 1 ? "turno" : "turnos"})` : "Sin turnos en la quincena";
                      })()}
                    </span>
                    {enEste && <span className="block text-xs text-muted-foreground">Ya está en este evento</span>}
                    {cruces.map((t) => (
                      <span key={t.evento_id} className="flex items-center gap-1 text-xs text-warning">
                        <AlertTriangle className="h-3 w-3" />
                        Se cruza: {t.evento_nombre} {hhmm(t.hora_inicio)}–{hhmm(t.hora_fin)}
                      </span>
                    ))}
                    {otros.map((t) => (
                      <span key={t.evento_id} className="block text-xs text-muted-foreground">
                        Ese día también: {t.evento_nombre} {hhmm(t.hora_inicio)}–{hhmm(t.hora_fin)}
                      </span>
                    ))}
                  </span>
                </label>
              );
            })
          )}
        </div>
        <DialogFooter>
          <Button variant="ghost" onClick={onClose}>Cancelar</Button>
          <Button disabled={elegidos.length === 0 || asignar.isPending} onClick={() => asignar.mutate()}>
            {asignar.isPending && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
            Asignar {elegidos.length || ""}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function NuevoCupoDialog({ eventoId, eventoNombre, onClose }: { eventoId: string; eventoNombre: string; onClose: () => void }) {
  const qc = useQueryClient();
  const [cargo, setCargo] = useState("");
  const [cantidad, setCantidad] = useState("1");
  const [ini, setIni] = useState("");
  const [fin, setFin] = useState("");
  const crear = useMutation({
    mutationFn: () => crearCupo(eventoId, cargo, Number(cantidad), ini || null, fin || null),
    onSuccess: () => {
      toast.success("Cupo agregado");
      qc.invalidateQueries({ queryKey: ["bandeja-cupos"] });
      onClose();
    },
    onError: (e) => toast.error("No se pudo agregar", { description: mensajeError(e) }),
  });
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-w-sm">
        <DialogHeader>
          <DialogTitle className="text-base">Cupo adicional · {eventoNombre}</DialogTitle>
        </DialogHeader>
        <div className="space-y-3">
          <div className="space-y-1">
            <Label htmlFor="cupo-cargo" className="text-xs">Cargo</Label>
            <Input id="cupo-cargo" value={cargo} onChange={(e) => setCargo(e.target.value)} placeholder="Ej.: Auxiliar de cocina" />
          </div>
          <div className="grid grid-cols-3 gap-2">
            <div className="space-y-1">
              <Label htmlFor="cupo-cant" className="text-xs">Cantidad</Label>
              <Input id="cupo-cant" type="number" min={1} value={cantidad} onChange={(e) => setCantidad(e.target.value)} />
            </div>
            <div className="space-y-1">
              <Label htmlFor="cupo-ini" className="text-xs">Desde</Label>
              <Input id="cupo-ini" type="time" value={ini} onChange={(e) => setIni(e.target.value)} />
            </div>
            <div className="space-y-1">
              <Label htmlFor="cupo-fin" className="text-xs">Hasta</Label>
              <Input id="cupo-fin" type="time" value={fin} onChange={(e) => setFin(e.target.value)} />
            </div>
          </div>
          <p className="text-xs text-muted-foreground">Para personal que no estaba en la cotización. No cambia lo cotizado al cliente.</p>
        </div>
        <DialogFooter>
          <Button variant="ghost" onClick={onClose}>Cancelar</Button>
          <Button disabled={!cargo.trim() || Number(cantidad) < 1 || crear.isPending} onClick={() => crear.mutate()}>Agregar</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/**
 * Asignación de turnos (F2.1.2): bandeja de cupos por evento. Los cupos salen
 * de lo cotizado (F2.1.1); al elegir personas se ven los cruces del mismo día.
 */
export default function AsignacionPersonal() {
  const qc = useQueryClient();
  const [desde, setDesde] = useState(enDias(0));
  const [hasta, setHasta] = useState(enDias(14));
  const [soloLibres, setSoloLibres] = useState(true);
  const [asignando, setAsignando] = useState<CupoBandeja | null>(null);
  const [nuevoCupo, setNuevoCupo] = useState<{ id: string; nombre: string } | null>(null);
  const [links, setLinks] = useState<{ id: string; nombre: string; fecha: string } | null>(null);

  const bandeja = useQuery({ queryKey: ["bandeja-cupos", desde, hasta], queryFn: () => listBandejaCupos(desde, hasta) });
  const equivalencias = useQuery({ queryKey: ["cargo-equivalencias"], queryFn: listEquivalencias });
  const sugerencias = useQuery({ queryKey: ["sugerencias-cocina-sitio", desde, hasta], queryFn: () => sugerenciasCocinaSitio(desde, hasta) });
  const crearCocina = useMutation({
    mutationFn: (a: { eventoId: string; cantidad: number }) => crearCupo(a.eventoId, "Cocina en sitio", a.cantidad, null, null),
    onSuccess: () => {
      toast.success("Cupo de cocina en sitio creado");
      qc.invalidateQueries({ queryKey: ["bandeja-cupos"] });
      qc.invalidateQueries({ queryKey: ["sugerencias-cocina-sitio"] });
    },
    onError: (e) => toast.error("No se pudo crear el cupo", { description: mensajeError(e) }),
  });

  const quitar = useMutation({
    mutationFn: quitarAsignacion,
    onSuccess: () => {
      toast.success("Asignación quitada");
      qc.invalidateQueries({ queryKey: ["bandeja-cupos"] });
    },
    onError: (e) => toast.error("No se pudo quitar", { description: mensajeError(e) }),
  });

  const eventos = useMemo(() => {
    const m = new Map<string, { id: string; nombre: string; fecha: string; ubicacion: string | null; cupos: CupoBandeja[] }>();
    for (const c of bandeja.data ?? []) {
      const e = m.get(c.evento_id) ?? { id: c.evento_id, nombre: c.evento_nombre, fecha: c.fecha_evento, ubicacion: c.ubicacion, cupos: [] };
      e.cupos.push(c);
      m.set(c.evento_id, e);
    }
    const todos = [...m.values()].map((e) => ({ ...e, libres: e.cupos.reduce((s, c) => s + Math.max(0, c.cantidad - c.asignados.length), 0) }));
    return soloLibres ? todos.filter((e) => e.libres > 0) : todos;
  }, [bandeja.data, soloLibres]);

  const totalLibres = eventos.reduce((s, e) => s + e.libres, 0);

  return (
    <div className="space-y-6">
      <PageHeader title="Asignación de turnos" description="Quién trabaja en cada evento, según lo cotizado." />

      <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
        <div className="flex items-center gap-2">
          <Label htmlFor="asig-desde" className="text-[12.5px] text-muted-foreground">Desde</Label>
          <CampoFecha id="asig-desde" className="h-9 w-40" value={desde} onChange={(v) => setDesde(v || enDias(0))} />
        </div>
        <div className="flex items-center gap-2">
          <Label htmlFor="asig-hasta" className="text-[12.5px] text-muted-foreground">Hasta</Label>
          <CampoFecha id="asig-hasta" className="h-9 w-40" value={hasta} onChange={(v) => setHasta(v || enDias(14))} />
        </div>
        <div className="flex items-center gap-2 text-sm">
          <Switch id="solo-libres" checked={soloLibres} onCheckedChange={setSoloLibres} />
          <Label htmlFor="solo-libres" className="text-[13px]">Solo eventos con cupos sin llenar</Label>
        </div>
        {!bandeja.isLoading && (
          <p className="text-[13px] text-muted-foreground">
            {totalLibres} {totalLibres === 1 ? "cupo sin llenar" : "cupos sin llenar"} en {eventos.length} {eventos.length === 1 ? "evento" : "eventos"}
          </p>
        )}
      </div>

      {bandeja.error ? (
        <EstadoError titulo="No se pudo cargar la bandeja" error={bandeja.error} onRetry={() => bandeja.refetch()} />
      ) : bandeja.isLoading ? (
        <p className="py-10 text-center text-sm text-muted-foreground">Cargando…</p>
      ) : eventos.length === 0 ? (
        <p className="border-y border-border py-10 text-center text-sm text-muted-foreground">
          {soloLibres ? "Todos los cupos de esas fechas están llenos." : "No hay eventos con personal cotizado en esas fechas."}
        </p>
      ) : (
        <div className="space-y-10">
          {eventos.map((e) => (
            <section key={e.id} className="space-y-2">
              <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
                <Link to={`/eventos/${e.id}`} className="text-[15px] font-semibold text-foreground hover:underline">{e.nombre}</Link>
                <span className="flex items-center gap-1 text-[12.5px] text-muted-foreground">
                  <CalendarDays className="h-3.5 w-3.5" />{formatFechaLarga(fechaLocal(e.fecha))}
                </span>
                {e.ubicacion && (
                  <span className="flex items-center gap-1 text-[12.5px] text-muted-foreground"><MapPin className="h-3.5 w-3.5" />{e.ubicacion}</span>
                )}
                <span className="flex-1" />
                <Button variant="ghost" size="sm" className="text-primary" onClick={() => setLinks({ id: e.id, nombre: e.nombre, fecha: e.fecha })}>
                  <Link2 className="mr-1 h-4 w-4" />Links y WhatsApp
                </Button>
                <MasAcciones acciones={[{ label: "Cupo adicional", icon: Plus, onSelect: () => setNuevoCupo({ id: e.id, nombre: e.nombre }) }]} />
              </div>
              {(() => {
                const sg = sugerencias.data?.get(e.id);
                if (!sg || sg.cupos >= sg.sugeridos) return null;
                return (
                  <div className="flex flex-wrap items-center gap-2 border-l-2 border-warning py-1 pl-3 text-[12.5px]">
                    <span className="flex-1">
                      Lleva platos que se terminan en el lugar ({formatNumero(sg.porciones)} porciones): se sugieren {sg.sugeridos} de cocina en sitio
                      {sg.cupos > 0 ? ` (hay ${sg.cupos})` : ""}.
                    </span>
                    <Button size="sm" variant="ghost" className="h-7 text-primary" disabled={crearCocina.isPending}
                      onClick={() => crearCocina.mutate({ eventoId: e.id, cantidad: sg.sugeridos - sg.cupos })}>
                      Crear cupo de {sg.sugeridos - sg.cupos}
                    </Button>
                  </div>
                );
              })()}
              <div className="divide-y divide-border border-y border-border">
                {e.cupos.map((c) => {
                  const libres = c.cantidad - c.asignados.length;
                  return (
                    <div key={c.cupo_id} className="flex flex-wrap items-start gap-3 px-1 py-3">
                      <div className="min-w-[14rem] flex-1">
                        <p className="text-[14px] font-medium text-foreground">{c.cargo}</p>
                        <p className="flex items-center gap-1 text-[12px] text-muted-foreground">
                          <Clock className="h-3 w-3" />{rangoCupo(c.hora_inicio, c.hora_fin)}
                        </p>
                        <div className="mt-1.5 flex flex-wrap gap-x-3 gap-y-1">
                          {c.asignados.map((a) => (
                            <span key={a.evento_personal_id} className="inline-flex items-center gap-1 text-[13px] text-foreground">
                              {a.confirmado && <CheckCircle2 className="h-3 w-3 text-primary" aria-label="Confirmó" />}
                              {a.nombre}
                              {a.estado_pago !== "pagado" && (
                                <button
                                  type="button"
                                  aria-label={`Quitar a ${a.nombre}`}
                                  className="rounded-sm text-muted-foreground hover:text-destructive"
                                  onClick={async () => {
                                    if (await confirmar({ title: `¿Quitar a ${a.nombre} de ${c.cargo}?`, confirmText: "Quitar", destructive: true })) quitar.mutate(a.evento_personal_id);
                                  }}
                                >
                                  <X className="h-3 w-3" />
                                </button>
                              )}
                            </span>
                          ))}
                        </div>
                      </div>
                      <EstadoPunto tono={libres > 0 ? "warning" : "primary"} className="mt-1.5 tabular-nums">
                        {c.asignados.length}/{c.cantidad}
                      </EstadoPunto>
                      <Button size="sm" variant={libres > 0 ? "default" : "ghost"} disabled={libres <= 0} onClick={() => setAsignando(c)}>
                        <UserPlus className="mr-1 h-4 w-4" />Asignar
                      </Button>
                    </div>
                  );
                })}
              </div>
            </section>
          ))}
        </div>
      )}

      {asignando && (
        <AsignarDialog
          cupo={asignando}
          sugeridos={asignando.personal_costo_id ? equivalencias.data?.get(asignando.personal_costo_id) ?? [] : []}
          onClose={() => setAsignando(null)}
        />
      )}
      {links && <LinksTurnoDialog evento={links} onClose={() => setLinks(null)} />}
      {nuevoCupo && <NuevoCupoDialog eventoId={nuevoCupo.id} eventoNombre={nuevoCupo.nombre} onClose={() => setNuevoCupo(null)} />}
    </div>
  );
}

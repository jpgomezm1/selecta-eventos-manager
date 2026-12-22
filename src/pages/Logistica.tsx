import { useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { listarVehiculos } from "@/integrations/supabase/apiVehiculos";
import { AlertTriangle, ArrowDown, ArrowUp, CalendarRange, CheckCircle2, ChevronLeft, ChevronRight, Route } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { PageHeader, KPI, KPIFila } from "@/components/Layout/PageHeader";
import { EnviosUrgentes } from "@/components/Bodega/EnviosUrgentes";
import { EstadoPunto, type TonoEstado } from "@/components/Layout/EstadoPunto";
import { cn } from "@/lib/utils";
import { MapaRutas } from "@/components/Logistica/MapaRutas";
import { LineaTiempo } from "@/components/Logistica/LineaTiempo";
import { ApoyoContratacion } from "@/components/Logistica/ApoyoContratacion";
import { TiemposReales } from "@/components/Logistica/TiemposReales";
import { TrasladosSemana } from "@/components/Logistica/TrasladosSemana";
import { formatCOP, formatFecha, formatFechaLarga, formatNumero } from "@/lib/formato";
import { mensajeError } from "@/lib/errores";
import { horaColombia, horaEnJornada, hoyColombia, lunesDe, sumarDias } from "@/lib/semana";
import { aprobarPlanDia, firmaPlanDia, planearSemana, replanear, rutasAprobadas, tableroTramos, tramoDeTrabajo } from "@/integrations/supabase/apiOptimizador";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { useAuth } from "@/hooks/useAuth";
import { hasAnyRole } from "@/types/roles";
import { confirmar } from "@/lib/confirmar";
import { TIPO_TRAMO, type TipoTramo } from "@/integrations/supabase/apiTramos";
import { formatVentana } from "@/lib/tramos";
import { diffPlan, type TipoCambio } from "@/lib/diffPlan";

const ETIQUETA_PARADA: Record<string, string> = {
  cargue: "Carga en",
  entrega_bodega: "Entrega en",
  entrega_cocina: "Entrega comida en",
  recogida: "Descarga en",
  urgente: "Envío urgente a",
  regreso: "Regresa a",
};
const ESTADOS = ["pendiente", "programado", "realizado", "cancelado"] as const;
const NOMBRE_CAMBIO: Record<TipoCambio, string> = {
  sin_camion: "Se quedó sin camión",
  nuevo: "Nuevo",
  quitado: "Ya no va",
  camion: "Cambia de camión",
  hora: "Cambia de hora",
};
const TONO_ESTADO: Record<(typeof ESTADOS)[number], TonoEstado> = {
  pendiente: "warning",
  programado: "primary",
  realizado: "muted",
  cancelado: "muted",
};
const NOMBRE_ESTADO: Record<(typeof ESTADOS)[number], string> = {
  pendiente: "Pendientes",
  programado: "Programados",
  realizado: "Realizados",
  cancelado: "Cancelados",
};

/** F3.1.3 · tablero semanal de logística (Julio): tramos por estado, plan por camión en mapa y en línea de tiempo. */
export default function LogisticaPage() {
  const [lunes, setLunes] = useState(() => lunesDe(hoyColombia()));
  const domingo = sumarDias(lunes, 6);
  const [diaSel, setDiaSel] = useState<string | null>(null);
  /** F3.1.4 · trabajos que logística movió de camión (id del trabajo → id del vehículo). */
  const [forzados, setForzados] = useState<Record<string, string>>({});
  /** Recorrido #77 · orden a mano de las paradas (id del trabajo → clave de orden). */
  const [orden, setOrden] = useState<Record<string, number>>({});
  const { roles } = useAuth();
  const puedeAprobar = hasAnyRole(roles, ["admin", "logistica"]);
  const qc = useQueryClient();
  const aprobadas = useQuery({ queryKey: ["rutas-aprobadas", lunes], queryFn: () => rutasAprobadas(lunes, domingo) });

  const tramos = useQuery({ queryKey: ["tablero-tramos", lunes], queryFn: () => tableroTramos(lunes, domingo) });
  // QA 21-dic (hallazgo 24): avisar antes de aprobar si un camión no tiene placa o conductor.
  const flota = useQuery({ queryKey: ["vehiculos"], queryFn: listarVehiculos, staleTime: 5 * 60_000 });
  const faltaFlota = (ids: string[]) =>
    ids
      .map((id) => flota.data?.find((v) => v.id === id))
      .filter((v): v is NonNullable<typeof v> => !!v && v.tipo === "propio" && (!v.placa || !v.conductor_id))
      .map((v) => `${v.nombre} sin ${[!v.placa && "placa", !v.conductor_id && "conductor"].filter(Boolean).join(" ni ")}`);
  const plan = useMutation({
    mutationFn: () => planearSemana(lunes, domingo),
    onSuccess: (p) => setDiaSel((d) => (d && p.dias.some((x) => x.fecha === d) ? d : p.dias[0]?.fecha ?? null)),
    onError: (e) => toast.error("No se pudo planear la semana", { description: mensajeError(e) }),
  });
  const { mutate: planearAhora } = plan;
  useEffect(() => {
    setForzados({});
    setOrden({});
    planearAhora();
  }, [lunes, planearAhora]);

  const conteo = useMemo(() => {
    const c = { pendiente: 0, programado: 0, realizado: 0, cancelado: 0 } as Record<(typeof ESTADOS)[number], number>;
    for (const t of tramos.data ?? []) c[t.estado] = (c[t.estado] ?? 0) + 1;
    return c;
  }, [tramos.data]);
  // El plan con los ajustes de logística se recalcula en el navegador (sin volver a consultar tiempos).
  const p = useMemo(() => {
    const base = plan.data;
    if (!base || (Object.keys(forzados).length === 0 && Object.keys(orden).length === 0)) return base;
    return { ...base, dias: replanear(base.entradas, forzados, orden) };
  }, [plan.data, forzados, orden]);
  const dia = p?.dias.find((d) => d.fecha === diaSel) ?? null;
  const aprobadasDia = (aprobadas.data ?? []).filter((r) => r.fecha === diaSel);
  const firmaAprobada = firmaPlanDia(aprobadasDia.map((r) => ({ vehiculo: r.vehiculo_nombre, paradas: r.paradas.map((x) => ({ tipo: x.tipo, tramo: x.tramo_id })) })));
  const firmaActual = dia ? firmaPlanDia(dia.rutas.map((r) => ({ vehiculo: r.vehiculo.nombre, paradas: r.paradas.map((x) => ({ tipo: x.tipo, tramo: tramoDeTrabajo(x.trabajoId) })) }))) : "";
  // Con un camión ya en la calle la base no deja reemplazar el plan: no ofrecerlo ni listar "cambios".
  const diaEnRuta = aprobadasDia.some((r) => r.estado === "en_curso" || r.estado === "terminada");
  const cambioFrenteAprobado = !diaEnRuta && aprobadasDia.length > 0 && firmaAprobada !== firmaActual;
  const requiereRevision = aprobadasDia.some((r) => r.requiere_revision);
  // F3.1.5 · qué cambió frente al plan aprobado (para que Julio decida si reaprueba).
  const cambios = useMemo(() => {
    if (!dia || aprobadasDia.length === 0 || diaEnRuta) return [];
    return diffPlan(
      aprobadasDia.map((r) => ({
        vehiculo: r.vehiculo_nombre,
        paradas: r.paradas.map((x) => ({ tipo: x.tipo, tramo: x.tramo_id, evento: x.evento, lugar: x.lugar, llegada: Date.parse(x.llegada) })),
      })),
      dia.rutas.map((r) => ({
        vehiculo: r.vehiculo.nombre,
        paradas: r.paradas.map((x) => ({ tipo: x.tipo, tramo: tramoDeTrabajo(x.trabajoId), evento: x.evento, lugar: x.lugar, llegada: x.llegada })),
      })),
      dia.sinAsignar.map((s) => ({ tramo: s.trabajo.tramoId, evento: s.trabajo.evento, lugar: s.trabajo.destinoNombre }))
    );
  }, [dia, aprobadasDia, diaEnRuta]);
  const diasPorRevisar = [...new Map((aprobadas.data ?? []).filter((r) => r.requiere_revision).map((r) => [r.fecha, r])).values()];
  const vehiculosDia = p?.entradas.vehiculos ?? [];

  const aprobar = useMutation({
    mutationFn: () => aprobarPlanDia(dia!),
    onSuccess: (n) => {
      qc.invalidateQueries({ queryKey: ["rutas-aprobadas", lunes] });
      qc.invalidateQueries({ queryKey: ["tablero-tramos", lunes] });
      toast.success(`Plan aprobado: ${n} ${n === 1 ? "ruta" : "rutas"}`);
    },
    onError: (e) => toast.error("No se pudo aprobar el plan", { description: mensajeError(e) }),
  });
  const mover = (trabajoId: string, vehiculoId: string) =>
    setForzados((f) => {
      const n = { ...f };
      if (vehiculoId === "auto") delete n[trabajoId];
      else n[trabajoId] = vehiculoId;
      return n;
    });
  const selectorCamion = (trabajoId: string | null) =>
    puedeAprobar && !diaEnRuta && trabajoId ? (
      <Select value={forzados[trabajoId] ?? "auto"} onValueChange={(v) => mover(trabajoId, v)}>
        <SelectTrigger className="h-11 w-full text-[13px] sm:h-7 sm:w-40 sm:text-[11.5px]" aria-label="Camión para esta parada"><SelectValue /></SelectTrigger>
        <SelectContent>
          <SelectItem value="auto">Camión: automático</SelectItem>
          {vehiculosDia.map((v) => <SelectItem key={v.id} value={v.id}>{v.nombre}</SelectItem>)}
        </SelectContent>
      </Select>
    ) : null;
  /** #77 · sube o baja una parada dentro del camión: los dos trabajos quedan fijos en ese camión y cambian de turno. */
  const moverParada = (ruta: { vehiculo: { id: string; apoyo?: boolean }; paradas: Array<{ tipo: string; trabajoId: string | null; llegada: number }> }, trabajoId: string, dir: -1 | 1) => {
    const seq = ruta.paradas.filter((x) => x.tipo !== "cargue" && x.tipo !== "regreso" && x.trabajoId).map((x) => ({ id: x.trabajoId!, t: x.llegada }));
    const i = seq.findIndex((x) => x.id === trabajoId);
    const k = i + dir;
    if (i < 0 || k < 0 || k >= seq.length) return;
    const claveDe = (id: string) => orden[id] ?? p?.entradas.trabajos.find((x) => x.id === id)?.ventanaFin ?? 0;
    const nueva: Record<string, number> = { ...orden };
    // las claves de todo el camión quedan en el orden actual y se intercambian las dos
    seq.forEach((x, n) => (nueva[x.id] = Math.min(...seq.map((y) => claveDe(y.id))) + n));
    [nueva[seq[i].id], nueva[seq[k].id]] = [nueva[seq[k].id], nueva[seq[i].id]];
    setOrden(nueva);
    if (!ruta.vehiculo.apoyo) setForzados((f) => ({ ...f, ...Object.fromEntries(seq.map((x) => [x.id, ruta.vehiculo.id])) }));
  };
  const noCaben = p?.dias.reduce((s, d) => s + d.sinAsignar.length, 0) ?? 0;
  const conApoyo = p?.dias.reduce((s, d) => s + d.rutas.filter((r) => r.vehiculo.apoyo).length, 0) ?? 0;
  const costoSemana = p?.dias.reduce((s, d) => s + d.rutas.reduce((a, r) => a + r.costo, 0), 0) ?? 0;

  return (
    <div className="space-y-8">
      <PageHeader
        title="Logística de la semana"
        description="Tramos de todos los eventos y el plan de los camiones, día por día."
        actions={
          <Button size="sm" disabled={plan.isPending} onClick={() => { setForzados({}); setOrden({}); plan.mutate(); }}>
            <CalendarRange className="mr-1.5 h-4 w-4" /> {plan.isPending ? "Planeando…" : "Volver a planear"}
          </Button>
        }
      />

      {/* Logística también despacha los envíos urgentes; antes solo se veían dentro de Bodega. */}
      <EnviosUrgentes />

      <div className="flex flex-wrap items-center gap-1">
        <Button variant="ghost" size="icon" className="h-9 w-9" aria-label="Semana anterior" onClick={() => setLunes(sumarDias(lunes, -7))}><ChevronLeft className="h-4 w-4" /></Button>
        <span className="min-w-[11rem] text-center text-[13.5px] font-medium tabular-nums text-foreground">{formatFecha(lunes)} – {formatFecha(domingo)}</span>
        <Button variant="ghost" size="icon" className="h-9 w-9" aria-label="Semana siguiente" onClick={() => setLunes(sumarDias(lunes, 7))}><ChevronRight className="h-4 w-4" /></Button>
        <Button variant="ghost" size="sm" className="text-muted-foreground" onClick={() => setLunes(lunesDe(hoyColombia()))}>Esta semana</Button>
      </div>

      <KPIFila>
        {ESTADOS.map((e) => <KPI key={e} kicker={NOMBRE_ESTADO[e]} value={conteo[e]} tone={e === "pendiente" && conteo[e] > 0 ? "warning" : "neutral"} />)}
        <KPI kicker="No caben" value={noCaben} tone={noCaben > 0 ? "destructive" : "neutral"} hint={conApoyo ? `${conApoyo} con apoyo` : undefined} />
        <KPI kicker="Costo del plan" value={formatCOP(costoSemana)} />
      </KPIFila>

      {diasPorRevisar.length > 0 && (
        <div className="flex gap-2 border-l-2 border-warning py-1 pl-3 text-[13px]">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-warning" />
          <div className="space-y-0.5">
            <p className="font-medium">Planes aprobados que cambiaron y hay que revisar:</p>
            {diasPorRevisar.map((r) => (
              <p key={r.fecha}>
                <button type="button" className="underline first-letter:uppercase" onClick={() => setDiaSel(r.fecha)}>{formatFechaLarga(r.fecha)}</button>
                {r.motivo_revision ? ` · ${r.motivo_revision}` : ""}
              </p>
            ))}
          </div>
        </div>
      )}

      {p && (p.sinDatos.length > 0 || p.vehiculosSinBase.length > 0) && (
        <div className="flex gap-2 border-l-2 border-warning py-1 pl-3 text-[13px]">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-warning" />
          <div className="space-y-0.5">
            {p.sinDatos.length > 0 && <p>No se pueden planear: {p.sinDatos.map((s) => `${s.evento} (${s.motivo.toLowerCase()})`).join(", ")}.</p>}
            {p.vehiculosSinBase.length > 0 && <p>Camiones sin base con ubicación (no se usan): {p.vehiculosSinBase.join(", ")}.</p>}
          </div>
        </div>
      )}

      {/* Plan por día */}
      <section className="space-y-5">
        <div className="flex overflow-x-auto border-b border-border [scrollbar-width:none] [&::-webkit-scrollbar]:hidden" role="group" aria-label="Día">
          {(p?.dias ?? []).map((d) => {
            const faltan = d.sinAsignar.length;
            const activo = d.fecha === diaSel;
            return (
              <button
                key={d.fecha}
                type="button"
                aria-pressed={activo}
                onClick={() => setDiaSel(d.fecha)}
                className={cn(
                  "-mb-px flex min-h-[44px] shrink-0 items-center gap-1.5 border-b-2 px-3 text-[13px] font-medium capitalize",
                  activo ? "border-primary text-foreground" : "border-transparent text-muted-foreground hover:text-foreground"
                )}
              >
                {formatFechaLarga(d.fecha).split(",")[0]} {d.fecha.slice(8)}
                {faltan > 0 && <span className="text-[12px] tabular-nums text-destructive">{faltan}</span>}
                {diasPorRevisar.some((r) => r.fecha === d.fecha) && <span className="text-[12px] normal-case text-warning">revisar</span>}
              </button>
            );
          })}
          {p && p.dias.length === 0 && <p className="py-3 text-sm text-muted-foreground">No hay tramos de camión esta semana.</p>}
          {plan.isPending && !p && <p className="py-3 text-sm italic text-muted-foreground">Planeando la semana…</p>}
        </div>

        {dia && (
          <div className="space-y-6">
            <div className="flex flex-wrap items-center justify-between gap-3 text-[13px]">
              <div className="space-y-0.5">
                {aprobadasDia.length > 0 ? (
                  <p className="flex items-center gap-1.5">
                    <CheckCircle2 className="h-4 w-4 shrink-0 text-primary" />
                    <span>Plan aprobado {aprobadasDia[0].aprobada_por ? `por ${aprobadasDia[0].aprobada_por} ` : ""}el {formatFechaLarga(aprobadasDia[0].aprobada_at)} a las{" "}
                    {horaColombia(Date.parse(aprobadasDia[0].aprobada_at))}</span>
                  </p>
                ) : (
                  <p className="text-muted-foreground">Este día todavía no tiene plan aprobado.</p>
                )}
                {requiereRevision && aprobadasDia[0].motivo_revision && (
                  <p className="text-warning">Cambió después de aprobar: {aprobadasDia[0].motivo_revision}</p>
                )}
                {diaEnRuta && <p className="text-muted-foreground">Ya hay rutas en curso o terminadas: el plan de este día no se reemplaza. Abajo se calcula solo lo que falta.</p>}
                {cambioFrenteAprobado && cambios.length === 0 && <p className="text-warning">El plan de abajo es distinto al aprobado.</p>}
                {(Object.keys(forzados).length > 0 || Object.keys(orden).length > 0) && (
                  <p className="text-muted-foreground">
                    Paradas ajustadas a mano ·{" "}
                    <button type="button" className="underline" onClick={() => { setForzados({}); setOrden({}); }}>deshacer</button>
                  </p>
                )}
              </div>
              {puedeAprobar && !diaEnRuta && (
                <Button
                  size="sm"
                  disabled={aprobar.isPending || dia.rutas.length === 0 || (aprobadasDia.length > 0 && !cambioFrenteAprobado && !requiereRevision)}
                  onClick={async () => {
                    const faltan = dia.sinAsignar.length;
                    // #74 · no aprobar a ciegas una jornada larga: se nombra antes de confirmar
                    const largas = dia.rutas.filter((r) => r.avisos.some((a) => a.startsWith("Jornada")));
                    const incompletos = faltaFlota(dia.rutas.map((r) => r.vehiculo.id));
                    if (
                      await confirmar({
                        title: aprobadasDia.length > 0 ? "¿Reemplazar el plan aprobado de este día?" : "¿Aprobar el plan de este día?",
                        description: `${dia.rutas.length} ${dia.rutas.length === 1 ? "ruta" : "rutas"}${faltan ? ` · ${faltan} ${faltan === 1 ? "tramo queda" : "tramos quedan"} sin camión` : ""}. Los tramos pasan a programados con su camión.${largas.length ? ` Ojo: ${largas.map((r) => `${r.vehiculo.nombre} con jornada de ${formatNumero(r.jornadaHoras)} h`).join(", ")}, más de lo permitido.` : ""}${incompletos.length ? ` Atención: ${incompletos.join("; ")}. Sin conductor nadie ve la ruta en su celular; complétalo en Vehículos.` : ""}`,
                        confirmText: aprobadasDia.length > 0 ? "Reemplazar" : "Aprobar",
                      })
                    )
                      aprobar.mutate();
                  }}
                >
                  {aprobar.isPending ? "Aprobando…" : aprobadasDia.length > 0 ? "Reemplazar plan aprobado" : "Aprobar plan del día"}
                </Button>
              )}
            </div>
            {puedeAprobar && !diaEnRuta && faltaFlota(dia.rutas.map((r) => r.vehiculo.id)).length > 0 && (
              <p className="text-[12.5px] text-warning">
                {faltaFlota(dia.rutas.map((r) => r.vehiculo.id)).join(" · ")}. Complétalo en Vehículos antes de aprobar.
              </p>
            )}
            {/* F3.1.7 · vehículos de apoyo del plan aprobado */}
            <ApoyoContratacion rutas={aprobadasDia} puedeRegistrar={hasAnyRole(roles, ["admin", "logistica", "finanzas"])} semana={lunes} />
            {cambios.length > 0 && (
              <div className="border-l-2 border-warning py-1 pl-3 text-[13px]">
                <p className="mb-1 font-medium text-foreground">Cambios frente al plan aprobado</p>
                <ul className="space-y-0.5">
                  {cambios.map((c, i) => (
                    <li key={i} className="flex flex-wrap gap-x-2">
                      <span className={c.tipo === "sin_camion" ? "font-medium text-destructive" : "font-medium"}>{NOMBRE_CAMBIO[c.tipo]}:</span>
                      <span>{c.evento} · {c.lugar}</span>
                      <span className="text-muted-foreground">{c.detalle}</span>
                    </li>
                  ))}
                </ul>
                {puedeAprobar && <p className="mt-1 text-xs text-muted-foreground">Si está bien, reemplaza el plan aprobado para que los conductores vean el nuevo.</p>}
              </div>
            )}
            {dia.sinAsignar.length > 0 && (
              <ul className="space-y-1 border-l-2 border-destructive py-1 pl-3 text-[13px]">
                {dia.sinAsignar.map((s) => (
                  <li key={s.trabajo.id} className="flex flex-wrap gap-x-2">
                    <span className="font-medium text-destructive">No cabe:</span>
                    {s.trabajo.evento} · {TIPO_TRAMO[s.trabajo.tipo as TipoTramo]} a {s.trabajo.destinoNombre} ·
                    <span className="text-muted-foreground">{formatVentana(new Date(s.trabajo.ventanaIni).toISOString(), new Date(s.trabajo.ventanaFin).toISOString())}</span>
                    <span>— {s.motivo}</span>
                    {selectorCamion(s.trabajo.id)}
                  </li>
                ))}
              </ul>
            )}
            {/* Mapa abierto (OpenStreetMap) con el trazado por calles que da el servidor. */}
            <MapaRutas dia={dia} />
            <LineaTiempo dia={dia} />
            <div className="grid gap-x-10 border-t border-border md:grid-cols-2">
              {dia.rutas.map((r) => (
                <div key={r.vehiculo.id} className="border-b border-border py-4 text-[13px]">
                  <div className="mb-1.5 flex items-center justify-between gap-2">
                    <span className="flex items-center gap-1.5 text-[14px] font-medium text-foreground">
                      <Route className="h-3.5 w-3.5 text-muted-foreground" /> {r.vehiculo.nombre}
                      {r.vehiculo.apoyo && <EstadoPunto tono="warning">apoyo</EstadoPunto>}
                    </span>
                    <span className="tabular-nums text-muted-foreground">{formatNumero(r.km)} km · {formatCOP(r.costo)}</span>
                  </div>
                  <ol className="space-y-0.5">
                    {r.paradas.map((s, i) => (
                      <li key={i} className="flex flex-wrap gap-x-2 gap-y-1.5 sm:flex-nowrap">
                        <span className="min-w-[3rem] shrink-0 tabular-nums text-muted-foreground">{horaEnJornada(s.llegada, dia.fecha)}</span>
                        <span className="min-w-0 flex-1">
                          {s.tipo === "cargue" && r.paradas.some((x) => x.trabajoId === s.trabajoId && x.tipo === "recogida") ? "Recoge en" : ETIQUETA_PARADA[s.tipo] ?? s.tipo} {s.lugar}
                          {s.evento && s.tipo !== "cargue" ? <span className="text-muted-foreground"> · {s.evento}</span> : null}
                        </span>
                        {s.tipo !== "cargue" && s.tipo !== "regreso" && puedeAprobar && !diaEnRuta && s.trabajoId && (
                          <span className="flex shrink-0">
                            <Button variant="ghost" size="icon" className="h-11 w-11 sm:h-7 sm:w-7" aria-label="Subir parada" onClick={() => moverParada(r, s.trabajoId!, -1)}>
                              <ArrowUp className="h-3.5 w-3.5" />
                            </Button>
                            <Button variant="ghost" size="icon" className="h-11 w-11 sm:h-7 sm:w-7" aria-label="Bajar parada" onClick={() => moverParada(r, s.trabajoId!, 1)}>
                              <ArrowDown className="h-3.5 w-3.5" />
                            </Button>
                          </span>
                        )}
                        {s.tipo !== "cargue" && s.tipo !== "regreso" && selectorCamion(s.trabajoId)}
                      </li>
                    ))}
                  </ol>
                  <p className="mt-1 text-xs text-muted-foreground">Sale {horaEnJornada(r.salidaBase, dia.fecha)} · jornada {formatNumero(r.jornadaHoras)} h</p>
                  {r.avisos.map((a) => <p key={a} className="mt-0.5 flex items-center gap-1 text-xs text-warning"><AlertTriangle className="h-3 w-3" /> {a}</p>)}
                </div>
              ))}
            </div>
            {p && (
              <p className="text-xs text-muted-foreground">
                Tiempos: {p.tiempos.cache} de la caché, {p.tiempos.google} consultados a Google
                {p.tiempos.estimados > 0 ? `, ${p.tiempos.estimados} estimados por distancia (pueden variar)` : ""}.
              </p>
            )}
          </div>
        )}
      </section>

      {/* Tramos de la semana */}
      <section className="space-y-3">
        <h2 className="text-[15px] font-semibold text-foreground">Tramos de la semana</h2>
        {tramos.isLoading ? (
          <p className="text-sm italic text-muted-foreground">Cargando…</p>
        ) : (tramos.data ?? []).length === 0 ? (
          <p className="text-sm text-muted-foreground">No hay tramos esta semana.</p>
        ) : (
          <>
          {/* Celular: filas apiladas */}
          <ul className="border-t border-border md:hidden">
            {(tramos.data ?? []).map((t) => (
              <li key={t.tramo_id} className={cn("space-y-0.5 border-b border-border px-1 py-3 text-[13px]", t.estado === "cancelado" && "opacity-50")}>
                <div className="flex items-start justify-between gap-3">
                  <Link className="min-w-0 font-medium text-foreground hover:underline" to={`/eventos/${t.evento_id}`}>{t.evento}</Link>
                  <EstadoPunto tono={TONO_ESTADO[t.estado] ?? "muted"}>{NOMBRE_ESTADO[t.estado]?.replace(/s$/, "") ?? t.estado}</EstadoPunto>
                </div>
                <p className="text-muted-foreground">{TIPO_TRAMO[t.tipo as TipoTramo] ?? t.tipo} · {t.origen} → {t.destino}</p>
                <p className="tabular-nums text-muted-foreground">{formatVentana(t.ventana_inicio, t.ventana_fin)} · {formatNumero(t.volumen_m3)} m³ · {t.viajes} v</p>
                {!t.con_ubicacion && <p className="text-[12px] text-warning">Lugar sin ubicación en el mapa</p>}
              </li>
            ))}
          </ul>
          <div className="hidden md:block">
            <table className="w-full text-[13px]">
              <thead>
                <tr className="border-b border-border text-left text-[12px] text-muted-foreground">
                  <th className="px-2 py-2 font-medium">Ventana</th>
                  <th className="px-2 py-2 font-medium">Evento</th>
                  <th className="px-2 py-2 font-medium">Tramo</th>
                  <th className="px-2 py-2 text-right font-medium">Volumen</th>
                  <th className="px-2 py-2 font-medium">Estado</th>
                </tr>
              </thead>
              <tbody>
                {(tramos.data ?? []).map((t) => (
                  <tr key={t.tramo_id} className={`border-b border-border transition-colors hover:bg-muted/40 ${t.estado === "cancelado" ? "opacity-50" : ""}`}>
                    <td className="whitespace-nowrap px-2 py-2.5 tabular-nums">{formatVentana(t.ventana_inicio, t.ventana_fin)}</td>
                    <td className="px-2 py-2.5"><Link className="hover:underline" to={`/eventos/${t.evento_id}`}>{t.evento}</Link></td>
                    <td className="px-2 py-2.5">
                      {TIPO_TRAMO[t.tipo as TipoTramo] ?? t.tipo}
                      <span className="block text-xs text-muted-foreground">{t.origen} → {t.destino}</span>
                      {!t.con_ubicacion && <span className="block text-xs text-warning">Lugar sin ubicación en el mapa</span>}
                    </td>
                    <td className="px-2 py-2.5 text-right tabular-nums">{formatNumero(t.volumen_m3)} m³ · {t.viajes} v</td>
                    <td className="px-2 py-2.5"><EstadoPunto tono={TONO_ESTADO[t.estado] ?? "muted"}>{NOMBRE_ESTADO[t.estado]?.replace(/s$/, "") ?? t.estado}</EstadoPunto></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          </>
        )}
      </section>
      <TrasladosSemana desde={lunes} hasta={domingo} />
      {/* F3.2.2 · tiempos reales que marcan los conductores */}
      <TiemposReales desde={lunes} hasta={domingo} />
    </div>
  );
}

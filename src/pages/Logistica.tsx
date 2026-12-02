import { useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { AlertTriangle, CalendarRange, CheckCircle2, ChevronLeft, ChevronRight, Route } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { PageHeader, KPI } from "@/components/Layout/PageHeader";
import { MapaRutas } from "@/components/Logistica/MapaRutas";
import { MapaRutasGoogle } from "@/components/Logistica/MapaRutasGoogle";
import { LLAVE_MAPA_NAVEGADOR } from "@/lib/mapaNavegador";
import { LineaTiempo } from "@/components/Logistica/LineaTiempo";
import { ApoyoContratacion } from "@/components/Logistica/ApoyoContratacion";
import { TiemposReales } from "@/components/Logistica/TiemposReales";
import { formatCOP, formatFecha, formatFechaLarga, formatNumero } from "@/lib/formato";
import { mensajeError } from "@/lib/errores";
import { horaColombia, hoyColombia, lunesDe, sumarDias } from "@/lib/semana";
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
  const { roles } = useAuth();
  const puedeAprobar = hasAnyRole(roles, ["admin", "logistica"]);
  const qc = useQueryClient();
  const aprobadas = useQuery({ queryKey: ["rutas-aprobadas", lunes], queryFn: () => rutasAprobadas(lunes, domingo) });

  const tramos = useQuery({ queryKey: ["tablero-tramos", lunes], queryFn: () => tableroTramos(lunes, domingo) });
  const plan = useMutation({
    mutationFn: () => planearSemana(lunes, domingo),
    onSuccess: (p) => setDiaSel((d) => (d && p.dias.some((x) => x.fecha === d) ? d : p.dias[0]?.fecha ?? null)),
    onError: (e) => toast.error("No se pudo planear la semana", { description: mensajeError(e) }),
  });
  const { mutate: planearAhora } = plan;
  useEffect(() => {
    setForzados({});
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
    if (!base || Object.keys(forzados).length === 0) return base;
    return { ...base, dias: replanear(base.entradas, forzados) };
  }, [plan.data, forzados]);
  const dia = p?.dias.find((d) => d.fecha === diaSel) ?? null;
  const aprobadasDia = (aprobadas.data ?? []).filter((r) => r.fecha === diaSel);
  const firmaAprobada = firmaPlanDia(aprobadasDia.map((r) => ({ vehiculo: r.vehiculo_nombre, paradas: r.paradas.map((x) => ({ tipo: x.tipo, tramo: x.tramo_id })) })));
  const firmaActual = dia ? firmaPlanDia(dia.rutas.map((r) => ({ vehiculo: r.vehiculo.nombre, paradas: r.paradas.map((x) => ({ tipo: x.tipo, tramo: tramoDeTrabajo(x.trabajoId) })) }))) : "";
  const cambioFrenteAprobado = aprobadasDia.length > 0 && firmaAprobada !== firmaActual;
  const requiereRevision = aprobadasDia.some((r) => r.requiere_revision);
  // F3.1.5 · qué cambió frente al plan aprobado (para que Julio decida si reaprueba).
  const cambios = useMemo(() => {
    if (!dia || aprobadasDia.length === 0) return [];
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
  }, [dia, aprobadasDia]);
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
    puedeAprobar && trabajoId ? (
      <Select value={forzados[trabajoId] ?? "auto"} onValueChange={(v) => mover(trabajoId, v)}>
        <SelectTrigger className="h-6 w-36 text-[11px]" aria-label="Camión para esta parada"><SelectValue /></SelectTrigger>
        <SelectContent>
          <SelectItem value="auto">Camión: automático</SelectItem>
          {vehiculosDia.map((v) => <SelectItem key={v.id} value={v.id}>{v.nombre}</SelectItem>)}
        </SelectContent>
      </Select>
    ) : null;
  const noCaben = p?.dias.reduce((s, d) => s + d.sinAsignar.length, 0) ?? 0;
  const conApoyo = p?.dias.reduce((s, d) => s + d.rutas.filter((r) => r.vehiculo.apoyo).length, 0) ?? 0;
  const costoSemana = p?.dias.reduce((s, d) => s + d.rutas.reduce((a, r) => a + r.costo, 0), 0) ?? 0;

  return (
    <div className="space-y-8">
      <PageHeader kicker="Operación" title="Logística de la semana" description="Tramos de todos los eventos y el plan de los camiones, día por día." />

      <div className="flex flex-wrap items-center gap-2">
        <Button variant="outline" size="icon" aria-label="Semana anterior" onClick={() => setLunes(sumarDias(lunes, -7))}><ChevronLeft className="h-4 w-4" /></Button>
        <span className="min-w-56 text-center text-sm font-medium">{formatFecha(lunes)} – {formatFecha(domingo)}</span>
        <Button variant="outline" size="icon" aria-label="Semana siguiente" onClick={() => setLunes(sumarDias(lunes, 7))}><ChevronRight className="h-4 w-4" /></Button>
        <Button variant="ghost" size="sm" onClick={() => setLunes(lunesDe(hoyColombia()))}>Esta semana</Button>
        <Button size="sm" className="ml-auto" disabled={plan.isPending} onClick={() => { setForzados({}); plan.mutate(); }}>
          <CalendarRange className="mr-2 h-4 w-4" /> {plan.isPending ? "Planeando…" : "Volver a planear"}
        </Button>
      </div>

      <div className="grid grid-cols-2 gap-x-8 gap-y-6 border-y border-border py-6 md:grid-cols-6">
        {ESTADOS.map((e) => <KPI key={e} kicker={NOMBRE_ESTADO[e]} value={conteo[e]} tone={e === "pendiente" ? "primary" : "neutral"} />)}
        <KPI kicker="No caben" value={noCaben} tone={noCaben > 0 ? "warning" : "neutral"} hint={conApoyo ? `${conApoyo} con apoyo` : undefined} />
        <KPI kicker="Costo del plan" value={formatCOP(costoSemana)} />
      </div>

      {diasPorRevisar.length > 0 && (
        <div className="flex gap-2 rounded-md border border-warning/40 bg-warning/5 p-3 text-[13px]">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-warning" />
          <div className="space-y-0.5">
            <p className="font-medium">Planes aprobados que cambiaron y hay que revisar:</p>
            {diasPorRevisar.map((r) => (
              <p key={r.fecha}>
                <button type="button" className="capitalize underline" onClick={() => setDiaSel(r.fecha)}>{formatFechaLarga(r.fecha)}</button>
                {r.motivo_revision ? ` · ${r.motivo_revision}` : ""}
              </p>
            ))}
          </div>
        </div>
      )}

      {p && (p.sinDatos.length > 0 || p.vehiculosSinBase.length > 0) && (
        <div className="flex gap-2 rounded-md border border-warning/40 bg-warning/5 p-3 text-[13px]">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-warning" />
          <div className="space-y-0.5">
            {p.sinDatos.length > 0 && <p>No se pueden planear: {p.sinDatos.map((s) => `${s.evento} (${s.motivo.toLowerCase()})`).join(", ")}.</p>}
            {p.vehiculosSinBase.length > 0 && <p>Camiones sin base con ubicación (no se usan): {p.vehiculosSinBase.join(", ")}.</p>}
          </div>
        </div>
      )}

      {/* Plan por día */}
      <section className="space-y-4">
        <div className="flex flex-wrap gap-2">
          {(p?.dias ?? []).map((d) => {
            const faltan = d.sinAsignar.length;
            return (
              <Button key={d.fecha} size="sm" variant={d.fecha === diaSel ? "default" : "outline"} onClick={() => setDiaSel(d.fecha)} className="capitalize">
                {formatFechaLarga(d.fecha).split(",")[0]} {d.fecha.slice(8)}
                {faltan > 0 && <Badge variant="destructive" className="ml-1.5 h-5 px-1.5">{faltan}</Badge>}
                {diasPorRevisar.some((r) => r.fecha === d.fecha) && <Badge variant="outline" className="ml-1.5 h-5 border-warning px-1.5 text-warning">Revisar</Badge>}
              </Button>
            );
          })}
          {p && p.dias.length === 0 && <p className="text-sm text-muted-foreground">No hay tramos de camión esta semana.</p>}
          {plan.isPending && !p && <p className="text-sm italic text-muted-foreground">Planeando la semana…</p>}
        </div>

        {dia && (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-md border border-border p-3 text-[13px]">
              <div className="space-y-0.5">
                {aprobadasDia.length > 0 ? (
                  <p className="flex items-center gap-1.5">
                    <CheckCircle2 className="h-4 w-4 text-primary" />
                    Plan aprobado {aprobadasDia[0].aprobada_por ? `por ${aprobadasDia[0].aprobada_por} ` : ""}el {formatFechaLarga(aprobadasDia[0].aprobada_at.slice(0, 10))} a las{" "}
                    {horaColombia(Date.parse(aprobadasDia[0].aprobada_at))}
                  </p>
                ) : (
                  <p className="text-muted-foreground">Este día todavía no tiene plan aprobado.</p>
                )}
                {requiereRevision && aprobadasDia[0].motivo_revision && (
                  <p className="text-warning">Cambió después de aprobar: {aprobadasDia[0].motivo_revision}</p>
                )}
                {cambioFrenteAprobado && cambios.length === 0 && <p className="text-warning">El plan de abajo es distinto al aprobado.</p>}
                {Object.keys(forzados).length > 0 && (
                  <p className="text-muted-foreground">
                    {Object.keys(forzados).length} {Object.keys(forzados).length === 1 ? "parada movida" : "paradas movidas"} a mano ·{" "}
                    <button type="button" className="underline" onClick={() => setForzados({})}>deshacer</button>
                  </p>
                )}
              </div>
              {puedeAprobar && (
                <Button
                  size="sm"
                  disabled={aprobar.isPending || dia.rutas.length === 0 || (aprobadasDia.length > 0 && !cambioFrenteAprobado && !requiereRevision)}
                  onClick={async () => {
                    const faltan = dia.sinAsignar.length;
                    if (
                      await confirmar({
                        title: aprobadasDia.length > 0 ? "¿Reemplazar el plan aprobado de este día?" : "¿Aprobar el plan de este día?",
                        description: `${dia.rutas.length} ${dia.rutas.length === 1 ? "ruta" : "rutas"}${faltan ? ` · ${faltan} ${faltan === 1 ? "tramo queda" : "tramos quedan"} sin camión` : ""}. Los tramos pasan a programados con su camión.`,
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
            {/* F3.1.7 · vehículos de apoyo del plan aprobado */}
            <ApoyoContratacion rutas={aprobadasDia} puedeRegistrar={hasAnyRole(roles, ["admin", "logistica", "finanzas"])} semana={lunes} />
            {cambios.length > 0 && (
              <div className="rounded-md border border-warning/40 p-3 text-[13px]">
                <p className="mb-1 font-medium">Cambios frente al plan aprobado</p>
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
              <ul className="space-y-1 rounded-md border border-destructive/40 bg-destructive/5 p-3 text-[13px]">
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
            {/* Google Maps cuando hay llave del navegador; si no, el mapa abierto de respaldo. */}
            {LLAVE_MAPA_NAVEGADOR ? <MapaRutasGoogle dia={dia} /> : <MapaRutas dia={dia} />}
            <LineaTiempo dia={dia} />
            <div className="grid gap-3 md:grid-cols-2">
              {dia.rutas.map((r) => (
                <div key={r.vehiculo.id} className={`rounded-md border p-3 text-[13px] ${r.vehiculo.apoyo ? "border-warning/50" : "border-border"}`}>
                  <div className="mb-1 flex items-center justify-between gap-2">
                    <span className="flex items-center gap-1.5 font-medium"><Route className="h-3.5 w-3.5 text-primary" /> {r.vehiculo.nombre}</span>
                    <span className="text-muted-foreground">{formatNumero(r.km)} km · {formatCOP(r.costo)}</span>
                  </div>
                  <ol className="space-y-0.5">
                    {r.paradas.map((s, i) => (
                      <li key={i} className="flex gap-2">
                        <span className="w-12 shrink-0 tabular-nums text-muted-foreground">{horaColombia(s.llegada)}</span>
                        <span className="flex-1">
                          {s.tipo === "cargue" && r.paradas.some((x) => x.trabajoId === s.trabajoId && x.tipo === "recogida") ? "Recoge en" : ETIQUETA_PARADA[s.tipo] ?? s.tipo} {s.lugar}
                          {s.evento && s.tipo !== "cargue" ? <span className="text-muted-foreground"> · {s.evento}</span> : null}
                        </span>
                        {s.tipo !== "cargue" && s.tipo !== "regreso" && selectorCamion(s.trabajoId)}
                      </li>
                    ))}
                  </ol>
                  <p className="mt-1 text-xs text-muted-foreground">Sale {horaColombia(r.salidaBase)} · jornada {formatNumero(r.jornadaHoras)} h</p>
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
        <h2 className="kicker">Tramos de la semana</h2>
        {tramos.isLoading ? (
          <p className="text-sm italic text-muted-foreground">Cargando…</p>
        ) : (tramos.data ?? []).length === 0 ? (
          <p className="text-sm text-muted-foreground">No hay tramos esta semana.</p>
        ) : (
          <div className="overflow-x-auto rounded-md border border-border">
            <table className="w-full text-[13px]">
              <thead>
                <tr className="border-b border-border text-left text-[10px] uppercase tracking-[0.16em] text-muted-foreground">
                  <th className="px-3 py-2">Ventana</th>
                  <th className="px-3 py-2">Evento</th>
                  <th className="px-3 py-2">Tramo</th>
                  <th className="px-3 py-2 text-right">Volumen</th>
                  <th className="px-3 py-2">Estado</th>
                </tr>
              </thead>
              <tbody>
                {(tramos.data ?? []).map((t) => (
                  <tr key={t.tramo_id} className={`border-b border-border last:border-0 ${t.estado === "cancelado" ? "opacity-50" : ""}`}>
                    <td className="px-3 py-2 whitespace-nowrap">{formatVentana(t.ventana_inicio, t.ventana_fin)}</td>
                    <td className="px-3 py-2"><Link className="hover:underline" to={`/eventos/${t.evento_id}`}>{t.evento}</Link></td>
                    <td className="px-3 py-2">
                      {TIPO_TRAMO[t.tipo as TipoTramo] ?? t.tipo}
                      <span className="block text-xs text-muted-foreground">{t.origen} → {t.destino}</span>
                      {!t.con_ubicacion && <span className="block text-xs text-warning">Lugar sin ubicación en el mapa</span>}
                    </td>
                    <td className="px-3 py-2 text-right tabular-nums">{formatNumero(t.volumen_m3)} m³ · {t.viajes} v</td>
                    <td className="px-3 py-2"><Badge variant="outline">{NOMBRE_ESTADO[t.estado]?.replace(/s$/, "") ?? t.estado}</Badge></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
      {/* F3.2.2 · tiempos reales que marcan los conductores */}
      <TiemposReales desde={lunes} hasta={domingo} />
    </div>
  );
}

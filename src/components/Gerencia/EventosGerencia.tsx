import { useMemo, useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { Check, ChevronRight, Search, TriangleAlert, X } from "lucide-react";
import { format, parseISO } from "date-fns";
import { es } from "date-fns/locale";
import { Bar, BarChart, CartesianGrid, Cell, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { EstadoError } from "@/components/EstadoError";
import { Bloque, Pastilla, Tile } from "@/components/Gerencia/piezas";
import { EJE, REJILLA, UNA, corto } from "@/components/Gerencia/escala";
import { PERIODO_LABEL, esPeriodo, rango, type Periodo } from "@/components/Gerencia/periodo";
import { eventosGerencia, type EventoGerencia } from "@/integrations/supabase/apiGerenciaFinanciera";
import { ESTADO_EVENTO_LABEL, ESTADO_EVENTO_TONO } from "@/lib/estadosEvento";
import { MARGEN_BAJO, conteoSenales, leerSenales, pctTexto } from "@/lib/senalesEvento";
import { formatCOP, formatFecha, formatNumero } from "@/lib/formato";
import { cn } from "@/lib/utils";

type Filtro = "todos" | "cerrados" | "por_venir" | "con_alertas";
type Orden = "fecha" | "margen" | "ventas";
const CERRADOS = new Set(["cerrado_operativo", "facturado", "pagado"]);
const PERIODOS_EVENTOS: Periodo[] = ["amplio", "proximos", "mes", "trimestre", "anio", "12m"];

/**
 * Gerencia · Eventos: cada evento con lo que vendió, lo que costó, el margen y cómo salió.
 * Un clic abre la ficha (`/gerencia/eventos/:id`). Periodo y filtros viven en la URL para volver igual.
 */
export function EventosGerencia() {
  const [sp, setSp] = useSearchParams();
  const navigate = useNavigate();
  const periodo: Periodo = esPeriodo(sp.get("periodo")) ? (sp.get("periodo") as Periodo) : "amplio";
  const filtro = (sp.get("filtro") as Filtro) || "todos";
  const orden = (sp.get("orden") as Orden) || "fecha";
  const [buscar, setBuscar] = useState("");
  const { desde, hasta } = rango(periodo);
  const q = useQuery({ queryKey: ["eventos-gerencia", desde, hasta], queryFn: () => eventosGerencia(desde, hasta) });
  const hoy = format(new Date(), "yyyy-MM-dd");

  const poner = (k: string, v: string) => {
    const n = new URLSearchParams(sp);
    n.set(k, v);
    setSp(n, { replace: true });
  };

  const filas = useMemo(() => {
    const t = buscar.trim().toLowerCase();
    const l = (q.data ?? [])
      .map((e) => ({ e, senales: leerSenales(e.rentabilidad, e.senales) }))
      .map((x) => ({ ...x, conteo: conteoSenales(x.senales) }))
      .filter(({ e, conteo }) => {
        if (t && ![e.nombre, e.cliente, e.tipo, e.comercial].some((v) => v?.toLowerCase().includes(t))) return false;
        if (filtro === "cerrados") return CERRADOS.has(e.estado);
        if (filtro === "por_venir") return e.fecha >= hoy;
        if (filtro === "con_alertas") return conteo.mal > 0;
        return true;
      });
    const pct = (e: EventoGerencia) => e.rentabilidad.margen_pct ?? -Infinity;
    if (orden === "margen") l.sort((a, b) => pct(a.e) - pct(b.e));
    else if (orden === "ventas") l.sort((a, b) => b.e.rentabilidad.ventas - a.e.rentabilidad.ventas);
    return l;
  }, [q.data, buscar, filtro, orden, hoy]);

  const tot = useMemo(() => {
    const ventas = filas.reduce((a, f) => a + Number(f.e.rentabilidad.ventas), 0);
    const margen = filas.reduce((a, f) => a + Number(f.e.rentabilidad.margen), 0);
    const saldo = filas.reduce((a, f) => a + Number(f.e.senales.por_cobrar ?? 0), 0);
    return {
      ventas, margen, saldo,
      pct: ventas > 0 ? Math.round((margen / ventas) * 1000) / 10 : null,
      malos: filas.filter((f) => f.conteo.mal > 0).length,
      faltantes: filas.filter((f) => f.e.rentabilidad.costos_faltantes > 0).length,
      invitados: filas.reduce((a, f) => a + Number(f.e.invitados ?? 0), 0),
    };
  }, [filas]);

  const grafica = useMemo(
    () => [...filas].sort((a, b) => a.e.fecha.localeCompare(b.e.fecha)).map(({ e }) => ({ id: e.id, nombre: e.nombre, fecha: e.fecha, pct: e.rentabilidad.margen_pct ?? 0, ventas: e.rentabilidad.ventas })),
    [filas]
  );

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center gap-2">
        <Select value={periodo} onValueChange={(v) => poner("periodo", v)}>
          <SelectTrigger className="h-9 w-64"><SelectValue /></SelectTrigger>
          <SelectContent>
            {PERIODOS_EVENTOS.map((p) => <SelectItem key={p} value={p}>{PERIODO_LABEL[p]}</SelectItem>)}
          </SelectContent>
        </Select>
        <ToggleGroup type="single" value={filtro} onValueChange={(v) => v && poner("filtro", v)} className="rounded-md border border-border p-0.5">
          <ToggleGroupItem value="todos" className="h-8 px-3 text-[12.5px]">Todos</ToggleGroupItem>
          <ToggleGroupItem value="cerrados" className="h-8 px-3 text-[12.5px]">Cerrados</ToggleGroupItem>
          <ToggleGroupItem value="por_venir" className="h-8 px-3 text-[12.5px]">Por venir</ToggleGroupItem>
          <ToggleGroupItem value="con_alertas" className="h-8 px-3 text-[12.5px]">Con alertas</ToggleGroupItem>
        </ToggleGroup>
        <div className="relative ml-auto">
          <Search className="pointer-events-none absolute left-2.5 top-2.5 h-4 w-4 text-muted-foreground" />
          <Input value={buscar} onChange={(e) => setBuscar(e.target.value)} placeholder="Evento, cliente, comercial…" className="h-9 w-64 pl-8" />
        </div>
      </div>

      {q.error ? (
        <EstadoError error={q.error} onRetry={() => q.refetch()} />
      ) : q.isLoading ? (
        <p className="py-10 text-center text-sm text-muted-foreground">Cargando…</p>
      ) : (
        <>
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-5">
            <Tile titulo="Eventos" valor={String(filas.length)} detalle={`${tot.invitados.toLocaleString("es-CO")} invitados`} />
            <Tile titulo="Ventas" valor={formatCOP(tot.ventas)} detalle={filas.length ? `${formatCOP(tot.ventas / filas.length)} por evento` : undefined} />
            <Tile titulo="Margen" valor={pctTexto(tot.pct)} detalle={formatCOP(tot.margen)} alerta={tot.pct != null && tot.pct < MARGEN_BAJO} />
            <Tile titulo="Por cobrar de estos eventos" valor={formatCOP(tot.saldo)} />
            <Tile
              titulo="Eventos con alertas"
              valor={String(tot.malos)}
              detalle={tot.faltantes ? `${tot.faltantes} con costos por registrar` : "Todos con costos completos"}
              alerta={tot.malos > 0}
            />
          </div>

          {grafica.length > 0 && (
            <Bloque titulo="Margen por evento" detalle={`En orden de fecha. La línea marca el ${MARGEN_BAJO} %; un clic en la barra abre la ficha.`}>
              <div className="h-52" role="img" aria-label="Margen por evento">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={grafica} margin={{ top: 8, right: 8, left: 4, bottom: 0 }} barCategoryGap={2}>
                    <CartesianGrid stroke={REJILLA} vertical={false} />
                    <XAxis dataKey="fecha" tick={EJE} tickLine={false} axisLine={false} tickFormatter={(v) => format(parseISO(v), "d MMM", { locale: es })} minTickGap={16} />
                    <YAxis tick={EJE} tickLine={false} axisLine={false} width={40} tickFormatter={(v) => `${formatNumero(v)} %`} />
                    <ReferenceLine y={MARGEN_BAJO} stroke="hsl(var(--destructive))" strokeDasharray="4 4" />
                    <Tooltip
                      cursor={{ fill: "hsl(var(--muted))" }}
                      content={({ active, payload }) =>
                        active && payload?.length ? (
                          <div className="max-w-64 rounded-md border border-border bg-popover px-3 py-2 text-[12px] shadow-sm tabular-nums">
                            <p className="font-medium">{String(payload[0].payload.nombre)}</p>
                            <p className="text-muted-foreground">{formatFecha(String(payload[0].payload.fecha))}</p>
                            <p>Ventas {formatCOP(Number(payload[0].payload.ventas))} · margen {pctTexto(Number(payload[0].payload.pct))}</p>
                          </div>
                        ) : null
                      }
                    />
                    <Bar dataKey="pct" radius={[4, 4, 0, 0]} maxBarSize={28} className="cursor-pointer"
                      onClick={(d: { id?: string }) => d?.id && navigate(`/gerencia/eventos/${d.id}?${sp.toString()}`)}>
                      {grafica.map((g) => <Cell key={g.id} fill={g.pct < MARGEN_BAJO ? "hsl(var(--destructive))" : UNA} />)}
                    </Bar>
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </Bloque>
          )}

          <section className="rounded-md border border-border bg-card">
            <div className="flex items-center justify-between gap-2 border-b border-border px-4 py-2.5">
              <p className="text-[13px] text-muted-foreground">{filas.length} {filas.length === 1 ? "evento" : "eventos"}</p>
              <Select value={orden} onValueChange={(v) => poner("orden", v)}>
                <SelectTrigger className="h-8 w-48 text-[12.5px]"><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="fecha">Más recientes primero</SelectItem>
                  <SelectItem value="margen">Menor margen primero</SelectItem>
                  <SelectItem value="ventas">Mayores ventas primero</SelectItem>
                </SelectContent>
              </Select>
            </div>
            {filas.length === 0 ? (
              <p className="px-4 py-10 text-center text-sm text-muted-foreground">No hay eventos con estos filtros.</p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-[13px]">
                  <thead className="text-[11.5px] text-muted-foreground">
                    <tr className="border-b border-border">
                      <th className="px-4 py-2 text-left font-medium">Fecha</th>
                      <th className="px-2 py-2 text-left font-medium">Evento</th>
                      <th className="px-2 py-2 text-left font-medium">Estado</th>
                      <th className="px-2 py-2 text-right font-medium">Ventas</th>
                      <th className="px-2 py-2 text-right font-medium">Costo</th>
                      <th className="px-2 py-2 text-left font-medium">Margen</th>
                      <th className="px-2 py-2 text-right font-medium">Por cobrar</th>
                      <th className="px-2 py-2 text-left font-medium">Cómo salió</th>
                      <th className="w-6" />
                    </tr>
                  </thead>
                  <tbody>
                    {filas.map(({ e, conteo }) => {
                      const pct = e.rentabilidad.margen_pct;
                      const to = `/gerencia/eventos/${e.id}?${sp.toString()}`;
                      return (
                        <tr key={e.id} className="group border-b border-border last:border-0 hover:bg-muted/40">
                          <td className="whitespace-nowrap px-4 py-2.5 tabular-nums text-muted-foreground">
                            <Link to={to} className="block">{formatFecha(e.fecha)}</Link>
                          </td>
                          <td className="max-w-72 px-2 py-2.5">
                            <Link to={to} className="block">
                              <span className="block truncate font-medium">{e.nombre}</span>
                              <span className="block truncate text-[12px] text-muted-foreground">
                                {[e.cliente, e.tipo, e.invitados ? `${e.invitados} inv.` : null, e.comercial].filter(Boolean).join(" · ")}
                              </span>
                            </Link>
                          </td>
                          <td className="px-2 py-2.5">
                            <span className={cn("whitespace-nowrap rounded-full border px-2 py-0.5 text-[11.5px]", ESTADO_EVENTO_TONO[e.estado])}>{ESTADO_EVENTO_LABEL[e.estado]}</span>
                          </td>
                          <td className="px-2 py-2.5 text-right tabular-nums">{formatCOP(e.rentabilidad.ventas)}</td>
                          <td className="px-2 py-2.5 text-right tabular-nums text-muted-foreground">{formatCOP(e.rentabilidad.costo)}</td>
                          <td className="px-2 py-2.5">
                            <div className="flex items-center gap-2">
                              <span className={cn("w-12 text-right tabular-nums", pct != null && pct < MARGEN_BAJO && "text-destructive")}>{pctTexto(pct)}</span>
                              <span className="hidden h-1.5 w-16 rounded-full bg-muted sm:block">
                                <span className="block h-1.5 rounded-full" style={{ width: `${Math.min(100, Math.max(0, pct ?? 0))}%`, background: pct != null && pct < MARGEN_BAJO ? "hsl(var(--destructive))" : UNA }} />
                              </span>
                              {e.rentabilidad.costos_faltantes > 0 && (
                                <TriangleAlert className="h-3.5 w-3.5 text-warning" aria-label="Faltan costos por registrar" />
                              )}
                            </div>
                          </td>
                          <td className={cn("px-2 py-2.5 text-right tabular-nums", e.senales.mora_max > 0 && "text-destructive")}>
                            {Number(e.senales.por_cobrar ?? 0) > 0.5 ? corto(Number(e.senales.por_cobrar)) : e.estado === "cancelado" ? "—" : "Pagado"}
                          </td>
                          <td className="px-2 py-2.5">
                            <div className="flex gap-1">
                              {conteo.bien > 0 && <Pastilla tono="bien"><Check className="h-3 w-3" />{conteo.bien}</Pastilla>}
                              {conteo.mal > 0 && <Pastilla tono="mal"><X className="h-3 w-3" />{conteo.mal}</Pastilla>}
                              {conteo.ojo > 0 && <Pastilla tono="ojo"><TriangleAlert className="h-3 w-3" />{conteo.ojo}</Pastilla>}
                            </div>
                          </td>
                          <td className="pr-3">
                            <Link to={to} aria-label={`Abrir ${e.nombre}`}><ChevronRight className="h-4 w-4 text-muted-foreground group-hover:text-foreground" /></Link>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        </>
      )}
    </div>
  );
}

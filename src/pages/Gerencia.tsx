import { useMemo, useState, type ReactNode } from "react";
import { Link } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { ArrowRight, TriangleAlert } from "lucide-react";
import { format, parseISO } from "date-fns";
import { es } from "date-fns/locale";
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Legend,
  Line,
  LineChart,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { PageHeader } from "@/components/Layout/PageHeader";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Button } from "@/components/ui/button";
import { EstadoError } from "@/components/EstadoError";
import TableroGerenciaPage from "@/pages/TableroGerencia";
import { flujoCaja, panoramaGerencia, type PanoramaGerencia } from "@/integrations/supabase/apiGerenciaFinanciera";
import { proyectarFlujo } from "@/lib/flujoCaja";
import { formatCOP, formatFecha } from "@/lib/formato";
import { TRAMOS, TRAMO_LABEL, type Tramo } from "@/types/cartera";
import { cn } from "@/lib/utils";

/**
 * Gerencia (`/gerencia`): el inicio del rol gerencia (y de admin y finanzas si entran). Todo lo
 * relevante en una pantalla, solo lectura: caja proyectada, ventas/cobros/gastos por mes, gastos por
 * categoría, cartera, pagos pendientes, eventos que vienen y margen. "La semana" es el tablero F3.4.
 *
 * Colores (validados con la guía de visualización contra la superficie #fdfcf6, todos pasan):
 * oliva, azul, pétalo, ocre en ese orden fijo. Una sola serie va en oliva. Las cifras van en tinta de texto.
 */
const SERIE = { vendido: "#6e6604", facturado: "#1a7fb8", cobrado: "#b2437e", gastado: "#a96d0c" } as const;
const UNA = "#6e6604";
const EJE = { fontSize: 11, fill: "hsl(var(--muted-foreground))" };
const REJILLA = "hsl(var(--border))";

/** $12,3 M · $850 mil: para ejes y etiquetas cortas. */
function corto(n: number): string {
  const a = Math.abs(n);
  const s = n < 0 ? "−" : "";
  if (a >= 1e9) return `${s}$${(a / 1e9).toLocaleString("es-CO", { maximumFractionDigits: 1 })} mil M`;
  if (a >= 1e6) return `${s}$${(a / 1e6).toLocaleString("es-CO", { maximumFractionDigits: 1 })} M`;
  if (a >= 1e3) return `${s}$${Math.round(a / 1e3).toLocaleString("es-CO")} mil`;
  return `${s}$${Math.round(a)}`;
}
const mesCorto = (iso: string) => format(parseISO(iso), "MMM yy", { locale: es });

function Tile({ titulo, valor, detalle, alerta, to }: { titulo: string; valor: string; detalle?: string; alerta?: boolean; to?: string }) {
  const cuerpo = (
    <div className="h-full rounded-md border border-border bg-card px-4 py-3 transition-colors hover:border-input">
      <p className="text-[12px] text-muted-foreground">{titulo}</p>
      <p className={cn("mt-1 font-serif text-[22px] leading-tight tabular-nums", alerta && "text-destructive")}>{valor}</p>
      {detalle && (
        <p className={cn("mt-0.5 flex items-center gap-1 text-[12px]", alerta ? "text-destructive" : "text-muted-foreground")}>
          {alerta && <TriangleAlert className="h-3.5 w-3.5 shrink-0" />}
          {detalle}
        </p>
      )}
    </div>
  );
  return to ? <Link to={to} className="block">{cuerpo}</Link> : cuerpo;
}

function Bloque({ titulo, detalle, to, children, accion }: { titulo: string; detalle?: string; to?: string; children: ReactNode; accion?: ReactNode }) {
  return (
    <section className="space-y-3 rounded-md border border-border bg-card p-4">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <h2 className="text-[15px] font-semibold">{titulo}</h2>
          {detalle && <p className="text-[12px] text-muted-foreground">{detalle}</p>}
        </div>
        <div className="flex items-center gap-1">
          {accion}
          {to && (
            <Button asChild size="sm" variant="ghost" className="h-7 text-[12px]">
              <Link to={to}>
                Ver detalle <ArrowRight className="ml-1 h-3.5 w-3.5" />
              </Link>
            </Button>
          )}
        </div>
      </div>
      {children}
    </section>
  );
}

function TooltipCOP({ active, payload, label, titulo }: { active?: boolean; payload?: { name: string; value: number; color: string }[]; label?: string; titulo?: (l: string) => string }) {
  if (!active || !payload?.length) return null;
  return (
    <div className="rounded-md border border-border bg-popover px-3 py-2 text-[12px] shadow-sm">
      <p className="mb-1 font-medium">{titulo ? titulo(String(label)) : label}</p>
      {payload.map((p) => (
        <p key={p.name} className="flex items-center gap-2 tabular-nums">
          <span className="inline-block h-2 w-2 rounded-full" style={{ background: p.color }} />
          <span className="text-muted-foreground">{p.name}</span>
          <span className="ml-auto pl-3">{formatCOP(p.value)}</span>
        </p>
      ))}
    </div>
  );
}

export default function GerenciaPage() {
  return (
    <div className="space-y-6">
      <PageHeader kicker="Gerencia" title="Cómo va la empresa" description="Caja, ventas, cobros, gastos, cartera y lo que hay que pagar, en una sola pantalla." />
      <Tabs defaultValue="resumen">
        <TabsList>
          <TabsTrigger value="resumen">Resumen</TabsTrigger>
          <TabsTrigger value="semana">La semana</TabsTrigger>
        </TabsList>
        <TabsContent value="resumen" className="mt-6">
          <Resumen />
        </TabsContent>
        <TabsContent value="semana" className="mt-6">
          <TableroGerenciaPage embebido />
        </TabsContent>
      </Tabs>
    </div>
  );
}

function Resumen() {
  const pan = useQuery({ queryKey: ["panorama-gerencia"], queryFn: () => panoramaGerencia(12) });
  const caja = useQuery({ queryKey: ["flujo-caja"], queryFn: flujoCaja });
  const flujo = useMemo(() => (caja.data ? proyectarFlujo(caja.data.movimientos, caja.data.saldoInicial, caja.data.hoy, 8, false) : null), [caja.data]);

  if (pan.error) return <EstadoError titulo="No se pudo cargar el resumen" error={pan.error} onRetry={() => pan.refetch()} />;
  if (pan.isLoading || !pan.data) return <p className="py-10 text-center text-sm text-muted-foreground">Cargando…</p>;
  const d = pan.data;
  const mesActual = d.meses.at(-1);
  const saldoMin = flujo ? Math.min(...flujo.semanas.map((s) => s.saldo)) : null;

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-5">
        <Tile
          titulo="Caja hoy"
          valor={caja.data ? formatCOP(caja.data.saldoInicial) : "…"}
          detalle={caja.data?.saldoFecha ? `Registrado el ${formatFecha(caja.data.saldoFecha)}` : "Finanzas no ha registrado el saldo"}
          to="/flujo-caja"
        />
        <Tile
          titulo="Saldo más bajo en 8 semanas"
          valor={saldoMin == null ? "…" : formatCOP(saldoMin)}
          detalle={saldoMin != null && saldoMin < 0 ? "La caja se queda corta" : "Con lo esperado y lo programado"}
          alerta={saldoMin != null && saldoMin < 0}
          to="/flujo-caja"
        />
        <Tile
          titulo="Cartera por cobrar"
          valor={formatCOP(d.cartera.total)}
          detalle={d.cartera.vencida > 0 ? `${formatCOP(d.cartera.vencida)} vencida` : "Nada vencido"}
          alerta={d.cartera.mas_de_30 > 0}
          to="/cartera"
        />
        <Tile
          titulo="Por pagar"
          valor={formatCOP(d.pagos.total)}
          detalle={d.pagos.vencido > 0 ? `${formatCOP(d.pagos.vencido)} vencido (${d.pagos.n_vencido})` : `${formatCOP(d.pagos.semana)} en 7 días`}
          alerta={d.pagos.vencido > 0}
          to="/cuentas-por-pagar"
        />
        <Tile
          titulo="Vendido este mes"
          valor={formatCOP(d.comercial.aceptadas_mes_monto)}
          detalle={`${d.comercial.aceptadas_mes} aceptadas · ${d.comercial.abiertas} abiertas por ${corto(d.comercial.abiertas_monto)}`}
          to="/cotizaciones"
        />
      </div>

      <div className="grid gap-4 xl:grid-cols-2">
        <Bloque titulo="Caja proyectada" detalle="Saldo al cierre de cada semana: cobros esperados menos pagos programados y nómina." to="/flujo-caja">
          {caja.error ? (
            <EstadoError error={caja.error} onRetry={() => caja.refetch()} />
          ) : !flujo ? (
            <p className="py-10 text-center text-sm text-muted-foreground">Cargando…</p>
          ) : (
            <div className="h-56" role="img" aria-label="Saldo de caja proyectado por semana">
              <ResponsiveContainer width="100%" height="100%">
                <LineChart data={flujo.semanas.map((s) => ({ semana: s.desde, Saldo: s.saldo, Cobros: s.cobros, Pagos: s.pagos }))} margin={{ top: 8, right: 12, left: 4, bottom: 0 }}>
                  <CartesianGrid stroke={REJILLA} vertical={false} />
                  <XAxis dataKey="semana" tick={EJE} tickLine={false} axisLine={false} tickFormatter={(v) => format(parseISO(v), "d MMM", { locale: es })} />
                  <YAxis tick={EJE} tickLine={false} axisLine={false} width={72} tickFormatter={corto} />
                  <ReferenceLine y={0} stroke="hsl(var(--destructive))" strokeDasharray="4 4" />
                  <Tooltip
                    content={({ active, payload, label }) =>
                      active && payload?.length ? (
                        <div className="rounded-md border border-border bg-popover px-3 py-2 text-[12px] shadow-sm tabular-nums">
                          <p className="mb-1 font-medium">Semana del {formatFecha(String(label))}</p>
                          <p>Entra {formatCOP(Number(payload[0].payload.Cobros))}</p>
                          <p>Sale {formatCOP(Number(payload[0].payload.Pagos))}</p>
                          <p className="font-medium">Saldo {formatCOP(Number(payload[0].payload.Saldo))}</p>
                        </div>
                      ) : null
                    }
                  />
                  <Line type="monotone" dataKey="Saldo" stroke={UNA} strokeWidth={2} dot={{ r: 4, strokeWidth: 2, fill: "hsl(var(--card))" }} activeDot={{ r: 5 }} />
                </LineChart>
              </ResponsiveContainer>
            </div>
          )}
        </Bloque>

        <VentasPorMes meses={d.meses} />
      </div>

      <div className="grid gap-4 xl:grid-cols-2">
        <GastosCategoria gastos={d.gastos_categoria} />
        <Cartera cartera={d.cartera} />
      </div>

      <div className="grid gap-4 xl:grid-cols-2">
        <Bloque titulo="Próximos pagos" detalle="Cuentas por pagar sin pagar, por fecha programada o de vencimiento." to="/cuentas-por-pagar">
          {d.pagos.proximos.length === 0 ? (
            <p className="text-[13px] text-muted-foreground">No hay cuentas por pagar pendientes.</p>
          ) : (
            <ul className="divide-y divide-border text-[13px]">
              {d.pagos.proximos.map((p, i) => {
                const vencida = p.vencimiento != null && p.vencimiento < d.hoy;
                return (
                  <li key={i} className="flex items-baseline gap-3 py-2">
                    <span className={cn("w-20 shrink-0 tabular-nums", vencida ? "text-destructive" : "text-muted-foreground")}>{p.fecha ? formatFecha(p.fecha) : "Sin fecha"}</span>
                    <span className="min-w-0 flex-1 truncate">
                      {p.proveedor}
                      <span className="text-muted-foreground">{p.categoria && ` · ${p.categoria}`}{vencida && " · vencida"}{p.programado && " · programada"}</span>
                    </span>
                    <span className="tabular-nums">{formatCOP(p.monto)}</span>
                  </li>
                );
              })}
            </ul>
          )}
          <p className="text-[12px] text-muted-foreground">
            Próximos 30 días: {formatCOP(d.pagos.mes)}. La nómina por pagar está en la caja proyectada.
          </p>
        </Bloque>

        <Bloque titulo="Eventos de los próximos 30 días" to="/eventos">
          {d.eventos.length === 0 ? (
            <p className="text-[13px] text-muted-foreground">No hay eventos en los próximos 30 días.</p>
          ) : (
            <ul className="divide-y divide-border text-[13px]">
              {d.eventos.map((e) => (
                <li key={e.id}>
                  <Link to={`/eventos/${e.id}`} className="flex items-baseline gap-3 py-2 hover:underline">
                    <span className="w-20 shrink-0 tabular-nums text-muted-foreground">{formatFecha(e.fecha)}</span>
                    <span className="min-w-0 flex-1 truncate">
                      {e.nombre}
                      <span className="text-muted-foreground">
                        {e.cliente && ` · ${e.cliente}`}
                        {e.invitados ? ` · ${e.invitados} invitados` : ""}
                      </span>
                    </span>
                    <span className="tabular-nums">{e.valor ? formatCOP(e.valor) : "—"}</span>
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </Bloque>
      </div>

      <Margen margen={d.margen} />
    </div>
  );
}

function VentasPorMes({ meses }: { meses: PanoramaGerencia["meses"] }) {
  const [tabla, setTabla] = useState(false);
  const datos = meses.map((m) => ({ mes: m.mes, Vendido: m.vendido, Facturado: m.facturado, Cobrado: m.cobrado, Gastado: m.gastado }));
  return (
    <Bloque
      titulo="Ventas, cobros y gastos por mes"
      detalle="Vendido: cotizaciones aceptadas. Facturado: facturas de venta. Cobrado: pagos recibidos (sin retenciones). Gastado: cuentas por pagar por fecha de factura."
      accion={
        <Button size="sm" variant="ghost" className="h-7 text-[12px]" onClick={() => setTabla(!tabla)} aria-pressed={tabla}>
          {tabla ? "Ver gráfica" : "Ver tabla"}
        </Button>
      }
    >
      {tabla ? (
        <div className="overflow-x-auto">
          <table className="w-full text-[12px] tabular-nums">
            <thead className="text-muted-foreground">
              <tr>
                <th className="py-1 text-left font-medium">Mes</th>
                {Object.keys(SERIE).map((k) => (
                  <th key={k} className="py-1 text-right font-medium capitalize">{k}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {meses.map((m) => (
                <tr key={m.mes} className="border-t border-border">
                  <td className="py-1 capitalize">{mesCorto(m.mes)}</td>
                  <td className="py-1 text-right">{formatCOP(m.vendido)}</td>
                  <td className="py-1 text-right">{formatCOP(m.facturado)}</td>
                  <td className="py-1 text-right">{formatCOP(m.cobrado)}</td>
                  <td className="py-1 text-right">{formatCOP(m.gastado)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <div className="h-64" role="img" aria-label="Vendido, facturado, cobrado y gastado por mes">
          <ResponsiveContainer width="100%" height="100%">
            <LineChart data={datos} margin={{ top: 8, right: 12, left: 4, bottom: 0 }}>
              <CartesianGrid stroke={REJILLA} vertical={false} />
              <XAxis dataKey="mes" tick={EJE} tickLine={false} axisLine={false} tickFormatter={mesCorto} />
              <YAxis tick={EJE} tickLine={false} axisLine={false} width={72} tickFormatter={corto} />
              <Tooltip content={<TooltipCOP titulo={(l) => format(parseISO(l), "MMMM yyyy", { locale: es })} />} />
              <Legend iconType="circle" iconSize={8} wrapperStyle={{ fontSize: 12, color: "hsl(var(--foreground))" }} />
              <Line type="monotone" dataKey="Vendido" stroke={SERIE.vendido} strokeWidth={2} dot={false} activeDot={{ r: 4 }} />
              <Line type="monotone" dataKey="Facturado" stroke={SERIE.facturado} strokeWidth={2} dot={false} activeDot={{ r: 4 }} />
              <Line type="monotone" dataKey="Cobrado" stroke={SERIE.cobrado} strokeWidth={2} dot={false} activeDot={{ r: 4 }} />
              <Line type="monotone" dataKey="Gastado" stroke={SERIE.gastado} strokeWidth={2} strokeDasharray="5 3" dot={false} activeDot={{ r: 4 }} />
            </LineChart>
          </ResponsiveContainer>
        </div>
      )}
    </Bloque>
  );
}

function GastosCategoria({ gastos }: { gastos: PanoramaGerencia["gastos_categoria"] }) {
  const top = gastos.slice(0, 7);
  const resto = gastos.slice(7).reduce((a, g) => a + g.monto, 0);
  const datos = [...top, ...(resto > 0 ? [{ categoria: "Otras", monto: resto }] : [])];
  const total = gastos.reduce((a, g) => a + g.monto, 0);
  return (
    <Bloque titulo="En qué se va la plata" detalle={`Gastos de los últimos 3 meses por categoría · total ${formatCOP(total)}`} to="/resultados">
      {datos.length === 0 ? (
        <p className="text-[13px] text-muted-foreground">Sin gastos registrados.</p>
      ) : (
        <div style={{ height: datos.length * 34 + 16 }} role="img" aria-label="Gastos por categoría">
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={datos} layout="vertical" margin={{ top: 0, right: 64, left: 0, bottom: 0 }} barCategoryGap={6}>
              <XAxis type="number" hide />
              <YAxis type="category" dataKey="categoria" tick={EJE} tickLine={false} axisLine={false} width={150} />
              <Tooltip cursor={{ fill: "hsl(var(--muted))" }} content={({ active, payload }) => active && payload?.length ? (
                <div className="rounded-md border border-border bg-popover px-3 py-2 text-[12px] shadow-sm tabular-nums">
                  <p className="font-medium">{String(payload[0].payload.categoria)}</p>
                  <p>{formatCOP(Number(payload[0].value))} · {Math.round((Number(payload[0].value) / total) * 100)} %</p>
                </div>
              ) : null} />
              <Bar dataKey="monto" fill={UNA} radius={[0, 4, 4, 0]} label={{ position: "right", formatter: (v: number) => corto(v), fontSize: 11, fill: "hsl(var(--foreground))" }} />
            </BarChart>
          </ResponsiveContainer>
        </div>
      )}
    </Bloque>
  );
}

function Cartera({ cartera }: { cartera: PanoramaGerencia["cartera"] }) {
  const datos = TRAMOS.map((t: Tramo) => ({ tramo: TRAMO_LABEL[t], valor: Number(cartera.tramos?.[t] ?? 0), vencido: t !== "corriente" }));
  return (
    <Bloque titulo="Cartera por edad" detalle={`${formatCOP(cartera.total)} por cobrar · ${formatCOP(cartera.mas_de_30)} con más de 30 días de mora`} to="/cartera">
      <div className="h-44" role="img" aria-label="Saldo de cartera por edad">
        <ResponsiveContainer width="100%" height="100%">
          <BarChart data={datos} margin={{ top: 16, right: 4, left: 4, bottom: 0 }} barCategoryGap={4}>
            <XAxis dataKey="tramo" tick={{ ...EJE, fontSize: 10 }} tickLine={false} axisLine={false} interval={0} />
            <YAxis hide />
            <Tooltip cursor={{ fill: "hsl(var(--muted))" }} content={({ active, payload }) => active && payload?.length ? (
              <div className="rounded-md border border-border bg-popover px-3 py-2 text-[12px] shadow-sm tabular-nums">
                <p className="font-medium">{String(payload[0].payload.tramo)}</p>
                <p>{formatCOP(Number(payload[0].value))}</p>
              </div>
            ) : null} />
            <Bar dataKey="valor" radius={[4, 4, 0, 0]} label={{ position: "top", formatter: (v: number) => (v ? corto(v) : ""), fontSize: 10, fill: "hsl(var(--foreground))" }}>
              {datos.map((x) => (
                <Cell key={x.tramo} fill={UNA} fillOpacity={x.vencido ? 1 : 0.45} />
              ))}
            </Bar>
          </BarChart>
        </ResponsiveContainer>
      </div>
      <p className="text-[11.5px] text-muted-foreground">Claro: corriente. Oscuro: por edad de la factura, como en el informe de cartera.</p>
      <ul className="divide-y divide-border text-[13px]">
        {cartera.deudores.map((x) => (
          <li key={x.cliente} className="flex items-baseline gap-3 py-1.5">
            <span className="min-w-0 flex-1 truncate">
              {x.cliente}
              <span className="text-muted-foreground"> · {x.facturas} {x.facturas === 1 ? "factura" : "facturas"}{x.mora_max > 0 && ` · hasta ${x.mora_max} días de mora`}</span>
            </span>
            <span className={cn("tabular-nums", (x.vencido ?? 0) > 0 && "text-destructive")}>{formatCOP(x.saldo)}</span>
          </li>
        ))}
      </ul>
    </Bloque>
  );
}

function Margen({ margen }: { margen: PanoramaGerencia["margen"] }) {
  return (
    <Bloque titulo="Margen de los eventos cerrados" detalle="Por mes del evento, con el mismo cálculo del panel de rentabilidad de cada evento." to="/resultados">
      {margen.length === 0 ? (
        <p className="text-[13px] text-muted-foreground">
          Aún no hay eventos cerrados en los últimos 12 meses. El margen aparece cuando un evento pasa a cerrado, facturado o pagado.
        </p>
      ) : (
        <div className="h-48" role="img" aria-label="Margen de eventos cerrados por mes">
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={margen.map((m) => ({ ...m, pctN: m.pct ?? 0 }))} margin={{ top: 16, right: 8, left: 4, bottom: 0 }}>
              <CartesianGrid stroke={REJILLA} vertical={false} />
              <XAxis dataKey="mes" tick={EJE} tickLine={false} axisLine={false} tickFormatter={mesCorto} />
              <YAxis tick={EJE} tickLine={false} axisLine={false} width={40} tickFormatter={(v) => `${v} %`} />
              <ReferenceLine y={20} stroke="hsl(var(--warning))" strokeDasharray="4 4" />
              <Tooltip cursor={{ fill: "hsl(var(--muted))" }} content={({ active, payload }) => active && payload?.length ? (
                <div className="rounded-md border border-border bg-popover px-3 py-2 text-[12px] shadow-sm tabular-nums">
                  <p className="font-medium capitalize">{mesCorto(String(payload[0].payload.mes))}</p>
                  <p>{payload[0].payload.eventos} eventos · ventas {formatCOP(Number(payload[0].payload.ventas))}</p>
                  <p>Margen {formatCOP(Number(payload[0].payload.margen))} ({payload[0].payload.pct ?? "—"} %)</p>
                </div>
              ) : null} />
              <Bar dataKey="pctN" fill={UNA} radius={[4, 4, 0, 0]} maxBarSize={36} label={{ position: "top", formatter: (v: number) => `${v} %`, fontSize: 11, fill: "hsl(var(--foreground))" }} />
            </BarChart>
          </ResponsiveContainer>
        </div>
      )}
    </Bloque>
  );
}

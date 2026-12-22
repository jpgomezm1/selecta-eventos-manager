import { nombreTipoEvento } from "@/lib/propuestaPlantillas";
import { useMemo } from "react";
import { useSearchParams } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { Bar, BarChart, CartesianGrid, Legend, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { EstadoError } from "@/components/EstadoError";
import { Bloque, Ranking, Tile, TooltipCOP } from "@/components/Gerencia/piezas";
import { EJE, GRIS, PALETA, REJILLA, corto, mesCorto } from "@/components/Gerencia/escala";
import { PERIODO_LABEL, esPeriodo, rango, type Periodo } from "@/components/Gerencia/periodo";
import { statsGerencia, type StatsGerencia } from "@/integrations/supabase/apiGerenciaFinanciera";
import { MARGEN_BAJO, pctTexto } from "@/lib/senalesEvento";
import { formatCOP } from "@/lib/formato";
import { format, parseISO } from "date-fns";
import { es } from "date-fns/locale";

const PERIODOS_STATS: Periodo[] = ["12m", "anio", "trimestre", "mes", "amplio"];
const pct = (a: number, b: number) => (b > 0 ? Math.round((a / b) * 1000) / 10 : null);

/**
 * Gerencia · Estadísticas del periodo: eventos por tipo, comerciales y cierre, embudo de cotizaciones,
 * clientes, proveedores, insumos, gastos por mes y categoría, cocina y cobro. Datos de `fn_stats_gerencia`.
 */
export function StatsGerencia() {
  const [sp, setSp] = useSearchParams();
  const periodo: Periodo = esPeriodo(sp.get("periodo_stats")) ? (sp.get("periodo_stats") as Periodo) : "12m";
  const { desde, hasta } = rango(periodo);
  const q = useQuery({ queryKey: ["stats-gerencia", desde, hasta], queryFn: () => statsGerencia(desde, hasta) });

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center gap-2">
        <Select
          value={periodo}
          onValueChange={(v) => {
            const n = new URLSearchParams(sp);
            n.set("periodo_stats", v);
            setSp(n, { replace: true });
          }}
        >
          <SelectTrigger className="h-9 w-64"><SelectValue /></SelectTrigger>
          <SelectContent>
            {PERIODOS_STATS.map((p) => <SelectItem key={p} value={p}>{PERIODO_LABEL[p]}</SelectItem>)}
          </SelectContent>
        </Select>
        <p className="text-[12px] text-muted-foreground">Eventos por fecha del evento; cotizaciones por fecha de creación; gastos por fecha de factura.</p>
      </div>
      {q.error ? (
        <EstadoError error={q.error} onRetry={() => q.refetch()} />
      ) : q.isLoading || !q.data ? (
        <p className="py-10 text-center text-sm text-muted-foreground">Cargando…</p>
      ) : (
        <Contenido d={q.data} />
      )}
    </div>
  );
}

function Contenido({ d }: { d: StatsGerencia }) {
  const ev = d.eventos;
  const margenPct = pct(ev.margen, ev.ventas);
  const totCot = d.por_comercial.reduce((a, c) => a + c.cotizaciones, 0);
  const totAcep = d.por_comercial.reduce((a, c) => a + c.aceptadas, 0);
  const totGasto = d.gastos_mes.reduce((a, g) => a + Number(g.monto), 0);

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-6">
        <Tile titulo="Eventos" valor={String(ev.n)} detalle={`${Number(ev.invitados).toLocaleString("es-CO")} invitados`} />
        <Tile titulo="Ventas en eventos" valor={formatCOP(ev.ventas)} detalle={ev.n ? `Ticket promedio ${corto(ev.ventas / ev.n)}` : undefined} />
        <Tile titulo="Margen" valor={pctTexto(margenPct)} detalle={formatCOP(ev.margen)} alerta={margenPct != null && margenPct < MARGEN_BAJO} />
        <Tile titulo="Venta por invitado" valor={ev.invitados ? formatCOP(ev.ventas / ev.invitados) : "—"} />
        {/* QA 21-dic (hallazgo 14): no es la "tasa de cierre" del embudo (esa solo cuenta las ya decididas). */}
        <Tile titulo="Aprobadas de las creadas" valor={pctTexto(pct(totAcep, totCot))} detalle={`${totAcep} de ${totCot} cotizaciones, incluidas las abiertas`} />
        <Tile titulo="Gastos del periodo" valor={formatCOP(totGasto)} detalle="Cuentas por pagar" to="/cuentas-por-pagar" />
      </div>

      <div className="grid gap-4 xl:grid-cols-2 [&>*]:min-w-0">
        <PorTipo d={d} />
        <Comerciales d={d} />
      </div>

      <GastosPorMes d={d} />

      <div className="grid gap-4 xl:grid-cols-3 [&>*]:min-w-0">
        <Bloque titulo="Clientes que más facturan" detalle="Facturas emitidas en el periodo · en rojo lo que aún deben." to="/cartera">
          <Ranking
            items={d.clientes.map((c) => ({
              nombre: c.cliente,
              valor: Number(c.facturado),
              detalle: `${c.facturas} ${c.facturas === 1 ? "factura" : "facturas"}${c.saldo > 0.5 ? ` · debe ${corto(c.saldo)}` : ""}`,
              alerta: c.saldo > 0.5,
            }))}
          />
        </Bloque>
        <Bloque titulo="Proveedores a los que más se compra" to="/proveedores">
          <Ranking color={PALETA[1]} items={d.proveedores.map((p) => ({ nombre: p.proveedor, valor: Number(p.monto), detalle: [p.categoria, `${p.facturas} cuentas`].filter(Boolean).join(" · ") }))} />
        </Bloque>
        <Bloque titulo="Insumos en los que más se gasta" detalle="Según las facturas electrónicas de compra." to="/compras">
          <Ranking color={PALETA[3]} items={d.insumos.map((i) => ({ nombre: i.insumo, valor: Number(i.monto), detalle: `${i.compras} compras` }))} />
        </Bloque>
      </div>

      <div className="grid gap-4 xl:grid-cols-3 [&>*]:min-w-0">
        <Embudo d={d} />
        <Bloque titulo="Cocina" detalle="Lo que se pierde y lo que consume el equipo.">
          <div className="grid grid-cols-2 gap-3">
            <Tile titulo="Mermas" valor={formatCOP(d.cocina.mermas)} detalle={`${d.cocina.mermas_n} registros`} alerta={d.cocina.mermas > 0} />
            <Tile titulo="Almuerzos del equipo" valor={formatCOP(d.cocina.almuerzos)} detalle={`${d.cocina.almuerzos_n} consumos`} to="/liquidacion" />
          </div>
        </Bloque>
        <Bloque titulo="Cobro" detalle="Pagos de clientes registrados en el periodo." to="/cartera">
          <div className="grid grid-cols-2 gap-3">
            <Tile titulo="Recibido" valor={formatCOP(d.cobro.cobrado)} />
            <Tile titulo="Retenciones" valor={formatCOP(d.cobro.retenciones)} detalle="Retenidas por clientes" />
            <Tile titulo="Cartera hoy" valor={formatCOP(d.cobro.cartera)} />
            <Tile titulo="Facturado 90 días" valor={formatCOP(d.cobro.facturado_90)} />
          </div>
        </Bloque>
      </div>
    </div>
  );
}

function PorTipo({ d }: { d: StatsGerencia }) {
  return (
    <Bloque titulo="Eventos por tipo" detalle="Ventas, margen y venta por invitado de cada tipo de evento.">
      {d.por_tipo.length === 0 ? (
        <p className="text-[13px] text-muted-foreground">No hay eventos en el periodo.</p>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-[12.5px] tabular-nums">
            <thead className="text-[11.5px] text-muted-foreground">
              <tr className="border-b border-border">
                <th className="py-1.5 text-left font-medium">Tipo</th>
                <th className="py-1.5 text-right font-medium">Eventos</th>
                <th className="py-1.5 text-right font-medium">Ventas</th>
                <th className="py-1.5 text-right font-medium">Margen</th>
                <th className="py-1.5 text-right font-medium">Por invitado</th>
              </tr>
            </thead>
            <tbody>
              {d.por_tipo.map((t) => {
                const m = pct(Number(t.margen), Number(t.ventas));
                return (
                  <tr key={t.tipo} className="border-b border-border last:border-0">
                    <td className="py-1.5">{nombreTipoEvento(t.tipo)}</td>
                    <td className="py-1.5 text-right">{t.eventos}</td>
                    <td className="py-1.5 text-right">{formatCOP(t.ventas)}</td>
                    <td className={`py-1.5 text-right ${m != null && m < MARGEN_BAJO ? "text-destructive" : ""}`}>{pctTexto(m)}</td>
                    <td className="py-1.5 text-right">{t.invitados ? formatCOP(Number(t.ventas) / t.invitados) : "—"}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </Bloque>
  );
}

function Comerciales({ d }: { d: StatsGerencia }) {
  return (
    <Bloque titulo="Comerciales" detalle="Cotizaciones creadas en el periodo y cuántas aceptó el cliente." to="/cotizaciones">
      <Ranking
        vacio="No hay cotizaciones en el periodo."
        items={d.por_comercial.map((c) => ({
          nombre: c.comercial,
          valor: Number(c.aceptado),
          detalle: `${c.aceptadas} de ${c.cotizaciones} aceptadas (${pctTexto(pct(c.aceptadas, c.cotizaciones) ?? 0)}) · cotizó ${corto(c.cotizado)}`,
        }))}
      />
    </Bloque>
  );
}

function Embudo({ d }: { d: StatsGerencia }) {
  const l = [...d.embudo].sort((a, b) => b.n - a.n);
  return (
    <Bloque titulo="Cotizaciones por estado" detalle="Dónde están las cotizaciones creadas en el periodo." to="/cotizaciones">
      <Ranking
        vacio="No hay cotizaciones en el periodo."
        color={PALETA[2]}
        items={l.map((e) => ({ nombre: e.estado, valor: e.n, derecha: `${e.n} · ${corto(e.monto)}` }))}
      />
    </Bloque>
  );
}

function GastosPorMes({ d }: { d: StatsGerencia }) {
  const { datos, cats } = useMemo(() => {
    const porCat = new Map<string, number>();
    d.gastos_mes.forEach((g) => porCat.set(g.categoria, (porCat.get(g.categoria) ?? 0) + Number(g.monto)));
    const top = [...porCat.entries()].sort((a, b) => b[1] - a[1]).slice(0, 4).map(([c]) => c);
    const meses = new Map<string, Record<string, number | string>>();
    d.gastos_mes.forEach((g) => {
      const fila = meses.get(g.mes) ?? { mes: g.mes };
      const k = top.includes(g.categoria) ? g.categoria : "Otras";
      fila[k] = Number(fila[k] ?? 0) + Number(g.monto);
      meses.set(g.mes, fila);
    });
    const cats = porCat.size > 4 ? [...top, "Otras"] : top;
    return { datos: [...meses.values()].sort((a, b) => String(a.mes).localeCompare(String(b.mes))), cats };
  }, [d.gastos_mes]);

  return (
    <Bloque titulo="Gastos por mes" detalle="Cuentas por pagar por fecha de factura, en las 4 categorías más grandes del periodo." to="/resultados">
      {datos.length === 0 ? (
        <p className="text-[13px] text-muted-foreground">Sin gastos en el periodo.</p>
      ) : (
        <div className="h-72" role="img" aria-label="Gastos por mes y categoría">
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={datos} margin={{ top: 8, right: 12, left: 4, bottom: 0 }} barCategoryGap="22%">
              <CartesianGrid stroke={REJILLA} vertical={false} />
              <XAxis dataKey="mes" tick={EJE} tickLine={false} axisLine={false} tickFormatter={mesCorto} />
              <YAxis tick={EJE} tickLine={false} axisLine={false} width={72} tickFormatter={corto} />
              <Tooltip cursor={{ fill: "hsl(var(--muted))" }} content={<TooltipCOP titulo={(l) => format(parseISO(l), "MMMM yyyy", { locale: es })} />} />
              <Legend iconType="circle" iconSize={8} wrapperStyle={{ fontSize: 12, color: "hsl(var(--foreground))" }} />
              {cats.map((c, i) => (
                <Bar key={c} dataKey={c} stackId="g" fill={c === "Otras" ? GRIS : PALETA[i]} stroke="hsl(var(--card))" strokeWidth={1}
                  radius={i === cats.length - 1 ? [4, 4, 0, 0] : [0, 0, 0, 0]} maxBarSize={44} />
              ))}
            </BarChart>
          </ResponsiveContainer>
        </div>
      )}
    </Bloque>
  );
}

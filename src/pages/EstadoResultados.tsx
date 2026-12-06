import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { PageHeader, KPI, KPIFila } from "@/components/Layout/PageHeader";
import { Button } from "@/components/ui/button";
import { PESTANAS } from "@/components/Layout/Segmentado";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { EstadoError } from "@/components/EstadoError";
import { datosResultados } from "@/integrations/supabase/apiGerenciaFinanciera";
import { getAllPlatoIngredientes, getAllPlatoSubrecetas } from "@/integrations/supabase/apiCotizador";
import { construirCostoPorPlato } from "@/lib/rentabilidadEvento";
import { armarEstadoResultados, type FilaGrupo } from "@/lib/estadoResultados";
import { formatCOP, formatFecha } from "@/lib/formato";
import { cn } from "@/lib/utils";

type Periodo = "mes" | "trimestre" | "año";

function rango(periodo: Periodo, anio: number, idx: number) {
  const iso = (y: number, m: number, d: number) => new Date(Date.UTC(y, m, d, 12)).toISOString().slice(0, 10);
  if (periodo === "mes") return { desde: iso(anio, idx, 1), hasta: iso(anio, idx + 1, 0) };
  if (periodo === "trimestre") return { desde: iso(anio, idx * 3, 1), hasta: iso(anio, idx * 3 + 3, 0) };
  return { desde: iso(anio, 0, 1), hasta: iso(anio, 12, 0) };
}
const pct = (v: number | null) => (v == null ? "—" : `${v.toFixed(1).replace(".", ",")} %`);

function Linea({ nombre, valor, fuerte, negativo, sangria }: { nombre: string; valor: number; fuerte?: boolean; negativo?: boolean; sangria?: boolean }) {
  return (
    <div className={cn("flex justify-between border-b border-border py-1.5 text-sm", fuerte && "font-medium", sangria && "pl-4 text-muted-foreground")}>
      <span>{nombre}</span>
      <span className={cn("tabular-nums", valor < 0 && "text-destructive")}>{negativo ? `−${formatCOP(valor)}` : formatCOP(valor)}</span>
    </div>
  );
}

function TablaGrupo({ filas, titulo }: { filas: FilaGrupo[]; titulo: string }) {
  if (filas.length === 0) return <p className="py-6 text-center text-sm text-muted-foreground">Sin eventos en el periodo.</p>;
  return (
    <div className="overflow-x-auto">
      <table className="w-full text-sm">
        <thead>
          <tr className="border-b border-border text-left text-[12px] text-muted-foreground">
            <th className="h-9 px-2 font-medium">{titulo}</th>
            <th className="h-9 px-2 text-right font-medium">Eventos</th>
            <th className="h-9 px-2 text-right font-medium">Ventas</th>
            <th className="h-9 px-2 text-right font-medium">Costo directo</th>
            <th className="h-9 px-2 text-right font-medium">Margen</th>
            <th className="h-9 px-2 text-right font-medium">%</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-border border-b border-border">
          {filas.map((f) => (
            <tr key={f.nombre}>
              <td className="px-2 py-2.5">{f.nombre}</td>
              <td className="px-2 py-2.5 text-right tabular-nums">{f.eventos}</td>
              <td className="px-2 py-2.5 text-right tabular-nums">{formatCOP(f.ventas)}</td>
              <td className="px-2 py-2.5 text-right tabular-nums">{formatCOP(f.costo)}</td>
              <td className={cn("px-2 py-2.5 text-right tabular-nums", f.margen < 0 && "text-destructive")}>{formatCOP(f.margen)}</td>
              <td className="px-2 py-2.5 text-right tabular-nums">{pct(f.pct)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/** F3.3.4 · estado de resultados de gestión: ventas, costos directos reales, gastos generales y márgenes. */
export default function EstadoResultadosPage() {
  const hoy = new Date();
  const [periodo, setPeriodo] = useState<Periodo>("mes");
  const [anio, setAnio] = useState(hoy.getFullYear());
  const [idx, setIdx] = useState(hoy.getMonth());
  const { desde, hasta } = rango(periodo, anio, idx);
  const maxIdx = periodo === "mes" ? 11 : periodo === "trimestre" ? 3 : 0;
  const mover = (paso: 1 | -1) => {
    let i = idx + paso;
    let a = anio;
    if (i < 0) { a -= 1; i = maxIdx; }
    if (i > maxIdx) { a += 1; i = 0; }
    setAnio(a);
    setIdx(i);
  };

  const datos = useQuery({ queryKey: ["estado-resultados", desde, hasta], queryFn: () => datosResultados(desde, hasta) });
  const ingredientes = useQuery({ queryKey: ["plato-ingredientes-all"], queryFn: getAllPlatoIngredientes });
  const subrecetas = useQuery({ queryKey: ["plato-subrecetas-all"], queryFn: getAllPlatoSubrecetas });
  const e = useMemo(() => {
    if (!datos.data || !ingredientes.data || !subrecetas.data) return null;
    return armarEstadoResultados(datos.data, construirCostoPorPlato(ingredientes.data, subrecetas.data), desde, hasta);
  }, [datos.data, ingredientes.data, subrecetas.data, desde, hasta]);
  const error = datos.error ?? ingredientes.error ?? subrecetas.error;

  return (
    <div className="space-y-6">
      <PageHeader kicker="Finanzas" title="Estado de resultados" description="Ventas, costos directos reales por evento y gastos generales: el margen de la empresa." />
      <div className="flex flex-wrap items-center gap-2">
        <Select value={periodo} onValueChange={(v) => { setPeriodo(v as Periodo); setIdx(v === "mes" ? hoy.getMonth() : v === "trimestre" ? Math.floor(hoy.getMonth() / 3) : 0); }}>
          <SelectTrigger className="h-9 w-32"><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value="mes">Mes</SelectItem>
            <SelectItem value="trimestre">Trimestre</SelectItem>
            <SelectItem value="año">Año</SelectItem>
          </SelectContent>
        </Select>
        <Button variant="ghost" size="icon" className="h-9 w-9" aria-label="Periodo anterior" onClick={() => mover(-1)}><ChevronLeft className="h-4 w-4" /></Button>
        <span className="text-center text-[13px] font-medium tabular-nums sm:min-w-52">{formatFecha(desde)} – {formatFecha(hasta)}</span>
        <Button variant="ghost" size="icon" className="h-9 w-9" aria-label="Periodo siguiente" onClick={() => mover(1)}><ChevronRight className="h-4 w-4" /></Button>
      </div>

      {error ? (
        <EstadoError titulo="No se pudo cargar el estado de resultados" error={error} onRetry={() => datos.refetch()} />
      ) : !e ? (
        <p className="py-10 text-center text-sm text-muted-foreground">Cargando…</p>
      ) : (
        <>
          <KPIFila>
            <KPI kicker={`Ventas (${e.eventos} eventos)`} value={formatCOP(e.ventas)} />
            <KPI kicker={`Margen bruto · ${pct(e.margenBrutoPct)}`} value={formatCOP(e.margenBruto)} tone={e.margenBruto < 0 ? "destructive" : "neutral"} />
            <KPI kicker="Resultado operativo" value={formatCOP(e.resultado)} tone={e.resultado < 0 ? "destructive" : "neutral"} />
            <KPI
              kicker={e.meta ? `Meta ${formatCOP(e.meta.meta)}` : "Meta de ventas"}
              value={e.meta ? pct(e.meta.cumplimiento) : "Sin definir"}
            />
          </KPIFila>
          {!e.meta && <p className="text-xs text-muted-foreground">Define la meta de ventas del mes en Parámetros → Finanzas.</p>}
          {e.eventosIncompletos.length > 0 && (
            <p className="text-xs text-warning">
              {e.eventosIncompletos.length} evento(s) con costos sin cargar todavía: su margen puede bajar ({e.eventosIncompletos.slice(0, 5).join(", ")}{e.eventosIncompletos.length > 5 ? "…" : ""}).
            </p>
          )}

          <div className="grid gap-10 lg:grid-cols-2">
            <section>
              <h2 className="mb-2 text-[15px] font-semibold">Estado de resultados</h2>
              <Linea nombre="Ventas" valor={e.ventas} fuerte />
              <Linea nombre="Alimentos" valor={e.costos.alimentos} negativo sangria />
              <Linea nombre="Personal" valor={e.costos.personal} negativo sangria />
              <Linea nombre="Transporte" valor={e.costos.transporte} negativo sangria />
              <Linea nombre="Otros costos del evento" valor={e.costos.otros} negativo sangria />
              <Linea nombre="Imprevistos" valor={e.costos.imprevistos} negativo sangria />
              <Linea nombre="Margen bruto" valor={e.margenBruto} fuerte />
              {e.ingresosCancelacion > 0 && (
                <>
                  <Linea nombre="Anticipos retenidos por cancelación" valor={e.ingresosCancelacion} />
                  {e.cancelaciones.map((c) => (
                    <Linea key={c.id} nombre={`${c.nombre} · cancelado el ${formatFecha(c.fecha)}`} valor={c.retenido} sangria />
                  ))}
                </>
              )}
              {e.gastosPorCategoria.map((g) => <Linea key={g.categoria} nombre={g.categoria} valor={g.monto} negativo sangria />)}
              {e.gastosPorCategoria.length === 0 && <p className="py-1.5 pl-4 text-[13px] text-muted-foreground">Sin gastos generales registrados en el periodo.</p>}
              <Linea nombre="Resultado operativo" valor={e.resultado} fuerte />
            </section>
            <section>
              <h2 className="mb-1 text-[15px] font-semibold">Margen por</h2>
              <Tabs defaultValue="tipo">
                <TabsList className={PESTANAS.lista}>
                  <TabsTrigger value="tipo" className={PESTANAS.pestana}>Tipo de evento</TabsTrigger>
                  <TabsTrigger value="cliente" className={PESTANAS.pestana}>Cliente</TabsTrigger>
                  <TabsTrigger value="comercial" className={PESTANAS.pestana}>Comercial</TabsTrigger>
                </TabsList>
                <TabsContent value="tipo" className="mt-3"><TablaGrupo filas={e.porTipo} titulo="Tipo" /></TabsContent>
                <TabsContent value="cliente" className="mt-3"><TablaGrupo filas={e.porCliente} titulo="Cliente" /></TabsContent>
                <TabsContent value="comercial" className="mt-3"><TablaGrupo filas={e.porComercial} titulo="Comercial" /></TabsContent>
              </Tabs>
            </section>
          </div>
          <p className="text-xs text-muted-foreground">
            Eventos del periodo por fecha del evento (sin tentativos ni cancelados), calculados igual que su panel de rentabilidad. Lo que pagaron los clientes de eventos cancelados no se devuelve: suma por la fecha en que se canceló. Gastos generales por fecha de factura, sin los anulados. Es un estado de gestión, no contable.
          </p>
        </>
      )}
    </div>
  );
}

import { corto } from "@/components/Gerencia/escala";
import { useMemo } from "react";
import { AlertTriangle } from "lucide-react";
import type { Cotizacion } from "@/types/cotizador";
import {
  calcularMetricasComerciales,
  calcularMotivosRechazo,
  DIAS_ALERTA_SIN_ENVIAR,
} from "@/lib/analiticaComercial";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { TABLA } from "@/components/Layout/Segmentado";
import { cn } from "@/lib/utils";

type Props = { cotizaciones: Cotizacion[] };

// Mismo formato corto que Gerencia ($49,8 M · $850 mil).
const formatCOP = corto;

const formatDias = (dias: number | null) =>
  dias === null ? "—" : `${dias.toLocaleString("es-CO", { maximumFractionDigits: 1 })} d`;

export function AnaliticaComerciales({ cotizaciones }: Props) {
  const metricas = useMemo(() => calcularMetricasComerciales(cotizaciones), [cotizaciones]);
  const motivos = useMemo(() => calcularMotivosRechazo(cotizaciones), [cotizaciones]);

  const totalSinEnviar = metricas.reduce((s, m) => s + m.sinEnviarHace, 0);

  if (metricas.length === 0) {
    return (
      <p className="border-y border-border py-12 text-center text-sm text-muted-foreground">
        Todavía no hay cotizaciones para analizar.
      </p>
    );
  }

  return (
    <div className="space-y-8">
      {totalSinEnviar > 0 && (
        <div className="flex max-w-3xl items-start gap-3 border-l-2 border-warning py-1 pl-4">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-warning" strokeWidth={1.75} />
          <div className="text-sm">
            <span className="font-medium">
              {totalSinEnviar} {totalSinEnviar === 1 ? "cotización" : "cotizaciones"} sin enviar
            </span>{" "}
            <span className="text-muted-foreground">
              después de {DIAS_ALERTA_SIN_ENVIAR} días desde que se crearon.
            </span>
          </div>
        </div>
      )}

      <div className="overflow-x-auto">
        <Table>
          <TableHeader>
            <TableRow className={TABLA.filaCabecera}>
              <TableHead className={TABLA.th}>Comercial</TableHead>
              <TableHead className={cn(TABLA.th, "text-right")}>Cotizaciones</TableHead>
              <TableHead className={cn(TABLA.th, "text-right")}>Ganadas</TableHead>
              <TableHead className={cn(TABLA.th, "text-right")}>Perdidas</TableHead>
              <TableHead className={cn(TABLA.th, "text-right")}>Tasa de cierre</TableHead>
              <TableHead className={cn(TABLA.th, "text-right")}>Valor ganado</TableHead>
              <TableHead className={cn(TABLA.th, "text-right")}>Días a enviar</TableHead>
              <TableHead className={cn(TABLA.th, "text-right")}>Días a cerrar</TableHead>
              <TableHead className={cn(TABLA.th, "text-right")}>Sin enviar</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {metricas.map((m) => (
              <TableRow key={m.comercial}>
                <TableCell className={TABLA.td}>
                  <div className="font-medium">{m.comercial}</div>
                  {m.motivoTop && (
                    <div className="mt-0.5 text-xs text-muted-foreground">
                      Pierde sobre todo por: {m.motivoTop.motivo}
                    </div>
                  )}
                </TableCell>
                <TableCell className={cn(TABLA.td, "text-right tabular-nums")}>
                  {m.total}
                  <div className="text-xs text-muted-foreground">
                    {formatCOP(m.valorCotizado)}
                  </div>
                </TableCell>
                <TableCell className={cn(TABLA.td, "text-right tabular-nums text-primary")}>{m.ganadas}</TableCell>
                <TableCell className={cn(TABLA.td, "text-right tabular-nums text-muted-foreground")}>
                  {m.perdidas}
                </TableCell>
                <TableCell className={cn(TABLA.td, "text-right tabular-nums")}>
                  {m.winRate === null ? (
                    <span className="text-muted-foreground">—</span>
                  ) : (
                    <span
                      className={cn(
                        "font-medium",
                        m.winRate >= 50 ? "text-primary" : m.winRate < 25 ? "text-destructive" : ""
                      )}
                    >
                      {m.winRate.toFixed(0)} %
                    </span>
                  )}
                </TableCell>
                <TableCell className={cn(TABLA.td, "text-right font-medium tabular-nums")}>
                  {formatCOP(m.valorGanado)}
                </TableCell>
                <TableCell className={cn(TABLA.td, "text-right tabular-nums text-muted-foreground")}>
                  {formatDias(m.diasPromedioEnvio)}
                </TableCell>
                <TableCell className={cn(TABLA.td, "text-right tabular-nums text-muted-foreground")}>
                  {formatDias(m.diasPromedioCierre)}
                </TableCell>
                <TableCell className={cn(TABLA.td, "text-right tabular-nums")}>
                  {m.sinEnviarHace > 0 ? (
                    <span className="font-medium text-destructive">{m.sinEnviarHace}</span>
                  ) : (
                    <span className="text-muted-foreground">0</span>
                  )}
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>

      <p className="text-xs text-muted-foreground">
        «Días a enviar» es el tiempo entre crear la cotización y marcarla como enviada. «Días a
        cerrar», entre enviarla y aprobarla o rechazarla. Las cotizaciones que aún no llegaron a
        ese paso no entran en el promedio.
      </p>

      {motivos.length > 0 && (
        <div>
          <h3 className="mb-2 text-[15px] font-semibold text-foreground">Por qué se pierden</h3>
          <div className="divide-y divide-border border-y border-border">
            {motivos.map((m) => (
              <div
                key={m.motivo}
                className="flex flex-wrap items-center justify-between gap-x-4 gap-y-0.5 px-2 py-2.5 text-[13px]"
              >
                <span>{m.motivo}</span>
                <span className="shrink-0 tabular-nums text-muted-foreground">
                  {m.veces}× · {formatCOP(m.valorPerdido)} perdidos
                </span>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

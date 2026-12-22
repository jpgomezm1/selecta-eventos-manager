import { Fragment, useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { ChevronDown } from "lucide-react";
import { PageHeader, KPI, KPIFila } from "@/components/Layout/PageHeader";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { EstadoError } from "@/components/EstadoError";
import { flujoCaja, guardarSaldoCaja } from "@/integrations/supabase/apiGerenciaFinanciera";
import { proyectarFlujo, type MovimientoCaja } from "@/lib/flujoCaja";
import { mensajeError } from "@/lib/errores";
import { formatCOP, formatFecha } from "@/lib/formato";
import { cn } from "@/lib/utils";
import { useParametro } from "@/hooks/useParametro";
import { useCan } from "@/hooks/useCan";

const FUENTE: Record<string, string> = {
  cuota: "Cuota por facturar",
  factura: "Factura por cobrar",
  recepcion: "Compra de insumos",
  vehiculo_apoyo: "Vehículo de apoyo",
  tercero: "Servicio de tercero",
  gasto: "Gasto",
  nomina: "Nómina del personal de eventos",
  nomina_fija: "Nómina fija (parámetro)",
};

function Movimientos({ lista }: { lista: MovimientoCaja[] }) {
  return (
    <ul className="divide-y divide-border text-[13px]">
      {lista.map((m, i) => (
        <li key={i} className="flex justify-between gap-3 py-1.5">
          <span>
            <span className="tabular-nums text-muted-foreground">{formatFecha(m.fecha)}</span> · {m.descripcion}
            <span className="block text-[12px] text-muted-foreground">
              {[FUENTE[m.fuente] ?? m.fuente, m.empresa, m.fecha !== m.vence && `vence ${formatFecha(m.vence)}`].filter(Boolean).join(" · ")}
            </span>
          </span>
          <span className={cn("shrink-0 tabular-nums", m.tipo === "pago" && "text-destructive")}>
            {m.tipo === "pago" ? "−" : "+"}{formatCOP(m.monto)}
          </span>
        </li>
      ))}
    </ul>
  );
}

/** F3.3.3 · flujo de caja proyectado a 4–8 semanas: cobros esperados contra pagos programados. */
export default function FlujoCajaPage() {
  const qc = useQueryClient();
  const [semanas, setSemanas] = useState(6);
  const dias = Number(useParametro("nomina_dias_pago", 3));
  // Gerencia ve el flujo; el saldo en bancos lo registra finanzas.
  const puedeEditarSaldo = useCan()(["admin", "finanzas"]);
  const [conAtrasados, setConAtrasados] = useState(false);
  const [abierta, setAbierta] = useState<string | null>(null);
  const [saldo, setSaldo] = useState<string | null>(null);
  const { data, isLoading, error, refetch } = useQuery({ queryKey: ["flujo-caja"], queryFn: flujoCaja });
  const guardar = useMutation({
    mutationFn: (v: number) => guardarSaldoCaja(v),
    onSuccess: () => {
      toast.success("Saldo en bancos actualizado");
      setSaldo(null);
      qc.invalidateQueries({ queryKey: ["flujo-caja"] });
    },
    onError: (e) => toast.error("No se pudo guardar el saldo", { description: mensajeError(e) }),
  });
  const f = useMemo(
    () => (data ? proyectarFlujo(data.movimientos, data.saldoInicial, data.hoy, semanas, conAtrasados) : null),
    [data, semanas, conAtrasados]
  );

  return (
    <div className="space-y-6">
      <PageHeader kicker="Finanzas" title="Flujo de caja" description="Lo que se espera cobrar contra lo programado para pagar, semana a semana." />
      {error ? (
        <EstadoError titulo="No se pudo cargar el flujo de caja" error={error} onRetry={() => refetch()} />
      ) : isLoading || !data || !f ? (
        <p className="py-10 text-center text-sm text-muted-foreground">Cargando…</p>
      ) : (
        <>
          <div className="flex flex-wrap items-end gap-x-6 gap-y-4">
            <div className="space-y-1">
              <Label htmlFor="saldo" className="text-[12px] font-normal text-muted-foreground">Saldo en bancos hoy</Label>
              <div className="flex gap-2">
                <Input
                  id="saldo" inputMode="numeric" className="h-9 w-44" readOnly={!puedeEditarSaldo}
                  value={saldo ?? String(data.saldoInicial)}
                  onChange={(e) => setSaldo(e.target.value)}
                />
                {saldo !== null && (
                  <Button size="sm" disabled={guardar.isPending} onClick={() => guardar.mutate(Number(saldo.replace(/\./g, "").replace(",", ".")) || 0)}>Guardar</Button>
                )}
              </div>
              <p className="text-[12px] text-muted-foreground">{data.saldoFecha ? `Registrado el ${formatFecha(data.saldoFecha)}` : "Aún no se ha registrado."}</p>
            </div>
            <div className="space-y-1">
              <Label className="text-[12px] font-normal text-muted-foreground">Semanas</Label>
              <Select value={String(semanas)} onValueChange={(v) => setSemanas(Number(v))}>
                <SelectTrigger className="h-9 w-24"><SelectValue /></SelectTrigger>
                <SelectContent>{[4, 5, 6, 7, 8].map((n) => <SelectItem key={n} value={String(n)}>{n}</SelectItem>)}</SelectContent>
              </Select>
            </div>
            <div className="flex items-center gap-2 sm:pb-6">
              <Switch id="atrasados" checked={conAtrasados} onCheckedChange={setConAtrasados} />
              <Label htmlFor="atrasados" className="text-[13px] font-normal text-muted-foreground">Contar los cobros atrasados en esta semana</Label>
            </div>
          </div>

          <KPIFila>
            <KPI kicker="Saldo al final del horizonte" value={formatCOP(f.semanas.at(-1)?.saldo ?? data.saldoInicial)} tone={(f.semanas.at(-1)?.saldo ?? 0) < 0 ? "destructive" : "neutral"} />
            <KPI kicker={`Cobros atrasados (${f.cobrosAtrasados.movimientos.length})`} value={formatCOP(f.cobrosAtrasados.total)} tone={f.cobrosAtrasados.total ? "destructive" : "neutral"} />
            <KPI kicker={`Pagos atrasados (${f.pagosAtrasados.movimientos.length})`} value={formatCOP(f.pagosAtrasados.total)} tone={f.pagosAtrasados.total ? "destructive" : "neutral"} />
          </KPIFila>

          {f.primeraNegativa && (
            <p className="max-w-3xl border-l-2 border-destructive py-1 pl-4 text-sm text-destructive">
              La caja queda en negativo la semana del {formatFecha(f.primeraNegativa.desde)} ({formatCOP(f.primeraNegativa.saldo)}). Toca mover pagos o adelantar cobros.
            </p>
          )}

          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-border text-left text-[12px] text-muted-foreground">
                  <th className="h-9 px-2 font-medium">Semana</th>
                  <th className="h-9 px-2 text-right font-medium">Cobros</th>
                  <th className="h-9 px-2 text-right font-medium">Pagos</th>
                  <th className="h-9 px-2 text-right font-medium">Neto</th>
                  <th className="h-9 px-2 text-right font-medium">Saldo</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border border-b border-border">
                {f.semanas.map((s) => (
                  <Fragment key={s.desde}>
                    <tr className="cursor-pointer hover:bg-muted/40" onClick={() => setAbierta(abierta === s.desde ? null : s.desde)}>
                      <td className="px-2 py-2.5">
                        <span className="inline-flex items-center gap-1">
                          <ChevronDown className={cn("h-4 w-4 transition-transform", abierta === s.desde && "rotate-180")} />
                          {formatFecha(s.desde)} – {formatFecha(s.hasta)}
                        </span>
                      </td>
                      <td className="px-2 py-2.5 text-right tabular-nums">{formatCOP(s.cobros)}</td>
                      <td className="px-2 py-2.5 text-right tabular-nums">{formatCOP(s.pagos)}</td>
                      <td className={cn("px-2 py-2.5 text-right tabular-nums", s.neto < 0 && "text-destructive")}>{formatCOP(s.neto)}</td>
                      <td className={cn("px-2 py-2.5 text-right font-medium tabular-nums", s.saldo < 0 && "text-destructive")}>{formatCOP(s.saldo)}</td>
                    </tr>
                    {abierta === s.desde && (
                      <tr>
                        <td colSpan={5} className="pb-3 pl-8 pr-2">
                          {s.movimientos.length ? <Movimientos lista={s.movimientos} /> : <p className="text-[13px] text-muted-foreground">Sin movimientos esta semana.</p>}
                        </td>
                      </tr>
                    )}
                  </Fragment>
                ))}
              </tbody>
            </table>
          </div>

          {f.cobrosAtrasados.movimientos.length > 0 && (
            <section className="space-y-2">
              <h2 className="text-[15px] font-semibold">Cobros atrasados {conAtrasados ? "(contados en esta semana)" : "(no contados)"}</h2>
              <Movimientos lista={f.cobrosAtrasados.movimientos} />
            </section>
          )}
          {(f.despues.cobros > 0 || f.despues.pagos > 0) && (
            <p className="text-[12px] text-muted-foreground">
              Después de estas {semanas} semanas: cobros por {formatCOP(f.despues.cobros)} y pagos por {formatCOP(f.despues.pagos)}.
            </p>
          )}
          <p className="text-[12px] text-muted-foreground">
            Cobros: cuotas aún sin facturar (en su fecha límite) y facturas con saldo (en su vencimiento o en la fecha que prometió el cliente).
            Pagos: cuentas por pagar pendientes en su fecha programada y la nómina: liquidaciones sin pagar, turnos aún sin liquidar (estimados con la regla de la liquidación, pagados {dias} días después del cierre de la quincena) y la nómina fija mensual que se escribe en Parámetros.
          </p>
        </>
      )}
    </div>
  );
}

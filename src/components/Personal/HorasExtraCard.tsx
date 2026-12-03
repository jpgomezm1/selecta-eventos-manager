import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Clock, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { aplicarHorasExtra, previaHorasExtra } from "@/integrations/supabase/apiAsistencia";
import { confirmar } from "@/lib/confirmar";
import { mensajeError } from "@/lib/errores";
import { formatCOP } from "@/lib/formato";
import { useParametro } from "@/hooks/useParametro";

const horas = (n: number) => `${String(n).replace(".", ",")} h`;

/**
 * F2.1.7 · horas extra con la salida real: previa por persona y, al aplicar,
 * un consumo por cargo al cliente (precio de lista) y el pago extra a cada uno.
 */
export function HorasExtraCard({ eventoId }: { eventoId: string }) {
  const qc = useQueryClient();
  const [ver, setVer] = useState(false);
  const tolerancia = Number(useParametro("hora_extra_tolerancia_min", 15));
  const fraccion = Number(useParametro("hora_extra_fraccion_min", 30));
  const previa = useQuery({ queryKey: ["horas-extra", eventoId], queryFn: () => previaHorasExtra(eventoId), enabled: ver });

  const aplicar = useMutation({
    mutationFn: () => aplicarHorasExtra(eventoId),
    onSuccess: (r) => {
      toast.success(
        r.asume === "selecta" ? `Pago extra al personal: ${formatCOP(r.pago_personal)} · las asume Selecta (decisión de Finanzas)` : r.cargos ? `Cargado al cliente: ${formatCOP(r.cobro_cliente)} · pago extra al personal: ${formatCOP(r.pago_personal)} · Finanzas confirma si se cobra` : "Sin horas extra para cobrar"
      );
      if (r.sin_precio.length) toast.warning(`Sin precio por hora (cárgalo como consumo con motivo): ${r.sin_precio.join(", ")}`);
      qc.invalidateQueries({ queryKey: ["horas-extra", eventoId] });
    },
    onError: (e) => toast.error("No se pudo aplicar", { description: mensajeError(e) }),
  });

  const con = (previa.data ?? []).filter((p) => p.horas_extra > 0);
  const cobro = con.reduce((s, p) => s + p.horas_extra * (p.precio_hora_cliente ?? 0), 0);
  const pago = con.reduce((s, p) => s + p.pago_extra, 0);
  const sinSalida = (previa.data ?? []).filter((p) => !p.salida).length;

  return (
    <section className="space-y-3">
      <div className="flex items-center justify-between gap-2">
        <h2 className="flex items-center gap-2 text-[15px] font-semibold text-foreground"><Clock className="h-4 w-4 text-muted-foreground" />Horas extra</h2>
        {!ver && <Button size="sm" variant="outline" className="h-11 sm:h-9" onClick={() => setVer(true)}>Calcular</Button>}
      </div>
      {ver &&
        (previa.error ? (
          <p className="text-sm text-destructive">{mensajeError(previa.error)}</p>
        ) : previa.isLoading ? (
          <p className="text-sm text-muted-foreground">Calculando…</p>
        ) : (
          <>
            <p className="text-[12.5px] text-muted-foreground">
              Cuenta desde la hora cotizada; los primeros {tolerancia} min no cuentan y se redondea en bloques de {fraccion} min.
              {sinSalida > 0 && ` ${sinSalida} sin salida registrada (no suman).`}
            </p>
            {con.length === 0 ? (
              <p className="text-sm text-muted-foreground">Nadie se pasó de la hora cotizada.</p>
            ) : (
              <div className="divide-y divide-border border-y border-border text-sm">
                {con.map((p) => (
                  <div key={p.evento_personal_id} className="flex items-center justify-between gap-2 py-2.5">
                    <span className="min-w-0">
                      {p.nombre}
                      <span className="block text-xs text-muted-foreground">{p.cargo}{!p.cupo_id && " · sin cargo cotizado: no se cobra"}</span>
                    </span>
                    <span className="shrink-0 tabular-nums">{horas(p.horas_extra)}</span>
                  </div>
                ))}
              </div>
            )}
            {con.length > 0 && (
              <div className="space-y-2 border-t border-border pt-2">
                <p className="flex justify-between text-sm"><span>Cobro al cliente</span><span className="tabular-nums">{formatCOP(cobro)}</span></p>
                <p className="flex justify-between text-sm"><span>Pago extra al personal</span><span className="tabular-nums">{formatCOP(pago)}</span></p>
              </div>
            )}
            <Button
              className="h-11 w-full"
              disabled={aplicar.isPending}
              onClick={async () => {
                if (await confirmar({ title: con.length ? `¿Cargar ${formatCOP(cobro)} de horas extra al cliente?` : "¿Aplicar sin horas extra?", description: "Al equipo se le paga en la liquidación. Al cliente se le carga como consumo, salvo que Finanzas decida que lo asume Selecta. Si corriges una hora y vuelves a aplicar, se actualiza.", confirmText: "Aplicar" }))
                  aplicar.mutate();
              }}
            >
              {aplicar.isPending && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
              Aplicar al cliente y a la liquidación
            </Button>
          </>
        ))}
    </section>
  );
}

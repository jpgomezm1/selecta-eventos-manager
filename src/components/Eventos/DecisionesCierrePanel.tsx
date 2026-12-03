import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { useCan } from "@/hooks/useCan";
import { mensajeError } from "@/lib/errores";
import { formatCOP, formatNumero } from "@/lib/formato";
import { CAUSA_COMPRA } from "@/integrations/supabase/apiNovedades";
import { decidirCompraEmergencia, decidirHorasExtra, decisionesCierre } from "@/integrations/supabase/apiCierre";

/**
 * Sobrecostos del evento que decide Finanzas (2026-12-03): horas extra y compras durante el evento.
 * Al equipo las horas extra siempre se le pagan; lo que se decide es si se le trasladan al cliente
 * o las asume Selecta (quedan como costo del evento).
 */
export function DecisionesCierrePanel({ eventoId }: { eventoId: string }) {
  const can = useCan();
  const decide = can(["admin", "finanzas"]);
  const qc = useQueryClient();
  const { data, isLoading } = useQuery({ queryKey: ["decisiones-cierre", eventoId], queryFn: () => decisionesCierre(eventoId) });

  const refrescar = () => {
    for (const k of ["decisiones-cierre", "reporte-facturacion", "rentabilidad-evento", "horas-extra", "compras-emergencia"]) {
      qc.invalidateQueries({ queryKey: [k, eventoId] });
    }
  };
  const horas = useMutation({
    mutationFn: (alCliente: boolean) => decidirHorasExtra(eventoId, alCliente),
    onSuccess: (_d, alCliente) => {
      toast.success(alCliente ? "Las horas extra se le cobran al cliente" : "Las horas extra las asume Selecta");
      refrescar();
    },
    onError: (e) => toast.error("No se pudo guardar", { description: mensajeError(e) }),
  });
  const compra = useMutation({
    mutationFn: ({ id, alCliente }: { id: string; alCliente: boolean }) => decidirCompraEmergencia(id, alCliente),
    onSuccess: (_d, v) => {
      toast.success(v.alCliente ? "La compra se le cobra al cliente" : "La compra la asume Selecta");
      refrescar();
    },
    onError: (e) => toast.error("No se pudo guardar", { description: mensajeError(e) }),
  });

  if (isLoading) return <p className="text-[13px] text-muted-foreground">Cargando…</p>;
  if (!data) return null;
  const hx = data.horas_extra;
  const editable = decide && !data.facturado;
  const hayHoras = Number(hx.horas) > 0;

  if (!hayHoras && data.compras.length === 0) {
    return <p className="text-[13px] text-muted-foreground">Sin horas extra ni compras durante el evento.</p>;
  }

  return (
    <div className="space-y-5 text-[13px]">
      {hayHoras && (
        <div className="space-y-2">
          <p className="font-medium text-foreground">Horas extra</p>
          <p className="text-muted-foreground">
            {formatNumero(hx.horas)} h de {hx.personas} {hx.personas === 1 ? "persona" : "personas"} · al equipo se le pagan{" "}
            {formatCOP(hx.pago_personal)}
          </p>
          <EstadoDecision
            decidido={hx.asume !== null}
            alCliente={hx.asume !== "selecta"}
            textoCliente={`Se le cobran al cliente${hx.cobro_cliente > 0 ? `: ${formatCOP(hx.cobro_cliente)}` : ""}`}
            textoSelecta="Las asume Selecta: no se le cobran al cliente"
          />
          {editable && (
            <Botones
              alCliente={hx.asume === null ? null : hx.asume === "cliente"}
              pendiente={horas.isPending}
              onElegir={(v) => horas.mutate(v)}
            />
          )}
        </div>
      )}

      {data.compras.length > 0 && (
        <div className="space-y-3">
          <p className="font-medium text-foreground">Compras durante el evento</p>
          {data.compras.map((c) => (
            <div key={c.id} className="space-y-1.5 border-t border-border pt-2 first-of-type:border-t-0 first-of-type:pt-0">
              <p className="flex flex-wrap justify-between gap-2">
                <span className="text-foreground">{c.descripcion}{c.proveedor ? ` · ${c.proveedor}` : ""}</span>
                <span className="tabular-nums text-foreground">{formatCOP(c.monto)}</span>
              </p>
              <p className="text-muted-foreground">Causa: {CAUSA_COMPRA[c.causa] ?? c.causa}</p>
              <EstadoDecision
                decidido={c.decidido}
                alCliente={c.al_cliente}
                textoCliente="Se le cobra al cliente"
                textoSelecta="La asume Selecta: costo del evento"
              />
              {editable && (
                <Botones
                  alCliente={c.decidido ? c.al_cliente : null}
                  pendiente={compra.isPending}
                  onElegir={(v) => compra.mutate({ id: c.id, alCliente: v })}
                />
              )}
            </div>
          ))}
        </div>
      )}
      {decide && data.facturado && <p className="text-muted-foreground">El evento ya está facturado: no se puede cambiar.</p>}
    </div>
  );
}

function EstadoDecision({
  decidido,
  alCliente,
  textoCliente,
  textoSelecta,
}: {
  decidido: boolean;
  alCliente: boolean;
  textoCliente: string;
  textoSelecta: string;
}) {
  return (
    <p className={decidido ? "text-foreground/80" : "text-warning"}>
      {alCliente ? textoCliente : textoSelecta}
      {decidido ? " · decidido por Finanzas" : " · falta que Finanzas lo confirme"}
    </p>
  );
}

function Botones({
  alCliente,
  pendiente,
  onElegir,
}: {
  alCliente: boolean | null;
  pendiente: boolean;
  onElegir: (alCliente: boolean) => void;
}) {
  return (
    <div className="flex flex-wrap gap-2">
      <Button size="sm" variant={alCliente === true ? "default" : "outline"} disabled={pendiente} onClick={() => onElegir(true)}>
        Cobrar al cliente
      </Button>
      <Button size="sm" variant={alCliente === false ? "default" : "outline"} disabled={pendiente} onClick={() => onElegir(false)}>
        Lo asume Selecta
      </Button>
    </div>
  );
}

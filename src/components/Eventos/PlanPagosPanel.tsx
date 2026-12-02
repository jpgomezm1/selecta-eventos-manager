import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Card } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { supabase } from "@/integrations/supabase/client";
import { useCan } from "@/hooks/useCan";
import { mensajeError } from "@/lib/errores";
import { formatCOP, formatFecha } from "@/lib/formato";
import { confirmar } from "@/lib/confirmar";

type Cuota = {
  id: string;
  tipo: "anticipo" | "saldo" | "cuota" | "credito" | "cierre";
  monto: number;
  fecha_limite: string;
  estado: "pendiente" | "pagada" | "vencida" | "anulada";
  pagado: number;
};

// "cierre": lo que se cobra de más al cierre (cambios del evento, menaje roto, su IVA); se recalcula solo.
const TIPO: Record<Cuota["tipo"], string> = { anticipo: "Anticipo", saldo: "Saldo", cuota: "Cuota", credito: "Crédito", cierre: "Cobro de cierre" };
const ESTADO: Record<Cuota["estado"], { label: string; clase: string }> = {
  pendiente: { label: "Pendiente", clase: "border-warning/40 text-warning" },
  pagada: { label: "Pagada", clase: "border-primary/40 text-primary" },
  vencida: { label: "Vencida", clase: "border-destructive/40 text-destructive" },
  anulada: { label: "Anulada", clase: "text-muted-foreground" },
};

async function listCuotas(eventoId: string): Promise<Cuota[]> {
  const { data, error } = await supabase
    .from("evento_cuotas")
    .select("id, tipo, monto, fecha_limite, estado, factura_abonos(monto)")
    .eq("evento_id", eventoId)
    .order("fecha_limite");
  if (error) throw error;
  return (data ?? []).map((q) => ({
    ...(q as unknown as Cuota),
    monto: Number(q.monto),
    pagado: ((q as unknown as { factura_abonos?: { monto: number }[] }).factura_abonos ?? []).reduce((s, a) => s + Number(a.monto), 0),
  }));
}

/** Plan de pagos del evento (F0.5.4) y pagos contra cuotas, sin esperar la factura (F0.5.5). */
export function PlanPagosPanel({ eventoId }: { eventoId: string }) {
  const qc = useQueryClient();
  const can = useCan();
  const puedeCobrar = can(["admin", "finanzas", "comercial"]);
  const puedeRegenerar = can(["admin", "finanzas"]);
  const clave = ["evento-cuotas", eventoId];
  const { data: cuotas = [], isLoading } = useQuery({ queryKey: clave, queryFn: () => listCuotas(eventoId) });
  const [pagando, setPagando] = useState<Cuota | null>(null);
  const [monto, setMonto] = useState("");
  const [referencia, setReferencia] = useState("");

  const invalidar = () => {
    qc.invalidateQueries({ queryKey: clave });
    qc.invalidateQueries({ queryKey: ["reporte-facturacion", eventoId] });
  };

  const pagar = useMutation({
    mutationFn: async () => {
      const { error } = await supabase.from("factura_abonos").insert({
        cuota_id: pagando!.id,
        fecha: new Date().toISOString().slice(0, 10),
        monto: Number(monto.replace(/\D/g, "")),
        metodo: "Transferencia",
        referencia: referencia.trim() || null,
      });
      if (error) throw error;
    },
    onSuccess: () => {
      invalidar();
      toast.success("Pago registrado");
      setPagando(null);
      setMonto("");
      setReferencia("");
    },
    onError: (e) => toast.error("No se pudo registrar", { description: mensajeError(e) }),
  });

  const regenerar = useMutation({
    mutationFn: async () => {
      const { error } = await supabase.rpc("fn_generar_cuotas_evento", { p_evento_id: eventoId });
      if (error) throw error;
    },
    onSuccess: () => {
      invalidar();
      toast.success("Plan de pagos recalculado");
    },
    onError: (e) => toast.error("No se pudo recalcular", { description: mensajeError(e) }),
  });

  const total = cuotas.filter((q) => q.estado !== "anulada").reduce((s, q) => s + q.monto, 0);
  const pagado = cuotas.reduce((s, q) => s + q.pagado, 0);
  const sinPagos = cuotas.every((q) => q.pagado === 0);
  const saldoCuota = pagando ? pagando.monto - pagando.pagado : 0;

  return (
    <Card className="space-y-4 p-5">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <div>
          <span className="kicker">Plan de pagos</span>
          <p className="text-sm text-muted-foreground tabular-nums">
            Pagado {formatCOP(pagado)} de {formatCOP(total)}
          </p>
        </div>
        {puedeRegenerar && sinPagos && (
          <Button
            variant="outline"
            size="sm"
            disabled={regenerar.isPending}
            onClick={async () => {
              if (
                await confirmar({
                  title: "¿Recalcular el plan de pagos?",
                  description: "Se rehace con el total actual y las condiciones del cliente.",
                  confirmText: "Recalcular",
                })
              )
                regenerar.mutate();
            }}
          >
            Recalcular
          </Button>
        )}
      </div>

      {isLoading ? (
        <p className="text-sm text-muted-foreground">Cargando…</p>
      ) : cuotas.length === 0 ? (
        <p className="text-sm text-muted-foreground">
          Este evento no tiene plan de pagos (el total cotizado es $ 0 o se creó antes de las cuotas).
        </p>
      ) : (
        <ul className="divide-y divide-border">
          {cuotas.map((q) => (
            <li key={q.id} className="flex flex-wrap items-center gap-3 py-3">
              <div className="min-w-[8rem] flex-1">
                <p className="font-medium text-foreground">{TIPO[q.tipo]}</p>
                <p className="text-xs text-muted-foreground">Vence {formatFecha(q.fecha_limite)}</p>
              </div>
              <div className="text-right tabular-nums">
                <p className="font-medium">{formatCOP(q.monto)}</p>
                {q.pagado > 0 && q.estado !== "pagada" && (
                  <p className="text-xs text-muted-foreground">abonado {formatCOP(q.pagado)}</p>
                )}
              </div>
              <Badge variant="outline" className={ESTADO[q.estado].clase}>
                {ESTADO[q.estado].label}
              </Badge>
              {puedeCobrar && q.estado !== "pagada" && q.estado !== "anulada" && (
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => {
                    setPagando(q);
                    setMonto(String(q.monto - q.pagado));
                  }}
                >
                  Registrar pago
                </Button>
              )}
            </li>
          ))}
        </ul>
      )}

      <Dialog open={pagando != null} onOpenChange={(o) => !o && setPagando(null)}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Pago de {pagando ? TIPO[pagando.tipo].toLowerCase() : ""}</DialogTitle>
            <DialogDescription>
              Saldo de esta cuota: {formatCOP(saldoCuota)}. Cuando se emita la factura del evento, el pago pasa a ella.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-4">
            <div className="space-y-2">
              <Label htmlFor="pago-monto">Monto *</Label>
              <Input id="pago-monto" inputMode="numeric" value={monto} onChange={(e) => setMonto(e.target.value)} />
            </div>
            <div className="space-y-2">
              <Label htmlFor="pago-ref">Referencia</Label>
              <Input
                id="pago-ref"
                placeholder="Número de transferencia o recibo"
                value={referencia}
                onChange={(e) => setReferencia(e.target.value)}
              />
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setPagando(null)}>
              Cancelar
            </Button>
            <Button onClick={() => pagar.mutate()} disabled={!(Number(monto.replace(/\D/g, "")) > 0) || pagar.isPending}>
              Registrar pago
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </Card>
  );
}

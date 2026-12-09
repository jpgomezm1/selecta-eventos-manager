import { useEffect, useMemo, useState } from "react";
import { CampoFecha } from "@/components/Forms/CampoFecha";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Loader2 } from "lucide-react";
import { toast } from "sonner";

import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { registrarPagoVarias } from "@/integrations/supabase/apiCartera";
import type { FacturaCartera } from "@/types/cartera";
import { mensajeError } from "@/lib/errores";
import { formatCOP, formatFecha } from "@/lib/formato";
import { repartirPago } from "@/lib/repartirPago";
import { hoyISO } from "./formato";

const METODOS = ["Transferencia", "Consignación", "Efectivo", "Cheque", "Otro"];
const num = (s: string) => Number(String(s).replace(/[^\d.]/g, "")) || 0;

/**
 * Un pago que cubre varias facturas del mismo cliente (B1). Se elige el cliente, se marcan las
 * facturas y lo recibido se reparte de la más vieja a la más nueva (se puede corregir a mano).
 * Desde la conciliación llega con lo que dice el banco y el reparto tiene que dar exacto.
 */
export default function PagoVariasFacturasDialog({
  abierto,
  facturas,
  prellenar,
  onClose,
  onRegistrado,
}: {
  abierto: boolean;
  /** Facturas de la cartera (las abiertas se filtran aquí). */
  facturas: FacturaCartera[];
  prellenar?: { fecha: string; recibido: number; referencia: string };
  onClose: () => void;
  onRegistrado?: (pagoGrupo: string) => void;
}) {
  const qc = useQueryClient();
  const [clienteId, setClienteId] = useState("");
  const [fecha, setFecha] = useState(hoyISO());
  const [recibido, setRecibido] = useState("");
  const [metodo, setMetodo] = useState(METODOS[0]);
  const [referencia, setReferencia] = useState("");
  const [montos, setMontos] = useState<Record<string, string>>({});

  useEffect(() => {
    if (!abierto) return;
    setClienteId("");
    setMontos({});
    setFecha(prellenar?.fecha ?? hoyISO());
    setRecibido(prellenar ? String(Math.round(prellenar.recibido)) : "");
    setReferencia(prellenar?.referencia ?? "");
    setMetodo(METODOS[0]);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- se reinicia al abrir
  }, [abierto]);

  const abiertas = useMemo(() => facturas.filter((f) => !f.anulada && f.saldo > 0.5), [facturas]);
  const clientes = useMemo(() => {
    const m = new Map<string, { id: string; nombre: string; n: number }>();
    for (const f of abiertas) {
      const c = m.get(f.cliente_id) ?? { id: f.cliente_id, nombre: f.cliente_nombre, n: 0 };
      c.n += 1;
      m.set(f.cliente_id, c);
    }
    return [...m.values()].filter((c) => c.n >= 1).sort((a, b) => a.nombre.localeCompare(b.nombre, "es"));
  }, [abiertas]);
  const delCliente = useMemo(
    () => abiertas.filter((f) => f.cliente_id === clienteId).sort((a, b) => a.fecha_emision.localeCompare(b.fecha_emision)),
    [abiertas, clienteId]
  );

  const elegido = (id: string) => montos[id] !== undefined;
  const aplicado = delCliente.reduce((a, f) => a + (elegido(f.id) ? num(montos[f.id]) : 0), 0);
  const total = num(recibido);
  const excedidas = delCliente.filter((f) => elegido(f.id) && num(montos[f.id]) > f.saldo + 0.5);
  const empresas = new Set(delCliente.filter((f) => elegido(f.id) && num(montos[f.id]) > 0).map((f) => f.empresa_emisora_id));
  const cuadra = Math.abs(aplicado - total) <= 1;
  const valido = total > 0 && aplicado > 0 && cuadra && excedidas.length === 0 && empresas.size === 1;

  const repartir = (ids: string[]) => {
    const { montos: m } = repartirPago(total, delCliente.filter((f) => ids.includes(f.id)));
    setMontos(Object.fromEntries(Object.entries(m).map(([k, v]) => [k, String(v)])));
  };
  const alternar = (f: FacturaCartera, on: boolean) => {
    const ids = delCliente.filter((x) => (x.id === f.id ? on : elegido(x.id))).map((x) => x.id);
    if (total > 0) repartir(ids);
    else setMontos(Object.fromEntries(ids.map((id) => [id, montos[id] ?? ""])));
  };

  const guardar = useMutation({
    mutationFn: () =>
      registrarPagoVarias({
        fecha,
        metodo,
        referencia,
        lineas: delCliente
          .filter((f) => elegido(f.id) && num(montos[f.id]) > 0)
          .map((f) => ({ factura_id: f.id, recibido: num(montos[f.id]) })),
      }),
    onSuccess: (grupo) => {
      qc.invalidateQueries({ queryKey: ["cartera-facturas"] });
      qc.invalidateQueries({ queryKey: ["cartera-resumen"] });
      qc.invalidateQueries({ queryKey: ["cartera-abonos"] });
      if (onRegistrado) onRegistrado(grupo);
      else {
        toast.success("Pago registrado en varias facturas");
        onClose();
      }
    },
    onError: (e) => toast.error("No se pudo registrar", { description: mensajeError(e) }),
  });

  return (
    <Dialog open={abierto} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-h-[92vh] max-w-2xl overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Pago de varias facturas</DialogTitle>
          <DialogDescription>
            Una sola transferencia del cliente repartida entre sus facturas. Las retenciones se registran después en cada factura.
          </DialogDescription>
        </DialogHeader>

        <div className="grid gap-3 sm:grid-cols-[130px_minmax(0,1fr)_150px]">
          <div>
            <Label htmlFor="pv-fecha" className="text-xs text-muted-foreground">Fecha</Label>
            <CampoFecha id="pv-fecha" value={fecha} onChange={(v) => setFecha(v)} />
          </div>
          <div>
            <Label htmlFor="pv-recibido" className="text-xs text-muted-foreground">Llegó al banco</Label>
            <Input
              id="pv-recibido"
              inputMode="numeric"
              value={recibido}
              disabled={Boolean(prellenar)}
              onChange={(e) => setRecibido(e.target.value)}
            />
          </div>
          <div>
            <Label htmlFor="pv-metodo" className="text-xs text-muted-foreground">Método</Label>
            <select
              id="pv-metodo"
              value={metodo}
              onChange={(e) => setMetodo(e.target.value)}
              className="h-10 w-full rounded-md border border-input bg-background px-2 text-sm"
            >
              {METODOS.map((m) => (
                <option key={m} value={m}>{m}</option>
              ))}
            </select>
          </div>
        </div>
        <div>
          <Label htmlFor="pv-ref" className="text-xs text-muted-foreground">Referencia (opcional)</Label>
          <Input id="pv-ref" value={referencia} onChange={(e) => setReferencia(e.target.value)} />
        </div>
        <div>
          <Label htmlFor="pv-cliente" className="text-xs text-muted-foreground">Cliente</Label>
          <select
            id="pv-cliente"
            value={clienteId}
            onChange={(e) => {
              setClienteId(e.target.value);
              setMontos({});
            }}
            className="h-10 w-full rounded-md border border-input bg-background px-2 text-sm"
          >
            <option value="">Elige el cliente…</option>
            {clientes.map((c) => (
              <option key={c.id} value={c.id}>
                {c.nombre} ({c.n} {c.n === 1 ? "factura abierta" : "facturas abiertas"})
              </option>
            ))}
          </select>
        </div>

        {clienteId && (
          <div className="rounded-md border border-border">
            <div className="flex items-center justify-between border-b border-border px-3 py-2">
              <span className="kicker">Facturas abiertas</span>
              {total > 0 && (
                <Button size="sm" variant="ghost" className="h-7 text-[12px]" onClick={() => repartir(delCliente.map((f) => f.id))}>
                  Repartir de la más vieja a la más nueva
                </Button>
              )}
            </div>
            <ul className="divide-y divide-border">
              {delCliente.map((f) => (
                <li key={f.id} className="flex flex-wrap items-center gap-3 px-3 py-2">
                  <Checkbox
                    checked={elegido(f.id)}
                    onCheckedChange={(v) => alternar(f, v === true)}
                    aria-label={`Incluir la factura ${f.numero}`}
                  />
                  <span className="min-w-0 flex-1 text-sm">
                    {f.numero} <span className="text-muted-foreground">· {formatFecha(f.fecha_emision)} · saldo {formatCOP(f.saldo)}</span>
                  </span>
                  {elegido(f.id) && (
                    <Input
                      aria-label={`Valor para ${f.numero}`}
                      className="h-8 w-36 text-right"
                      inputMode="numeric"
                      value={montos[f.id]}
                      onChange={(e) => setMontos({ ...montos, [f.id]: e.target.value })}
                    />
                  )}
                </li>
              ))}
            </ul>
          </div>
        )}

        {clienteId && aplicado > 0 && (
          <p className={`text-sm ${valido ? "text-muted-foreground" : "text-destructive"}`}>
            {excedidas.length > 0
              ? `A ${excedidas.map((f) => f.numero).join(", ")} le estás poniendo más que su saldo.`
              : empresas.size > 1
              ? "Elegiste facturas de empresas distintas: el pago llega a una sola cuenta."
              : cuadra
              ? `Se aplican ${formatCOP(aplicado)} a ${delCliente.filter((f) => elegido(f.id) && num(montos[f.id]) > 0).length} facturas.`
              : `Repartiste ${formatCOP(aplicado)} y llegaron ${formatCOP(total)}: ${aplicado > total ? "sobran" : "faltan"} ${formatCOP(Math.abs(total - aplicado))}.`}
          </p>
        )}

        <DialogFooter>
          <Button variant="ghost" onClick={onClose}>Cerrar</Button>
          <Button disabled={!valido || guardar.isPending} onClick={() => guardar.mutate()}>
            {guardar.isPending && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
            Registrar pago
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

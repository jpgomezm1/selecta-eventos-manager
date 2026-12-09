import { useMemo, useState } from "react";
import { CampoFecha } from "@/components/Forms/CampoFecha";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { FileUp, Loader2 } from "lucide-react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  datosPagoProveedor,
  pagarCxpVarias,
  subirSoportePago,
  type LineaPagoCxp,
} from "@/integrations/supabase/apiCuentasPorPagar";
import { mensajeError } from "@/lib/errores";
import { formatCOP, formatFecha } from "@/lib/formato";
import {
  LABEL_RETENCION,
  TIPOS_RETENCION,
  baseRetencion,
  netoAPagar,
  repartirNotasCredito,
  valorRetencion,
  type TipoRetencion,
} from "@/lib/pagoProveedor";

const num = (s: string) => Number(String(s).replace(/\./g, "").replace(",", ".")) || 0;
const hoyISO = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
};

interface EstadoLinea {
  incluir: boolean;
  /** null = pagar lo que falta; texto = pago parcial escrito a mano. */
  pago: string | null;
  ret: Record<TipoRetencion, { on: boolean; tarifa: string; base: string | null }>;
}

/**
 * Pago a un proveedor (B2): una sola transferencia por una o varias de sus cuentas, completa o por
 * partes, con las retenciones que practica Selecta y las notas crédito que se descuentan.
 */
export default function PagoProveedorDialog({
  proveedorId,
  proveedor,
  cxpInicial,
  onClose,
}: {
  proveedorId: string;
  proveedor: string;
  cxpInicial: string;
  onClose: () => void;
}) {
  const qc = useQueryClient();
  const { data, isLoading, error } = useQuery({ queryKey: ["pago-proveedor", proveedorId], queryFn: () => datosPagoProveedor(proveedorId) });
  const [fecha, setFecha] = useState(hoyISO());
  const [metodo, setMetodo] = useState("transferencia");
  const [referencia, setReferencia] = useState("");
  const [soporte, setSoporte] = useState<File | null>(null);
  const [lineas, setLineas] = useState<Record<string, EstadoLinea>>({});
  const [usarNc, setUsarNc] = useState<Record<string, boolean>>({});

  const linea = (id: string): EstadoLinea =>
    lineas[id] ?? {
      incluir: id === cxpInicial,
      pago: null,
      ret: Object.fromEntries(
        TIPOS_RETENCION.map((t) => [t, { on: data?.tarifas[t] != null, tarifa: data?.tarifas[t] != null ? String(data.tarifas[t]) : "", base: null }])
      ) as EstadoLinea["ret"],
    };
  const cambiar = (id: string, f: (l: EstadoLinea) => EstadoLinea) => setLineas((s) => ({ ...s, [id]: f(linea(id)) }));

  const cuentas = useMemo(() => data?.cuentas ?? [], [data]);
  const elegidas = cuentas.filter((c) => linea(c.id).incluir);
  const nc = repartirNotasCredito(
    elegidas,
    (data?.notas_credito ?? []).filter((x) => usarNc[x.id])
  );

  const calculo = elegidas.map((c) => {
    const l = linea(c.id);
    const ncMonto = (nc[c.id] ?? []).reduce((a, x) => a + x.monto, 0);
    const ret = Object.fromEntries(
      TIPOS_RETENCION.map((t) => {
        const r = l.ret[t];
        const base = r.base != null ? num(r.base) : baseRetencion(c, t);
        return [t, { base, valor: r.on ? valorRetencion(base, Number(r.tarifa.replace(",", ".")) || 0) : 0 }];
      })
    ) as Record<TipoRetencion, { base: number; valor: number }>;
    const retenido = TIPOS_RETENCION.reduce((a, t) => a + ret[t].valor, 0);
    const neto = netoAPagar(c.saldo, ncMonto, retenido);
    const pago = l.pago == null ? neto : num(l.pago);
    return { c, ncMonto, ret, retenido, neto, pago, excede: pago > neto + 0.5 || ncMonto + retenido > c.saldo + 0.5 };
  });
  const total = calculo.reduce((a, x) => a + x.pago, 0);
  const algo = calculo.some((x) => x.pago > 0 || x.retenido > 0 || x.ncMonto > 0);
  const valido = elegidas.length > 0 && algo && !calculo.some((x) => x.excede);

  const guardar = useMutation({
    mutationFn: async () => {
      const lineasPago: LineaPagoCxp[] = calculo.map((x) => ({
        cxp_id: x.c.id,
        pago: x.pago,
        notas_credito: nc[x.c.id],
        ...Object.fromEntries(TIPOS_RETENCION.filter((t) => x.ret[t].valor > 0).map((t) => [t, { valor: x.ret[t].valor, base: x.ret[t].base || null }])),
      }));
      return pagarCxpVarias({
        fecha,
        metodo,
        referencia: referencia.trim() || null,
        soporte_path: soporte ? await subirSoportePago(soporte) : null,
        lineas: lineasPago,
      });
    },
    onSuccess: () => {
      toast.success(`Pago a ${proveedor} registrado`);
      qc.invalidateQueries({ queryKey: ["cxp"] });
      qc.invalidateQueries({ queryKey: ["pago-proveedor", proveedorId] });
      onClose();
    },
    onError: (e) => toast.error("No se pudo registrar el pago", { description: mensajeError(e) }),
  });

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-h-[92vh] max-w-2xl overflow-y-auto">
        <DialogHeader>
          <DialogTitle className="text-base">Pagar a {proveedor}</DialogTitle>
          <DialogDescription>
            Una transferencia puede cubrir varias facturas de este proveedor, completas o por partes. Las retenciones y notas crédito se descuentan de lo que sale del banco.
          </DialogDescription>
        </DialogHeader>

        {error ? (
          <p className="text-sm text-destructive">{mensajeError(error)}</p>
        ) : isLoading ? (
          <p className="py-6 text-center text-sm text-muted-foreground">Cargando…</p>
        ) : (
          <div className="space-y-4">
            <div className="grid gap-3 sm:grid-cols-3">
              <div>
                <Label htmlFor="pp-fecha" className="text-xs text-muted-foreground">Fecha del pago</Label>
                <CampoFecha id="pp-fecha" value={fecha} onChange={(v) => setFecha(v)} />
              </div>
              <div>
                <Label htmlFor="pp-metodo" className="text-xs text-muted-foreground">Método</Label>
                <select
                  id="pp-metodo"
                  value={metodo}
                  onChange={(e) => setMetodo(e.target.value)}
                  className="h-10 w-full rounded-md border border-input bg-background px-2 text-sm"
                >
                  <option value="transferencia">Transferencia</option>
                  <option value="efectivo">Efectivo</option>
                  <option value="cheque">Cheque</option>
                  <option value="otro">Otro</option>
                </select>
              </div>
              <div>
                <Label htmlFor="pp-ref" className="text-xs text-muted-foreground">Referencia (opcional)</Label>
                <Input id="pp-ref" value={referencia} onChange={(e) => setReferencia(e.target.value)} />
              </div>
            </div>

            <ul className="divide-y divide-border rounded-md border border-border">
              {cuentas.map((c) => {
                const l = linea(c.id);
                const x = calculo.find((k) => k.c.id === c.id);
                return (
                  <li key={c.id} className="space-y-2 px-3 py-2.5">
                    <div className="flex flex-wrap items-center gap-3">
                      <Checkbox
                        checked={l.incluir}
                        onCheckedChange={(v) => cambiar(c.id, (s) => ({ ...s, incluir: v === true }))}
                        aria-label={`Incluir la factura ${c.numero_factura ?? ""}`}
                      />
                      <span className="min-w-0 flex-1 text-sm">
                        {c.numero_factura ? `Factura ${c.numero_factura}` : "Sin número"}
                        <span className="text-muted-foreground">
                          {" "}· {formatFecha(c.fecha_factura)} · vence {formatFecha(c.vencimiento)} · falta {formatCOP(c.saldo)}
                          {c.pagado > 0 && ` de ${formatCOP(c.monto)}`}
                        </span>
                      </span>
                      {l.incluir && x && (
                        <Input
                          aria-label={`Pago para ${c.numero_factura ?? "la cuenta"}`}
                          className="h-8 w-36 text-right"
                          inputMode="numeric"
                          value={l.pago ?? String(x.neto)}
                          onChange={(e) => cambiar(c.id, (s) => ({ ...s, pago: e.target.value }))}
                        />
                      )}
                    </div>
                    {l.incluir && x && (
                      <div className="space-y-1.5 pl-7">
                        {TIPOS_RETENCION.map((t) => (
                          <div key={t} className="flex flex-wrap items-center gap-2 text-[13px]">
                            <Checkbox
                              checked={l.ret[t].on}
                              onCheckedChange={(v) => cambiar(c.id, (s) => ({ ...s, pago: null, ret: { ...s.ret, [t]: { ...s.ret[t], on: v === true } } }))}
                              aria-label={`Retener ${LABEL_RETENCION[t]}`}
                            />
                            <span className="w-20">{LABEL_RETENCION[t]}</span>
                            {l.ret[t].on && (
                              <>
                                <Input
                                  aria-label={`Tarifa ${LABEL_RETENCION[t]} en %`}
                                  className="h-7 w-16 text-right text-[12px]"
                                  inputMode="decimal"
                                  placeholder="%"
                                  value={l.ret[t].tarifa}
                                  onChange={(e) => cambiar(c.id, (s) => ({ ...s, pago: null, ret: { ...s.ret, [t]: { ...s.ret[t], tarifa: e.target.value } } }))}
                                />
                                <span className="text-muted-foreground">% sobre</span>
                                <Input
                                  aria-label={`Base ${LABEL_RETENCION[t]}`}
                                  className="h-7 w-28 text-right text-[12px]"
                                  inputMode="numeric"
                                  value={l.ret[t].base ?? String(x.ret[t].base)}
                                  onChange={(e) => cambiar(c.id, (s) => ({ ...s, pago: null, ret: { ...s.ret, [t]: { ...s.ret[t], base: e.target.value } } }))}
                                />
                                <span className="tabular-nums">= {formatCOP(x.ret[t].valor)}</span>
                              </>
                            )}
                          </div>
                        ))}
                        {x.ncMonto > 0 && <p className="text-[13px] text-muted-foreground">Nota crédito: −{formatCOP(x.ncMonto)}</p>}
                        {x.excede && <p className="text-[13px] text-destructive">Pasa de lo que falta por pagar ({formatCOP(x.neto)} en plata).</p>}
                        {!x.excede && x.pago < x.neto - 0.5 && (
                          <p className="text-[13px] text-muted-foreground">Pago parcial: quedan {formatCOP(x.neto - x.pago)} por pagar.</p>
                        )}
                      </div>
                    )}
                  </li>
                );
              })}
            </ul>

            {(data?.notas_credito.length ?? 0) > 0 && (
              <div className="space-y-1.5 rounded-md border border-border p-3">
                <p className="text-xs text-muted-foreground">Notas crédito de este proveedor por descontar</p>
                {data!.notas_credito.map((x) => (
                  <label key={x.id} className="flex items-center gap-2 text-sm">
                    <Checkbox checked={Boolean(usarNc[x.id])} onCheckedChange={(v) => setUsarNc((s) => ({ ...s, [x.id]: v === true }))} />
                    {x.numero} · {formatFecha(x.fecha)} · quedan {formatCOP(x.disponible)}
                  </label>
                ))}
              </div>
            )}

            <label className="inline-flex cursor-pointer items-center gap-2 rounded-md border border-input px-3 py-2 text-sm hover:bg-muted/40">
              <FileUp className="h-4 w-4" />
              {soporte ? soporte.name : "Adjuntar soporte (opcional)"}
              <input type="file" accept="image/*,application/pdf" className="hidden" onChange={(e) => setSoporte(e.target.files?.[0] ?? null)} />
            </label>

            <p className="text-sm">
              Sale del banco: <strong className="tabular-nums">{formatCOP(total)}</strong>
              {elegidas.length > 1 && <span className="text-muted-foreground"> · {elegidas.length} facturas en una transferencia</span>}
            </p>
          </div>
        )}

        <DialogFooter>
          <Button variant="ghost" onClick={onClose}>Cancelar</Button>
          <Button disabled={!valido || !fecha || guardar.isPending} onClick={() => guardar.mutate()}>
            {guardar.isPending && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}Registrar pago
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

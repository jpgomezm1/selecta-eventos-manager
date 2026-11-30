import { mensajeError } from "@/lib/errores";
import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Loader2, Trash2 } from "lucide-react";

import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Button } from "@/components/ui/button";
import { useToast } from "@/hooks/use-toast";
import { borrarAbono, listAbonos, registrarAbono, subirCertificadoRetencion, urlCertificado } from "@/integrations/supabase/apiCartera";
import { TIPO_ABONO_LABEL, type FacturaCartera, type TipoAbono } from "@/types/cartera";
import { fechaCorta, hoyISO, money } from "./formato";
import { useConfirm } from "@/hooks/useConfirm";

/**
 * Registrar un abono contra una factura.
 *
 * Muestra los abonos ya registrados en la misma pantalla a propósito: el error
 * caro acá es cargar dos veces el mismo pago, y eso pasa cuando quien registra
 * no ve lo que ya está.
 */

interface Props {
  factura: FacturaCartera | null;
  onClose: () => void;
}

const METODOS = ["Transferencia", "Consignación", "Efectivo", "Cheque", "Otro"];

export default function AbonoDialog({ factura, onClose }: Props) {
  const { toast } = useToast();
  const qc = useQueryClient();
  const [fecha, setFecha] = useState(hoyISO());
  const [monto, setMonto] = useState("");
  const [metodo, setMetodo] = useState(METODOS[0]);
  const [referencia, setReferencia] = useState("");
  // F1.5.5 · retenciones como forma de abono, con su certificado
  const [tipo, setTipo] = useState<TipoAbono>("pago");
  const [certificado, setCertificado] = useState<File | null>(null);
  const { confirm, dialog } = useConfirm();

  const { data: abonos = [], isLoading } = useQuery({
    queryKey: ["cartera-abonos", factura?.id],
    queryFn: () => listAbonos(factura!.id),
    enabled: Boolean(factura),
  });

  const refrescar = () => {
    qc.invalidateQueries({ queryKey: ["cartera-abonos", factura?.id] });
    qc.invalidateQueries({ queryKey: ["cartera-facturas"] });
    qc.invalidateQueries({ queryKey: ["cartera-resumen"] });
  };

  const crear = useMutation({
    mutationFn: async () => {
      const certificado_path = tipo !== "pago" && certificado ? await subirCertificadoRetencion(factura!.id, certificado) : null;
      await registrarAbono({
        factura_id: factura!.id,
        fecha,
        monto: Number(monto),
        metodo: tipo === "pago" ? metodo : "Retención",
        referencia: referencia.trim() || null,
        tipo,
        certificado_path,
      });
    },
    onSuccess: () => {
      refrescar();
      setMonto("");
      setReferencia("");
      setCertificado(null);
      toast({ title: tipo === "pago" ? "Abono registrado" : `${TIPO_ABONO_LABEL[tipo]} registrada` });
    },
    onError: (e: Error) =>
      toast({ title: "No se pudo registrar", description: mensajeError(e), variant: "destructive" }),
  });

  const eliminar = useMutation({
    mutationFn: (id: string) => borrarAbono(id),
    onSuccess: () => {
      refrescar();
      toast({ title: "Abono eliminado" });
    },
    onError: (e: Error) =>
      toast({ title: "No se pudo eliminar", description: mensajeError(e), variant: "destructive" }),
  });

  if (!factura) return null;

  const valor = Number(monto) || 0;
  // Saldo en vivo: la factura que llega por props es una foto de cuando se
  // abrió el diálogo y no cambia al registrar abonos. Antes eso dejaba pasar un
  // segundo abono sobre el saldo viejo (prueba E2E: saldo quedó negativo).
  const saldoActual = isLoading
    ? factura.saldo
    : Number(factura.valor_total) - abonos.reduce((a, x) => a + (Number(x.monto) || 0), 0);
  const saldoResultante = saldoActual - valor;
  const excede = valor > saldoActual + 0.005;

  return (
    <Dialog open={Boolean(factura)} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-w-2xl">
        <DialogHeader>
          <DialogTitle>Abonos de {factura.numero}</DialogTitle>
          <DialogDescription>
            {factura.cliente_nombre} · facturado {money(factura.valor_total)} · saldo actual{" "}
            <strong className="text-foreground">{money(saldoActual)}</strong>
          </DialogDescription>
        </DialogHeader>

        <div className="flex flex-wrap gap-1.5" role="group" aria-label="Tipo de abono">
          {(Object.keys(TIPO_ABONO_LABEL) as TipoAbono[]).map((t) => (
            <Button key={t} type="button" size="sm" variant={tipo === t ? "secondary" : "outline"} aria-pressed={tipo === t} onClick={() => setTipo(t)}>
              {TIPO_ABONO_LABEL[t]}
            </Button>
          ))}
        </div>
        {tipo !== "pago" && (
          <div>
            <Label htmlFor="abono-cert" className="text-xs text-muted-foreground">Certificado de retención (PDF o foto)</Label>
            <Input id="abono-cert" type="file" accept="application/pdf,image/*" onChange={(e) => setCertificado(e.target.files?.[0] ?? null)} />
            <p className="mt-1 text-xs text-muted-foreground">La retención cuenta como abono: baja el saldo del cliente que retiene.</p>
          </div>
        )}

        <div className="grid gap-3 sm:grid-cols-[130px_minmax(0,1fr)_150px]">
          <div>
            <Label className="text-xs text-muted-foreground">Fecha</Label>
            <Input type="date" value={fecha} onChange={(e) => setFecha(e.target.value)} />
          </div>
          <div>
            <Label className="text-xs text-muted-foreground">Monto</Label>
            <Input
              value={monto}
              onChange={(e) => setMonto(e.target.value)}
              placeholder="1500000"
              inputMode="numeric"
            />
          </div>
          <div>
            <Label className="text-xs text-muted-foreground">Método</Label>
            <select
              value={metodo}
              disabled={tipo !== "pago"}
              onChange={(e) => setMetodo(e.target.value)}
              className="h-10 w-full rounded-md border border-input bg-background px-2 text-sm"
            >
              {METODOS.map((m) => (
                <option key={m} value={m}>
                  {m}
                </option>
              ))}
            </select>
          </div>
        </div>

        <div>
          <Label className="text-xs text-muted-foreground">Referencia (opcional)</Label>
          <Input
            value={referencia}
            onChange={(e) => setReferencia(e.target.value)}
            placeholder="Número de transferencia, comprobante…"
          />
        </div>

        {valor > 0 && (
          <p className={`text-sm ${excede ? "text-destructive" : "text-muted-foreground"}`}>
            {excede ? (
              <>
                Este abono excede el saldo en{" "}
                <strong>{money(valor - saldoActual)}</strong>. Revisa el monto o la factura.
              </>
            ) : (
              <>
                La factura quedaría en{" "}
                <strong className="text-foreground">{money(saldoResultante)}</strong>
                {saldoResultante < 0.005 && " — saldada"}
              </>
            )}
          </p>
        )}

        <div className="rounded-md border border-border">
          <div className="border-b border-border px-4 py-2">
            <span className="kicker">Abonos registrados</span>
          </div>
          {isLoading ? (
            <p className="px-4 py-6 text-center text-sm text-muted-foreground">Cargando…</p>
          ) : abonos.length === 0 ? (
            <p className="px-4 py-6 text-center text-sm text-muted-foreground">
              Todavía no hay abonos en esta factura.
            </p>
          ) : (
            <ul className="divide-y divide-border">
              {abonos.map((a) => (
                <li key={a.id} className="flex items-center gap-3 px-4 py-2.5">
                  <div className="min-w-0 flex-1">
                    <p className="text-sm tabular-nums">
                      <strong className="font-semibold">{money(a.monto)}</strong>
                      <span className="ml-2 text-muted-foreground">{fechaCorta(a.fecha)}</span>
                    </p>
                    <p className="text-xs text-muted-foreground">
                      {a.tipo && a.tipo !== "pago" ? TIPO_ABONO_LABEL[a.tipo] : a.metodo ?? "sin método"}
                      {a.referencia && ` · ${a.referencia}`}
                      {a.certificado_path && (
                        <button
                          type="button"
                          className="ml-2 underline underline-offset-2 hover:text-foreground"
                          onClick={async () => {
                            const url = await urlCertificado(a.certificado_path!);
                            if (url) window.open(url, "_blank", "noopener");
                          }}
                        >
                          ver certificado
                        </button>
                      )}
                    </p>
                  </div>
                  <Button
                    variant="ghost"
                    size="icon"
                    aria-label="Eliminar abono"
                    disabled={eliminar.isPending}
                    onClick={async () => {
                      const ok = await confirm({
                        title: `¿Eliminar el abono de ${money(a.monto)}?`,
                        description: `Del ${fechaCorta(a.fecha)}${a.referencia ? ` · ${a.referencia}` : ""}. El saldo de la factura vuelve a subir.`,
                        destructive: true,
                      });
                      if (ok) eliminar.mutate(a.id);
                    }}
                  >
                    <Trash2 className="h-4 w-4" />
                  </Button>
                </li>
              ))}
            </ul>
          )}
        </div>

        <DialogFooter>
          <Button variant="ghost" onClick={onClose}>
            Cerrar
          </Button>
          <Button
            disabled={valor <= 0 || excede || crear.isPending || isLoading}
            onClick={() => crear.mutate()}
          >
            {crear.isPending && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
            Registrar abono
          </Button>
        </DialogFooter>
      </DialogContent>
      {dialog}
    </Dialog>
  );
}

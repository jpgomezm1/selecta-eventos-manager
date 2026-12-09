import { mensajeError } from "@/lib/errores";
import { CuentaBancariaSelect } from "./CuentaBancariaSelect";
import { CampoFecha } from "@/components/Forms/CampoFecha";
import { useEffect, useState } from "react";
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
import { useCan } from "@/hooks/useCan";
import {
  baseFactura,
  borrarAbono,
  guardarBaseFactura,
  listAbonos,
  anularFacturaVenta,
  listFacturas,
  registrarNotaCreditoVenta,
  registrarPagoCliente,
  subirCertificadoRetencion,
  tarifasRetencionCliente,
  urlCertificado,
  type TipoRetencion,
} from "@/integrations/supabase/apiCartera";
import { Switch } from "@/components/ui/switch";
import { TIPO_ABONO_LABEL, type FacturaCartera } from "@/types/cartera";
import { fechaCorta, hoyISO, money } from "./formato";
import { useConfirm } from "@/hooks/useConfirm";

/**
 * Registrar un pago contra una factura: lo que llegó al banco y lo que retuvo el
 * cliente (ReteFuente, ReteICA, ReteIVA), de una vez y con sus bases.
 *
 * Muestra los abonos ya registrados en la misma pantalla a propósito: el error
 * caro acá es cargar dos veces el mismo pago, y eso pasa cuando quien registra
 * no ve lo que ya está.
 */

interface Props {
  factura: FacturaCartera | null;
  onClose: () => void;
  /** Desde la conciliación: lo que dice el banco (fecha, lo que llegó, descripción). */
  prellenar?: { fecha: string; recibido: number; referencia: string };
  /** Se llama con el pago_grupo recién registrado (la conciliación lo amarra al movimiento). */
  onRegistrado?: (pagoGrupo: string) => void;
}

const METODOS = ["Transferencia", "Consignación", "Efectivo", "Cheque", "Otro"];

const RETENCIONES: { tipo: TipoRetencion; label: string; sobre: "subtotal" | "iva" }[] = [
  { tipo: "retefuente", label: "ReteFuente", sobre: "subtotal" },
  { tipo: "reteica", label: "ReteICA", sobre: "subtotal" },
  { tipo: "reteiva", label: "ReteIVA", sobre: "iva" },
];
const num = (s: string) => Number(String(s).replace(/[^\d.]/g, "")) || 0;
const pctTxt = (n: number) => `${n.toLocaleString("es-CO", { maximumFractionDigits: 3 })} %`;

export default function AbonoDialog({ factura, onClose, prellenar, onRegistrado }: Props) {
  const { toast } = useToast();
  const qc = useQueryClient();
  const [fecha, setFecha] = useState(hoyISO());
  const [recibido, setRecibido] = useState("");
  const [metodo, setMetodo] = useState(METODOS[0]);
  const [cuentaId, setCuentaId] = useState<string | null>(null);
  const [referencia, setReferencia] = useState("");
  // Retenciones que hizo el cliente en este mismo pago (2026-12-06).
  const [conRetenciones, setConRetenciones] = useState(false);
  const [ret, setRet] = useState<Record<TipoRetencion, string>>({ retefuente: "", reteica: "", reteiva: "" });
  const [certificado, setCertificado] = useState<File | null>(null);
  // Si llega más que el saldo: el sobrante queda como saldo a favor o por devolver (B1).
  const [exceso, setExceso] = useState<"" | "saldo_favor" | "devolver">("");
  const [baseEdit, setBaseEdit] = useState<{ subtotal: string; iva: string } | null>(null);
  const { confirm, dialog } = useConfirm();

  const { data: abonos = [], isLoading } = useQuery({
    queryKey: ["cartera-abonos", factura?.id],
    queryFn: () => listAbonos(factura!.id),
    enabled: Boolean(factura),
  });
  const { data: bases } = useQuery({
    queryKey: ["factura-base", factura?.id],
    queryFn: () => baseFactura(factura!.id),
    enabled: Boolean(factura),
  });
  const { data: tarifas = {} } = useQuery({
    queryKey: ["tarifas-retencion", factura?.cliente_id],
    queryFn: () => tarifasRetencionCliente(factura!.cliente_id),
    enabled: Boolean(factura),
  });

  useEffect(() => {
    setRecibido(prellenar ? String(Math.round(prellenar.recibido)) : "");
    setReferencia(prellenar?.referencia ?? "");
    if (prellenar) setFecha(prellenar.fecha);
    setRet({ retefuente: "", reteica: "", reteiva: "" });
    setCertificado(null);
    setBaseEdit(null);
    setConRetenciones(false);
    setNc(null);
    setAnulando(null);
    setExceso("");
    // eslint-disable-next-line react-hooks/exhaustive-deps -- se reinicia solo al cambiar de factura
  }, [factura?.id]);

  // Si el cliente ya ha retenido antes, se abre con las retenciones visibles.
  useEffect(() => {
    if (Object.keys(tarifas).length > 0) setConRetenciones(true);
  }, [tarifas]);

  const refrescar = () => {
    qc.invalidateQueries({ queryKey: ["cartera-abonos", factura?.id] });
    qc.invalidateQueries({ queryKey: ["cartera-facturas"] });
    qc.invalidateQueries({ queryKey: ["cartera-resumen"] });
    qc.invalidateQueries({ queryKey: ["tarifas-retencion", factura?.cliente_id] });
    qc.invalidateQueries({ queryKey: ["retenciones-periodo"] });
  };

  const guardarBase = useMutation({
    mutationFn: () => guardarBaseFactura(factura!.id, num(baseEdit!.subtotal), num(baseEdit!.iva)),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["factura-base", factura?.id] });
      setBaseEdit(null);
    },
    onError: (e: Error) => toast({ title: "No se pudo guardar", description: mensajeError(e), variant: "destructive" }),
  });

  const crear = useMutation({
    mutationFn: async () => {
      const hayRet = conRetenciones && RETENCIONES.some((r) => num(ret[r.tipo]) > 0);
      const certificado_path = hayRet && certificado ? await subirCertificadoRetencion(factura!.id, certificado) : null;
      return registrarPagoCliente({
        factura_id: factura!.id,
        fecha,
        recibido: num(recibido),
        metodo,
        referencia: referencia.trim() || null,
        retefuente: conRetenciones ? num(ret.retefuente) : 0,
        reteica: conRetenciones ? num(ret.reteica) : 0,
        reteiva: conRetenciones ? num(ret.reteiva) : 0,
        certificado_path,
        exceso: exceso || undefined,
        cuenta_bancaria_id: cuentaId,
      });
    },
    onSuccess: (grupo) => {
      refrescar();
      if (onRegistrado && grupo) {
        onRegistrado(grupo);
        return;
      }
      setRecibido("");
      setReferencia("");
      setRet({ retefuente: "", reteica: "", reteiva: "" });
      setCertificado(null);
      toast({ title: "Pago registrado" });
    },
    onError: (e: Error) =>
      toast({ title: "No se pudo registrar", description: mensajeError(e), variant: "destructive" }),
  });

  // Solo administración y finanzas corrigen o borran pagos (E9); comercial los registra.
  const puedeBorrar = useCan()(["admin", "finanzas"]);
  // Nota crédito de venta (B1): baja el saldo sin ser pago ni retención.
  const [nc, setNc] = useState<{ numero: string; fecha: string; valor: string; motivo: string } | null>(null);
  const crearNc = useMutation({
    mutationFn: () =>
      registrarNotaCreditoVenta({
        factura_id: factura!.id,
        numero: nc!.numero.trim(),
        fecha: nc!.fecha,
        valor: num(nc!.valor),
        motivo: nc!.motivo.trim(),
      }),
    onSuccess: () => {
      refrescar();
      setNc(null);
      toast({ title: "Nota crédito registrada" });
    },
    onError: (e: Error) => toast({ title: "No se pudo registrar", description: mensajeError(e), variant: "destructive" }),
  });

  // Anular la factura (B1): los pagos pasan a la que la reemplaza o vuelven a sus cuotas.
  const [anulando, setAnulando] = useState<{ motivo: string; reemplazo: string } | null>(null);
  const { data: hermanas = [] } = useQuery({
    queryKey: ["cartera-facturas", factura?.empresa_emisora_id],
    queryFn: () => listFacturas(factura!.empresa_emisora_id),
    enabled: Boolean(factura) && Boolean(anulando),
  });
  const reemplazos = hermanas.filter((x) => x.cliente_id === factura?.cliente_id && x.id !== factura?.id && !x.anulada);
  const anular = useMutation({
    mutationFn: () => anularFacturaVenta(factura!.id, anulando!.motivo.trim(), anulando!.reemplazo || null),
    onSuccess: () => {
      refrescar();
      setAnulando(null);
      toast({ title: `Factura ${factura!.numero} anulada` });
      onClose();
    },
    onError: (e: Error) => toast({ title: "No se pudo anular", description: mensajeError(e), variant: "destructive" }),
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

  const baseDe = (sobre: "subtotal" | "iva") => (sobre === "iva" ? bases?.iva : bases?.subtotal) ?? null;
  const retenido = conRetenciones ? RETENCIONES.reduce((a, r) => a + num(ret[r.tipo]), 0) : 0;
  const valor = num(recibido) + retenido;
  // Saldo en vivo: la factura que llega por props es una foto de cuando se
  // abrió el diálogo y no cambia al registrar abonos. Antes eso dejaba pasar un
  // segundo abono sobre el saldo viejo (prueba E2E: saldo quedó negativo).
  const saldoActual = isLoading
    ? factura.saldo
    : Number(factura.valor_total) - abonos.reduce((a, x) => a + (Number(x.monto) || 0), 0);
  const saldoResultante = saldoActual - valor;
  const sobrante = Math.max(0, valor - saldoActual);
  // El sobrante sale de lo que llegó al banco (las retenciones son sobre la factura, no sobran).
  const puedeSobrar = sobrante > 0.5 && num(recibido) >= sobrante;
  const excede = valor > saldoActual + 0.5 && !(puedeSobrar && exceso);

  /** Llena las retenciones con las tarifas de este cliente y lo recibido con el resto del saldo. */
  const sugerir = () => {
    const nuevo = { ...ret };
    for (const r of RETENCIONES) {
      const t = tarifas[r.tipo];
      const b = baseDe(r.sobre);
      if (t && b) nuevo[r.tipo] = String(Math.round((b * t) / 100));
    }
    setRet(nuevo);
    const r2 = RETENCIONES.reduce((a, r) => a + num(nuevo[r.tipo]), 0);
    if (!recibido) setRecibido(String(Math.max(0, Math.round(saldoActual - r2))));
  };
  const puedeSugerir = RETENCIONES.some((r) => tarifas[r.tipo] && baseDe(r.sobre));

  return (
    <Dialog open={Boolean(factura)} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-h-[92vh] max-w-2xl overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Pagos de {factura.numero}</DialogTitle>
          <DialogDescription>
            {factura.cliente_nombre} · facturado {money(factura.valor_total)} · saldo actual{" "}
            <strong className="text-foreground">{money(saldoActual)}</strong>
          </DialogDescription>
        </DialogHeader>

        <div className="grid gap-3 sm:grid-cols-[130px_minmax(0,1fr)_150px]">
          <div>
            <Label className="text-xs text-muted-foreground">Fecha</Label>
            <CampoFecha value={fecha} onChange={(v) => setFecha(v)} />
          </div>
          <div>
            <Label htmlFor="pago-recibido" className="text-xs text-muted-foreground">Llegó al banco</Label>
            <Input id="pago-recibido" value={recibido} onChange={(e) => setRecibido(e.target.value)} placeholder="1500000" inputMode="numeric" />
          </div>
          <div>
            <Label className="text-xs text-muted-foreground">Método</Label>
            <select
              value={metodo}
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

        <div className="grid gap-3 sm:grid-cols-2">
          <div>
            <Label htmlFor="pago-cuenta" className="text-xs text-muted-foreground">Cuenta donde entró</Label>
            <CuentaBancariaSelect id="pago-cuenta" value={cuentaId} onChange={setCuentaId} />
          </div>
          <div>
            <Label className="text-xs text-muted-foreground">Referencia (opcional)</Label>
            <Input value={referencia} onChange={(e) => setReferencia(e.target.value)} placeholder="Número de transferencia, comprobante…" />
          </div>
        </div>

        <div className="space-y-3 rounded-md border border-border p-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <label className="flex items-center gap-2 text-sm font-medium">
              <Switch checked={conRetenciones} onCheckedChange={setConRetenciones} aria-label="El cliente hizo retenciones" />
              El cliente retuvo impuestos en este pago
            </label>
            {conRetenciones && puedeSugerir && (
              <Button type="button" size="sm" variant="outline" onClick={sugerir}>
                Usar las tarifas de este cliente
              </Button>
            )}
          </div>
          {conRetenciones && (
            <>
              <p className="text-[12px] text-muted-foreground">
                {bases?.subtotal != null ? (
                  <>
                    Bases: subtotal {money(bases.subtotal)} · IVA {money(bases.iva ?? 0)}{" "}
                    <button type="button" className="underline underline-offset-2" onClick={() => setBaseEdit({ subtotal: String(bases.subtotal ?? ""), iva: String(bases.iva ?? "") })}>
                      cambiar
                    </button>
                  </>
                ) : (
                  <>
                    La factura no tiene subtotal e IVA: sin eso no se calcula la tarifa.{" "}
                    <button type="button" className="underline underline-offset-2" onClick={() => setBaseEdit({ subtotal: "", iva: "" })}>
                      Escribirlos
                    </button>
                  </>
                )}
              </p>
              {baseEdit && (
                <div className="flex flex-wrap items-end gap-2">
                  <div>
                    <Label className="text-xs text-muted-foreground">Subtotal (antes de IVA)</Label>
                    <Input className="h-9 w-36" inputMode="numeric" value={baseEdit.subtotal} onChange={(e) => setBaseEdit({ ...baseEdit, subtotal: e.target.value })} />
                  </div>
                  <div>
                    <Label className="text-xs text-muted-foreground">IVA</Label>
                    <Input className="h-9 w-32" inputMode="numeric" value={baseEdit.iva} onChange={(e) => setBaseEdit({ ...baseEdit, iva: e.target.value })} />
                  </div>
                  <Button size="sm" disabled={!num(baseEdit.subtotal) || guardarBase.isPending} onClick={() => guardarBase.mutate()}>Guardar</Button>
                  <Button size="sm" variant="ghost" onClick={() => setBaseEdit(null)}>Cancelar</Button>
                </div>
              )}
              <div className="grid gap-3 sm:grid-cols-3">
                {RETENCIONES.map((r) => {
                  const v = num(ret[r.tipo]);
                  const b = baseDe(r.sobre);
                  const t = tarifas[r.tipo];
                  return (
                    <div key={r.tipo}>
                      <Label htmlFor={`ret-${r.tipo}`} className="text-xs text-muted-foreground">{r.label}</Label>
                      <Input id={`ret-${r.tipo}`} inputMode="numeric" value={ret[r.tipo]} placeholder="0" onChange={(e) => setRet({ ...ret, [r.tipo]: e.target.value })} />
                      <p className="mt-0.5 text-[11px] text-muted-foreground">
                        {v > 0 && b ? `${pctTxt((v / b) * 100)} sobre ${r.sobre === "iva" ? "el IVA" : "el subtotal"}` : t ? `Última vez: ${pctTxt(t)}` : " "}
                      </p>
                    </div>
                  );
                })}
              </div>
              <div>
                <Label htmlFor="abono-cert" className="text-xs text-muted-foreground">Certificado de retención (opcional, también se sube después)</Label>
                <Input id="abono-cert" type="file" accept="application/pdf,image/*" onChange={(e) => setCertificado(e.target.files?.[0] ?? null)} />
              </div>
            </>
          )}
        </div>

        {valor > 0 && (
          <p className={`text-sm ${excede ? "text-destructive" : "text-muted-foreground"}`}>
            {sobrante > 0.5 && puedeSobrar && exceso ? (
              <>
                Se aplican {money(saldoActual)} y la factura queda saldada. Los {money(sobrante)} que sobran quedan{" "}
                {exceso === "devolver" ? "por devolver al cliente (salen en el flujo de caja)" : "como saldo a favor del cliente"}.
              </>
            ) : excede ? (
              <>
                Llegó {money(num(recibido))}{retenido > 0 && ` + retenciones ${money(retenido)}`}: excede el saldo en{" "}
                <strong>{money(valor - saldoActual)}</strong>.{" "}
                {puedeSobrar ? "Elige qué se hace con lo que sobra." : "Revisa los valores o la factura."}
              </>
            ) : (
              <>
                Se aplican {money(valor)}{retenido > 0 && ` (${money(num(recibido))} al banco + ${money(retenido)} retenidos)`}. La factura quedaría en{" "}
                <strong className="text-foreground">{money(saldoResultante)}</strong>
                {saldoResultante < 0.5 && " — saldada"}
              </>
            )}
          </p>
        )}

        {puedeSobrar && (
          <div>
            <Label htmlFor="abono-exceso" className="text-xs text-muted-foreground">Lo que sobra ({money(sobrante)})</Label>
            <select
              id="abono-exceso"
              value={exceso}
              onChange={(e) => setExceso(e.target.value as typeof exceso)}
              className="h-10 w-full rounded-md border border-input bg-background px-2 text-sm"
            >
              <option value="">Elige qué se hace…</option>
              <option value="saldo_favor">Queda como saldo a favor del cliente (para otra factura)</option>
              <option value="devolver">Hay que devolvérselo al cliente</option>
            </select>
          </div>
        )}

        {puedeBorrar && (
          <div className="rounded-md border border-border p-3">
            {nc ? (
              <div className="space-y-3">
                <p className="text-sm font-medium">Nota crédito de esta factura</p>
                <div className="grid gap-3 sm:grid-cols-[minmax(0,1fr)_130px_150px]">
                  <div>
                    <Label htmlFor="nc-numero" className="text-xs text-muted-foreground">Número de la nota</Label>
                    <Input id="nc-numero" value={nc.numero} onChange={(e) => setNc({ ...nc, numero: e.target.value })} placeholder="NC-123" />
                  </div>
                  <div>
                    <Label htmlFor="nc-fecha" className="text-xs text-muted-foreground">Fecha</Label>
                    <CampoFecha id="nc-fecha" value={nc.fecha} onChange={(v) => setNc({ ...nc, fecha: v })} />
                  </div>
                  <div>
                    <Label htmlFor="nc-valor" className="text-xs text-muted-foreground">Valor (con IVA)</Label>
                    <Input id="nc-valor" inputMode="numeric" value={nc.valor} onChange={(e) => setNc({ ...nc, valor: e.target.value })} />
                  </div>
                </div>
                <div>
                  <Label htmlFor="nc-motivo" className="text-xs text-muted-foreground">Motivo</Label>
                  <Input id="nc-motivo" value={nc.motivo} onChange={(e) => setNc({ ...nc, motivo: e.target.value })} placeholder="Bajaron invitados, error en el precio…" />
                </div>
                {num(nc.valor) > saldoActual + 0.5 && (
                  <p className="text-sm text-destructive">La nota crédito supera el saldo de la factura ({money(saldoActual)}).</p>
                )}
                <div className="flex justify-end gap-2">
                  <Button size="sm" variant="ghost" onClick={() => setNc(null)}>Cancelar</Button>
                  <Button
                    size="sm"
                    disabled={!nc.numero.trim() || !nc.motivo.trim() || num(nc.valor) <= 0 || num(nc.valor) > saldoActual + 0.5 || crearNc.isPending}
                    onClick={() => crearNc.mutate()}
                  >
                    Registrar nota crédito
                  </Button>
                </div>
              </div>
            ) : (
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-sm text-muted-foreground">¿La factura se corrigió con una nota crédito? Regístrala para que baje el saldo.</p>
                <Button size="sm" variant="outline" onClick={() => setNc({ numero: "", fecha: hoyISO(), valor: "", motivo: "" })}>
                  Nota crédito
                </Button>
              </div>
            )}
          </div>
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
                      {a.tipo === "nota_credito"
                        ? `Nota crédito${a.notas ? ` · ${a.notas}` : ""}`
                        : a.tipo && a.tipo !== "pago"
                        ? `${TIPO_ABONO_LABEL[a.tipo]}${a.tarifa ? ` · ${pctTxt(Number(a.tarifa))}` : ""}${a.certificado_path ? "" : " · sin certificado"}`
                        : a.metodo ?? "sin método"}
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
                  {puedeBorrar && <Button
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
                  </Button>}
                </li>
              ))}
            </ul>
          )}
        </div>

        {puedeBorrar && anulando && (
          <div className="space-y-3 rounded-md border border-destructive/40 p-3">
            <p className="text-sm font-medium">Anular la factura {factura.numero}</p>
            <div>
              <Label htmlFor="anular-motivo" className="text-xs text-muted-foreground">Motivo</Label>
              <Input id="anular-motivo" value={anulando.motivo} onChange={(e) => setAnulando({ ...anulando, motivo: e.target.value })} placeholder="Error en el NIT, valor mal escrito…" />
            </div>
            <div>
              <Label htmlFor="anular-reemplazo" className="text-xs text-muted-foreground">Factura que la reemplaza</Label>
              <select
                id="anular-reemplazo"
                value={anulando.reemplazo}
                onChange={(e) => setAnulando({ ...anulando, reemplazo: e.target.value })}
                className="h-10 w-full rounded-md border border-input bg-background px-2 text-sm"
              >
                <option value="">Ninguna todavía</option>
                {reemplazos.map((x) => (
                  <option key={x.id} value={x.id}>
                    {x.numero} · {fechaCorta(x.fecha_emision)} · {money(x.valor_total)}
                  </option>
                ))}
              </select>
              <p className="mt-1 text-[12px] text-muted-foreground">
                Los pagos registrados pasan a la que la reemplaza. Sin reemplazo, los pagos que vinieron de cuotas del evento vuelven a su cuota y la próxima factura los toma sola. Las notas crédito se quedan en esta.
              </p>
            </div>
            <div className="flex justify-end gap-2">
              <Button size="sm" variant="ghost" onClick={() => setAnulando(null)}>Cancelar</Button>
              <Button
                size="sm"
                variant="destructive"
                disabled={!anulando.motivo.trim() || anular.isPending}
                onClick={async () => {
                  const nueva = reemplazos.find((x) => x.id === anulando.reemplazo);
                  const ok = await confirm({
                    title: `¿Anular la factura ${factura.numero} de ${money(factura.valor_total)}?`,
                    description: nueva ? `Sus pagos pasan a la ${nueva.numero}.` : "No se puede deshacer desde la app.",
                    destructive: true,
                  });
                  if (ok) anular.mutate();
                }}
              >
                Anular factura
              </Button>
            </div>
          </div>
        )}

        <DialogFooter>
          {puedeBorrar && !anulando && (
            <Button variant="ghost" className="mr-auto text-destructive" onClick={() => setAnulando({ motivo: "", reemplazo: "" })}>
              Anular factura
            </Button>
          )}
          <Button variant="ghost" onClick={onClose}>
            Cerrar
          </Button>
          <Button
            disabled={valor <= 0 || excede || crear.isPending || isLoading}
            onClick={() => crear.mutate()}
          >
            {crear.isPending && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
            Registrar pago
          </Button>
        </DialogFooter>
      </DialogContent>
      {dialog}
    </Dialog>
  );
}

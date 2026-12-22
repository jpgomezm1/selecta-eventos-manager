import { useState } from "react";
import { CuentaBancariaSelect } from "@/components/Cartera/CuentaBancariaSelect";
import { CampoFecha } from "@/components/Forms/CampoFecha";
import { hoyISO } from "@/components/Cartera/formato";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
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
import { rpc } from "@/integrations/supabase/rpc";
import { getReporteFacturacion } from "@/integrations/supabase/apiFacturacionEvento";

/** Lo que se decidió cuando el evento bajó de precio después de tener plan de pagos. */
type AjusteBaja = {
  id: string;
  sentido: "baja" | "alza";
  destino: "retener" | "descontar" | "saldo_favor" | "devolver" | "cierre" | "sumar_cuota" | "cuota_aparte" | "cortesia";
  monto: number;
  pagado_afectado: number;
  estado: "aplicado" | "por_devolver" | "devuelto";
  created_at: string;
  destino_evento: { nombre_evento: string } | null;
};

async function listAjustes(eventoId: string): Promise<AjusteBaja[]> {
  // La tabla no está en types.ts: consulta sin tipar.
  const tabla = (supabase as unknown as {
    from: (t: string) => {
      select: (c: string) => {
        eq: (k: string, v: string) => {
          order: (c: string, o: { ascending: boolean }) => Promise<{ data: AjusteBaja[] | null; error: Error | null }>;
        };
      };
    };
  }).from("evento_ajustes_baja");
  const { data, error } = await tabla
    .select("id, sentido, destino, monto, pagado_afectado, estado, created_at, destino_evento:eventos!evento_ajustes_baja_evento_destino_id_fkey(nombre_evento)")
    .eq("evento_id", eventoId)
    .order("created_at", { ascending: false });
  if (error) throw error;
  return (data ?? []).map((a) => ({ ...a, monto: Number(a.monto), pagado_afectado: Number(a.pagado_afectado) }));
}

function textoAjuste(a: AjusteBaja) {
  const x = formatCOP(a.pagado_afectado);
  if (a.destino === "cierre") return "se cobra al cierre";
  if (a.destino === "sumar_cuota") return "se sumó a la próxima cuota pendiente";
  if (a.destino === "cuota_aparte") return "se cobra en una cuota aparte";
  if (a.destino === "cortesia") return "cortesía: no se le cobra";
  if (a.destino === "retener") return "no se devuelve: se cobra lo acordado";
  if (a.pagado_afectado < 1) return "se descontó de lo que faltaba por pagar";
  if (a.destino === "saldo_favor") return `${x} ya pagados pasaron a ${a.destino_evento?.nombre_evento ?? "otro evento"}`;
  return a.estado === "devuelto" ? `se le devolvieron ${x} al cliente` : `hay que devolverle ${x} al cliente`;
}

type Cuota = {
  id: string;
  tipo: "anticipo" | "saldo" | "cuota" | "credito" | "cierre";
  monto: number;
  fecha_limite: string;
  estado: "pendiente" | "pagada" | "vencida" | "anulada";
  pagado: number;
};

// "cierre": lo que se cobra de más al cierre (cambios del evento, menaje roto, su IVA); se recalcula solo.
// QA2 #6 · la empresa retiene en el anticipo igual que en la factura
type TipoRet = "retefuente" | "reteica" | "reteiva";
const RETENCIONES: { tipo: TipoRet; label: string; sobre: "subtotal" | "iva" }[] = [
  { tipo: "retefuente", label: "ReteFuente", sobre: "subtotal" },
  { tipo: "reteica", label: "ReteICA", sobre: "subtotal" },
  { tipo: "reteiva", label: "ReteIVA", sobre: "iva" },
];
const IVA_PCT = 0.19;
const soloNum = (s: string) => Number(String(s).replace(/\D/g, "")) || 0;

const TIPO: Record<Cuota["tipo"], string> = { anticipo: "Anticipo", saldo: "Saldo", cuota: "Cuota", credito: "Crédito", cierre: "Cobro de cierre" };
const ESTADO: Record<Cuota["estado"], { label: string; clase: string; punto: string }> = {
  pendiente: { label: "Pendiente", clase: "text-muted-foreground", punto: "bg-warning" },
  pagada: { label: "Pagada", clase: "text-muted-foreground", punto: "bg-primary" },
  vencida: { label: "Vencida", clase: "text-destructive", punto: "bg-destructive" },
  anulada: { label: "Anulada", clase: "text-muted-foreground", punto: "bg-muted-foreground/40" },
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
  }))
    // Recorrido #104 · el anticipo va primero aunque su fecha quede después
    .sort((a, b) => Number(b.tipo === "anticipo") - Number(a.tipo === "anticipo") || a.fecha_limite.localeCompare(b.fecha_limite));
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
  const { data: ajustes = [] } = useQuery({ queryKey: ["evento-ajustes-baja", eventoId], queryFn: () => listAjustes(eventoId) });
  const { data: reporte } = useQuery({ queryKey: ["reporte-facturacion", eventoId], queryFn: () => getReporteFacturacion(eventoId) });
  const marcarDevuelta = useMutation({
    mutationFn: (id: string) => rpc("fn_marcar_devolucion", { p_ajuste_id: id }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["evento-ajustes-baja", eventoId] });
      toast.success("Devolución marcada como hecha");
    },
    onError: (e) => toast.error("No se pudo marcar", { description: mensajeError(e) }),
  });
  const [monto, setMonto] = useState("");
  const [referencia, setReferencia] = useState("");
  // Recorrido #22 · fecha real, método y cuenta: lo que necesita la conciliación
  const [fechaPago, setFechaPago] = useState(() => hoyISO());
  const [metodoPago, setMetodoPago] = useState("Transferencia");
  const [cuentaId, setCuentaId] = useState<string | null>(null);
  const [conRet, setConRet] = useState(false);
  const [ret, setRet] = useState<Record<TipoRet, string>>({ retefuente: "", reteica: "", reteiva: "" });

  const invalidar = () => {
    qc.invalidateQueries({ queryKey: clave });
    qc.invalidateQueries({ queryKey: ["reporte-facturacion", eventoId] });
    // Recorrido #104 · el "Por cobrar" de la cabecera del evento
    qc.invalidateQueries({ queryKey: ["evento-valor", eventoId] });
  };

  const pagar = useMutation({
    mutationFn: async () => {
      // Pago y retenciones en una sola inserción, con el mismo pago_grupo (la conciliación los junta).
      const grupo = crypto.randomUUID();
      const filas: Record<string, unknown>[] = [
        {
          cuota_id: pagando!.id,
          fecha: fechaPago,
          monto: soloNum(monto),
          metodo: metodoPago,
          referencia: referencia.trim() || null,
          cuenta_bancaria_id: cuentaId,
          pago_grupo: grupo,
          tipo: "pago",
        },
      ];
      if (conRet) {
        for (const r of RETENCIONES) {
          const v = soloNum(ret[r.tipo]);
          if (v <= 0) continue;
          const b = r.sobre === "iva" ? bases.iva : bases.subtotal;
          filas.push({
            cuota_id: pagando!.id,
            fecha: fechaPago,
            monto: v,
            metodo: "Retención",
            pago_grupo: grupo,
            tipo: r.tipo,
            base: Math.round(b),
            tarifa: b > 0 ? Math.round((v / b) * 100000) / 1000 : null,
          });
        }
      }
      const { error } = await supabase.from("factura_abonos").insert(filas as never);
      if (error) throw error;
    },
    onSuccess: () => {
      invalidar();
      toast.success("Pago registrado");
      setPagando(null);
      setMonto("");
      setReferencia("");
      setFechaPago(hoyISO());
      setConRet(false);
      setRet({ retefuente: "", reteica: "", reteiva: "" });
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
  // QA2 #3 · una cuota que tomó la factura queda "pagada" sin abonos propios: cuenta completa
  const pagado = cuotas
    .filter((q) => q.estado !== "anulada")
    .reduce((s, q) => s + (q.estado === "pagada" ? Math.max(q.monto, q.pagado) : q.pagado), 0);
  const sinPagos = cuotas.every((q) => q.pagado === 0);
  const saldoCuota = pagando ? pagando.monto - pagando.pagado : 0;
  // Bases de la retención: la cuota va con IVA incluido.
  const subtotalCuota = Math.round(saldoCuota / (1 + IVA_PCT));
  const bases = { subtotal: subtotalCuota, iva: saldoCuota - subtotalCuota };
  const retenido = conRet ? RETENCIONES.reduce((s, r) => s + soloNum(ret[r.tipo]), 0) : 0;
  const cubre = soloNum(monto) + retenido;

  return (
    <section className="space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-2">
        <div>
          <h2 className="text-[15px] font-semibold text-foreground">Plan de pagos</h2>
          <p className="text-[13px] tabular-nums text-muted-foreground">
            Pagado {formatCOP(pagado)} de {formatCOP(total)}
          </p>
        </div>
        {puedeRegenerar && sinPagos && (
          <Button
            variant="ghost"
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
        <p className="text-[13px] text-muted-foreground">Cargando…</p>
      ) : cuotas.length === 0 ? (
        <p className="text-[13px] text-muted-foreground">
          Este evento no tiene plan de pagos (el total cotizado es $ 0 o se creó antes de las cuotas).
        </p>
      ) : (
        <>
        {(() => {
          // Recorrido #105 · lo que el cierre suma o resta y el plan de pagos todavía no tiene
          const totalCuotas = cuotas.filter((q) => q.estado !== "anulada").reduce((s, q) => s + q.monto, 0);
          // QA2 #19 · cancelado: no hay cierre que sume nada.
          if ((reporte?.prefactura as { estado_evento?: string } | undefined)?.estado_evento === "cancelado") return null;
          const totalCierre = reporte?.prefactura?.total;
          const dif = totalCierre == null ? 0 : Math.round(totalCierre - totalCuotas);
          if (Math.abs(dif) < 1) return null;
          return (
            <p className="text-[12.5px] text-muted-foreground">
              Al cierre {dif > 0 ? "se suman" : "se restan"} {formatCOP(Math.abs(dif))} con IVA (menaje roto o perdido, menaje que no salió,
              consumos): el saldo real es el de la prefactura.
            </p>
          );
        })()}
        <ul className="divide-y divide-border border-y border-border">
          {cuotas.map((q) => (
            <li key={q.id} className="flex flex-wrap items-center gap-x-4 gap-y-2 py-2.5">
              <div className="min-w-[8rem] flex-1">
                <p className="text-[14px] font-medium text-foreground">{TIPO[q.tipo]}</p>
                <p className="text-[12px] tabular-nums text-muted-foreground">Vence {formatFecha(q.fecha_limite)}</p>
              </div>
              <span className={`inline-flex items-center gap-1.5 text-[12.5px] ${ESTADO[q.estado].clase}`}>
                <span className={`h-1.5 w-1.5 rounded-full ${ESTADO[q.estado].punto}`} aria-hidden />
                {ESTADO[q.estado].label}
              </span>
              <div className="w-32 text-right tabular-nums">
                <p className="text-[14px] font-medium text-foreground">{formatCOP(q.monto)}</p>
                {q.pagado > 0 && q.estado !== "pagada" && (
                  <p className="text-[12px] text-muted-foreground">abonado {formatCOP(q.pagado)}</p>
                )}
              </div>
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
        </>
      )}
      {ajustes.length > 0 && (
        <div className="space-y-1.5">
          <p className="text-[13px] font-medium text-foreground">Cambios de precio</p>
          <ul className="divide-y divide-border border-y border-border text-[13px]">
            {ajustes.map((a) => (
              <li key={a.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
                <span>
                  {formatFecha(a.created_at)} · {a.sentido === "alza" ? "subió" : "bajó"} <span className="tabular-nums">{formatCOP(a.monto)}</span>: {textoAjuste(a)}
                </span>
                {a.estado === "por_devolver" && puedeRegenerar && (
                  <Button
                    size="sm"
                    variant="outline"
                    disabled={marcarDevuelta.isPending}
                    onClick={async () => {
                      const ok = await confirmar({
                        title: `¿Ya se le devolvieron ${formatCOP(a.pagado_afectado)} al cliente?`,
                        description: "Sale del flujo de caja como pago pendiente.",
                        confirmText: "Marcar devuelta",
                      });
                      if (ok) marcarDevuelta.mutate(a.id);
                    }}
                  >
                    Marcar devuelta
                  </Button>
                )}
              </li>
            ))}
          </ul>
        </div>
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
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="space-y-2">
                <Label htmlFor="pago-fecha">Fecha del pago *</Label>
                <CampoFecha id="pago-fecha" value={fechaPago} onChange={setFechaPago} max={hoyISO()} />
              </div>
              <div className="space-y-2">
                <Label htmlFor="pago-metodo">Método</Label>
                <Select value={metodoPago} onValueChange={setMetodoPago}>
                  <SelectTrigger id="pago-metodo" className="h-10"><SelectValue /></SelectTrigger>
                  <SelectContent>
                    {["Transferencia", "Consignación", "Efectivo", "Cheque", "Otro"].map((m) => (
                      <SelectItem key={m} value={m}>{m}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            </div>
            <div className="space-y-2">
              <Label htmlFor="pago-cuenta">Cuenta donde entró</Label>
              <CuentaBancariaSelect id="pago-cuenta" value={cuentaId} onChange={setCuentaId} />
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
            <div className="space-y-3 rounded-md border border-border p-3">
              <label className="flex items-center gap-2 text-sm font-medium">
                <Switch
                  checked={conRet}
                  onCheckedChange={(v) => {
                    setConRet(v);
                    if (v && pagando) setMonto(String(Math.max(0, saldoCuota - retenido)));
                  }}
                  aria-label="El cliente retuvo impuestos"
                />
                El cliente retuvo impuestos en este pago
              </label>
              {conRet && (
                <>
                  <p className="text-[12px] text-muted-foreground">
                    Bases de esta cuota: subtotal {formatCOP(bases.subtotal)} · IVA {formatCOP(bases.iva)}. En "Monto" va lo
                    que llegó al banco.
                  </p>
                  <div className="grid gap-3 sm:grid-cols-3">
                    {RETENCIONES.map((r) => {
                      const v = soloNum(ret[r.tipo]);
                      const b = r.sobre === "iva" ? bases.iva : bases.subtotal;
                      return (
                        <div key={r.tipo} className="space-y-1">
                          <Label htmlFor={`cuota-ret-${r.tipo}`} className="text-xs text-muted-foreground">{r.label}</Label>
                          <Input
                            id={`cuota-ret-${r.tipo}`}
                            inputMode="numeric"
                            placeholder="0"
                            value={ret[r.tipo]}
                            onChange={(e) => {
                              const nuevo = { ...ret, [r.tipo]: e.target.value };
                              setRet(nuevo);
                              const total = RETENCIONES.reduce((s, x) => s + soloNum(nuevo[x.tipo]), 0);
                              setMonto(String(Math.max(0, saldoCuota - total)));
                            }}
                          />
                          <p className="text-[11px] text-muted-foreground">
                            {v > 0 && b > 0 ? `${((v / b) * 100).toLocaleString("es-CO", { maximumFractionDigits: 2 })} % sobre ${r.sobre === "iva" ? "el IVA" : "el subtotal"}` : "\u00a0"}
                          </p>
                        </div>
                      );
                    })}
                  </div>
                  <p className="text-[12.5px] tabular-nums text-foreground">
                    Llegó {formatCOP(soloNum(monto))} + retenido {formatCOP(retenido)} = {formatCOP(cubre)} de {formatCOP(saldoCuota)}
                  </p>
                </>
              )}
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setPagando(null)}>
              Cancelar
            </Button>
            <Button onClick={() => pagar.mutate()} disabled={!(soloNum(monto) > 0) || cubre > saldoCuota + 0.5 || pagar.isPending}>
              Registrar pago
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </section>
  );
}

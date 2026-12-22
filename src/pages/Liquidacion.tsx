import { useMemo, useState } from "react";
import { CampoFecha } from "@/components/Forms/CampoFecha";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import * as XLSX from "xlsx";
import { AlertTriangle, ArrowLeft, ChevronDown, Download, FileText, Loader2, Plus, RefreshCw, Trash2, Wallet } from "lucide-react";
import { PageHeader } from "@/components/Layout/PageHeader";
import { Button } from "@/components/ui/button";
import { EstadoPunto } from "@/components/Layout/EstadoPunto";
import { MasAcciones } from "@/components/Layout/MasAcciones";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { EstadoError } from "@/components/EstadoError";
import {
  ajustarLinea,
  crearLiquidacion,
  descuentosLiquidacion,
  detalleLiquidacion,
  eliminarLiquidacion,
  listLiquidaciones,
  pagarLiquidacion,
  recalcularLiquidacion,
  type Liquidacion,
} from "@/integrations/supabase/apiLiquidacion";
import { agruparPorPersona, filasDetalle, filasListaPagos, quincenaAnterior, quincenaDe, type LineaLiquidacion, type PersonaLiquidacion } from "@/lib/liquidacion";
import { generarComprobantesPDF } from "@/lib/comprobante-pago-pdf";
import { ConsumosDelMes } from "@/components/Cocina/MermasAlmuerzos";
import { useCan } from "@/hooks/useCan";
import { confirmar } from "@/lib/confirmar";
import { mensajeError } from "@/lib/errores";
import { ReversarLiquidacionButton } from "@/components/Personal/PlanBPersonal";
import { formatCOP, formatFecha } from "@/lib/formato";
import { cn } from "@/lib/utils";

const hoyISO = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
};
const horas = (n: number | null) => (n == null ? "—" : `${String(n).replace(".", ",")} h`);
const RECARGO: Record<string, string> = { nocturno: "nocturno", dominical: "dominical", festivo: "festivo" };

function LineaFila({ l, editable, liquidacionId }: { l: LineaLiquidacion; editable: boolean; liquidacionId: string }) {
  const qc = useQueryClient();
  const [editando, setEditando] = useState(false);
  const [ajuste, setAjuste] = useState(String(l.ajuste || ""));
  const [motivo, setMotivo] = useState(l.motivo_ajuste ?? "");
  const guardar = useMutation({
    mutationFn: () => ajustarLinea(l.linea_id, Number(ajuste.replace(/\./g, "").replace(",", ".")) || 0, motivo),
    onSuccess: () => {
      setEditando(false);
      qc.invalidateQueries({ queryKey: ["liquidacion", liquidacionId] });
      qc.invalidateQueries({ queryKey: ["liquidaciones"] });
    },
    onError: (e) => toast.error("No se pudo ajustar", { description: mensajeError(e) }),
  });
  return (
    <div className="space-y-1 py-2 text-sm">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <span className="min-w-0">
          <span className="text-muted-foreground">{formatFecha(l.fecha)} · </span>
          {l.evento}
          <span className="text-xs text-muted-foreground"> · {l.cargo} · {horas(l.horas)}{l.horas_base != null && l.horas != null && l.horas_base < l.horas ? ` (${horas(l.horas_base)} base)` : ""}</span>
        </span>
        <span className="tabular-nums font-medium">{formatCOP(l.total)}</span>
      </div>
      <p className="text-xs text-muted-foreground">
        Base {formatCOP(l.base)}
        {l.pago_extra > 0 && ` · horas extra ${formatCOP(l.pago_extra)}`}
        {l.recargos_detalle.map((r) => ` · recargo ${RECARGO[r.tipo] ?? r.tipo} ${horas(r.horas)} × ${r.pct}% = ${formatCOP(r.valor)}`).join("")}
        {l.ajuste !== 0 && ` · ajuste ${formatCOP(l.ajuste)}${l.motivo_ajuste ? ` (${l.motivo_ajuste})` : ""}`}
      </p>
      {l.avisos.map((a) => (
        <p key={a} className="flex items-center gap-1 text-xs text-warning"><AlertTriangle className="h-3 w-3 shrink-0" />{a}</p>
      ))}
      {editable &&
        (editando ? (
          <div className="flex flex-wrap items-center gap-2">
            <Input className="h-8 w-32" inputMode="numeric" placeholder="± valor" value={ajuste} onChange={(e) => setAjuste(e.target.value)} aria-label="Ajuste" />
            <Input className="h-8 flex-1" placeholder="Motivo (obligatorio)" value={motivo} onChange={(e) => setMotivo(e.target.value)} aria-label="Motivo del ajuste" />
            <Button size="sm" disabled={guardar.isPending} onClick={() => guardar.mutate()}>Guardar</Button>
            <Button size="sm" variant="ghost" onClick={() => setEditando(false)}>Cancelar</Button>
          </div>
        ) : (
          <Button size="sm" variant="link" className="h-auto p-0 text-xs" onClick={() => setEditando(true)}>
            {l.ajuste ? "Cambiar ajuste" : "Ajustar"}
          </Button>
        ))}
    </div>
  );
}

function Persona({ p, editable, liquidacionId }: { p: PersonaLiquidacion; editable: boolean; liquidacionId: string }) {
  const [abierto, setAbierto] = useState(false);
  return (
    <div>
      <button type="button" className="flex w-full flex-wrap items-center gap-3 px-2 py-2.5 text-left transition-colors hover:bg-muted/40" aria-expanded={abierto} onClick={() => setAbierto((v) => !v)}>
        <ChevronDown className={cn("h-4 w-4 text-muted-foreground transition-transform", abierto && "rotate-180")} />
        <span className="min-w-0 flex-1">
          <span className="text-[14px] font-medium text-foreground">{p.nombre}</span>
          <span className="text-[12px] text-muted-foreground">{p.cedula ? ` · C.C. ${p.cedula}` : ""} · {p.lineas.length} {p.lineas.length === 1 ? "turno" : "turnos"}</span>
        </span>
        {p.avisos > 0 && (
          <EstadoPunto tono="warning">{p.avisos} {p.avisos === 1 ? "aviso" : "avisos"}</EstadoPunto>
        )}
        {p.numero_comprobante && <span className="text-xs text-muted-foreground">{p.numero_comprobante}</span>}
        <span className="w-32 text-right text-[13.5px] font-medium tabular-nums text-foreground">{formatCOP(p.total)}</span>
      </button>
      {abierto && (
        <div className="divide-y divide-border px-2 pb-2 pl-9">
          {p.lineas.map((l) => <LineaFila key={l.linea_id} l={l} editable={editable} liquidacionId={liquidacionId} />)}
          {p.descuentos.map((d) => (
            <div key={d.id} className="flex items-baseline justify-between gap-2 py-2 text-sm">
              <span className="text-muted-foreground">{formatFecha(d.fecha)} · Descuento · {d.concepto}</span>
              <span className="tabular-nums">− {formatCOP(d.monto)}</span>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

function PagarDialog({ liq, total, onClose }: { liq: Liquidacion; total: number; onClose: () => void }) {
  const qc = useQueryClient();
  const [fecha, setFecha] = useState(hoyISO());
  const [metodo, setMetodo] = useState("transferencia");
  const [notas, setNotas] = useState("");
  const pagar = useMutation({
    mutationFn: () => pagarLiquidacion(liq.id, fecha, metodo, notas),
    onSuccess: (n) => {
      toast.success(`Liquidación pagada: ${n} ${n === 1 ? "comprobante" : "comprobantes"}`);
      qc.invalidateQueries({ queryKey: ["liquidaciones"] });
      qc.invalidateQueries({ queryKey: ["liquidacion", liq.id] });
      onClose();
    },
    onError: (e) => toast.error("No se pudo pagar", { description: mensajeError(e) }),
  });
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-w-sm">
        <DialogHeader>
          <DialogTitle>Registrar el pago de la quincena</DialogTitle>
        </DialogHeader>
        <div className="space-y-3">
          <p className="text-sm">{liq.personas} personas · {liq.turnos} turnos · <span className="font-semibold">{formatCOP(total)}</span></p>
          <div className="space-y-1">
            <Label htmlFor="pago-fecha" className="text-xs">Fecha de pago</Label>
            <CampoFecha id="pago-fecha" value={fecha} onChange={(v) => setFecha(v)} />
          </div>
          <div className="space-y-1">
            <Label className="text-xs">Método</Label>
            <Select value={metodo} onValueChange={setMetodo}>
              <SelectTrigger><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="transferencia">Transferencia</SelectItem>
                <SelectItem value="efectivo">Efectivo</SelectItem>
                <SelectItem value="nomina">Nómina</SelectItem>
                <SelectItem value="otro">Otro</SelectItem>
              </SelectContent>
            </Select>
          </div>
          <div className="space-y-1">
            <Label htmlFor="pago-notas" className="text-xs">Notas (opcional)</Label>
            <Textarea id="pago-notas" rows={2} value={notas} onChange={(e) => setNotas(e.target.value)} />
          </div>
          {/* QA2 #41 · pagar antes del cierre deja fuera los turnos de los días que faltan. */}
          {liq.hasta >= hoyISO() && (
            <p className="rounded-md border border-warning/40 bg-warning/5 px-3 py-2 text-[12.5px] text-foreground">
              La quincena va hasta el {formatFecha(liq.hasta)} y todavía no ha terminado. Si la pagas hoy, los turnos de los días que faltan
              ya no entran en otra liquidación de estas fechas: se pagarán uno por uno.
            </p>
          )}
          <p className="text-xs text-muted-foreground">
            Genera un comprobante por persona y marca los turnos como pagados. Si te equivocas, Finanzas puede reversar el pago mientras no esté conciliado con el banco.
          </p>
        </div>
        <DialogFooter>
          <Button variant="ghost" onClick={onClose}>Cancelar</Button>
          <Button disabled={!fecha || pagar.isPending} onClick={() => pagar.mutate()}>
            {pagar.isPending && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}Registrar pago
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function Detalle({ liq, onVolver }: { liq: Liquidacion; onVolver: () => void }) {
  const qc = useQueryClient();
  const [pagando, setPagando] = useState(false);
  const [soloAvisos, setSoloAvisos] = useState(false);
  const det = useQuery({ queryKey: ["liquidacion", liq.id], queryFn: () => detalleLiquidacion(liq.id) });
  const desc = useQuery({ queryKey: ["liquidacion-descuentos", liq.id], queryFn: () => descuentosLiquidacion(liq.id) });
  const personas = useMemo(() => agruparPorPersona(det.data ?? [], desc.data ?? []), [det.data, desc.data]);
  const visibles = soloAvisos ? personas.filter((p) => p.avisos > 0) : personas;
  const total = personas.reduce((s, p) => s + p.total, 0);
  const avisos = personas.reduce((s, p) => s + p.avisos, 0);
  const borrador = liq.estado === "borrador";

  const recalcular = useMutation({
    mutationFn: () => recalcularLiquidacion(liq.id),
    onSuccess: (n) => {
      toast.success(`Recalculada: ${n} turnos`);
      qc.invalidateQueries({ queryKey: ["liquidacion", liq.id] });
      qc.invalidateQueries({ queryKey: ["liquidacion-descuentos", liq.id] });
      qc.invalidateQueries({ queryKey: ["liquidaciones"] });
    },
    onError: (e) => toast.error("No se pudo recalcular", { description: mensajeError(e) }),
  });
  const eliminar = useMutation({
    mutationFn: () => eliminarLiquidacion(liq.id),
    onSuccess: () => {
      toast.success("Borrador eliminado");
      qc.invalidateQueries({ queryKey: ["liquidaciones"] });
      onVolver();
    },
    onError: (e) => toast.error("No se pudo eliminar", { description: mensajeError(e) }),
  });

  const exportar = () => {
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(filasListaPagos(personas)), "Lista de pagos");
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(filasDetalle(det.data ?? [])), "Detalle por turno");
    XLSX.writeFile(wb, `liquidacion-${liq.desde}-a-${liq.hasta}.xlsx`);
  };

  return (
    <div className="space-y-6">
      <div className="-mt-2">
        <Button variant="ghost" size="sm" className="-ml-2 h-7 gap-1.5 text-[11.5px] text-muted-foreground hover:text-foreground" onClick={onVolver}>
          <ArrowLeft className="h-3.5 w-3.5" strokeWidth={1.75} />Liquidaciones
        </Button>
      </div>
      <div className="flex flex-wrap items-start justify-between gap-3 border-b border-border pb-5">
        <div>
          <h1 className="font-serif text-[24px] leading-tight tracking-[-0.015em] text-foreground md:text-[28px]">Quincena {formatFecha(liq.desde)} – {formatFecha(liq.hasta)}</h1>
          <p className="text-[13px] text-muted-foreground">
            {borrador ? "Borrador" : `Pagada el ${formatFecha(liq.fecha_pago)} · ${liq.metodo_pago ?? ""}`} · {personas.length} personas · {formatCOP(total)}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {borrador ? (
            <Button size="sm" disabled={personas.length === 0} onClick={() => setPagando(true)}><Wallet className="mr-2 h-4 w-4" />Registrar pago</Button>
          ) : (
            <Button
              variant="outline"
              size="sm"
              disabled={personas.length === 0}
              onClick={() => generarComprobantesPDF({ desde: liq.desde, hasta: liq.hasta, fechaPago: liq.fecha_pago, metodo: liq.metodo_pago, personas })}
            >
              <FileText className="mr-2 h-4 w-4" />Comprobantes
            </Button>
          )}
          {!borrador && (
            <ReversarLiquidacionButton
              liquidacionId={liq.id}
              onListo={() => {
                qc.invalidateQueries();
                onVolver();
              }}
            />
          )}
          <MasAcciones
            acciones={[
              { label: "Descargar Excel", icon: Download, disabled: personas.length === 0, onSelect: exportar },
              borrador && {
                label: "Previa de comprobantes",
                icon: FileText,
                disabled: personas.length === 0,
                onSelect: () => generarComprobantesPDF({ desde: liq.desde, hasta: liq.hasta, fechaPago: liq.fecha_pago, metodo: liq.metodo_pago, personas }),
              },
              borrador && { label: "Recalcular", icon: RefreshCw, disabled: recalcular.isPending, onSelect: () => recalcular.mutate() },
              borrador && {
                label: "Eliminar borrador",
                icon: Trash2,
                destructive: true,
                disabled: eliminar.isPending,
                onSelect: async () => {
                  if (await confirmar({ title: "¿Eliminar este borrador?", description: "Los turnos vuelven a quedar pendientes para otra liquidación.", confirmText: "Eliminar", destructive: true })) eliminar.mutate();
                },
              },
            ]}
          />
        </div>
      </div>

      {avisos > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-2 border-l-2 border-warning py-1 pl-3 text-sm">
          <span className="flex items-center gap-2"><AlertTriangle className="h-4 w-4 text-warning" />{avisos} {avisos === 1 ? "aviso para revisar" : "avisos para revisar"} antes de pagar</span>
          <Button variant="link" size="sm" className="h-auto p-0" onClick={() => setSoloAvisos((v) => !v)}>{soloAvisos ? "Ver todos" : "Ver solo los que tienen aviso"}</Button>
        </div>
      )}

      {det.error ? (
        <EstadoError titulo="No se pudo cargar la liquidación" error={det.error} onRetry={() => det.refetch()} />
      ) : det.isLoading ? (
        <p className="py-10 text-center text-sm text-muted-foreground">Cargando…</p>
      ) : personas.length === 0 ? (
        <p className="border-y border-border py-10 text-center text-sm text-muted-foreground">No hay turnos pendientes de pago en esta quincena.</p>
      ) : (
        <div className="divide-y divide-border border-y border-border">
          {visibles.map((p) => <Persona key={p.personal_id} p={p} editable={borrador} liquidacionId={liq.id} />)}
          <div className="flex items-baseline justify-between px-2 py-3">
            <span className="text-[13px] font-medium text-foreground">Total de la quincena</span>
            <span className="font-serif text-[22px] leading-none tabular-nums text-foreground">{formatCOP(total)}</span>
          </div>
        </div>
      )}
      {pagando && <PagarDialog liq={liq} total={total} onClose={() => setPagando(false)} />}
    </div>
  );
}

/**
 * Liquidación quincenal única (F2.1.9): la única forma de pagar al personal.
 * Borrador por quincena → revisar avisos y ajustar → registrar pago (un
 * comprobante por persona). Reemplaza los pagos sueltos por evento y por persona.
 */
export default function LiquidacionPage() {
  const qc = useQueryClient();
  const [abierta, setAbierta] = useState<string | null>(null);
  const lista = useQuery({ queryKey: ["liquidaciones"], queryFn: listLiquidaciones });
  const can = useCan();
  const puedeMarcar = can(["admin", "finanzas"]);
  const actual = quincenaDe(new Date());
  const anterior = quincenaAnterior(new Date());

  const crear = useMutation({
    mutationFn: (q: { desde: string; hasta: string }) => crearLiquidacion(q.desde, q.hasta),
    onSuccess: (id) => {
      qc.invalidateQueries({ queryKey: ["liquidaciones"] });
      setAbierta(id);
    },
    onError: (e) => toast.error("No se pudo crear", { description: mensajeError(e) }),
  });

  const seleccionada = (lista.data ?? []).find((l) => l.id === abierta);
  if (seleccionada) return <Detalle liq={seleccionada} onVolver={() => setAbierta(null)} />;

  return (
    <div className="space-y-6">
      <PageHeader
        title="Liquidación quincenal"
        description="Un solo pago por persona y quincena, con comprobante. Incluye horas extra y recargos de cada turno."
        actions={
          <div className="flex items-center gap-1">
            <Button size="sm" disabled={crear.isPending} onClick={() => crear.mutate(actual)}>
              {/* Recorrido #108 · el botón dice que crea y de qué fechas */}
              <Plus className="mr-1 h-4 w-4" />Crear liquidación {formatFecha(actual.desde).slice(0, 5)}–{formatFecha(actual.hasta).slice(0, 5)}
            </Button>
            <MasAcciones
              acciones={[
                {
                  label: `Crear la de la quincena anterior (${formatFecha(anterior.desde)} – ${formatFecha(anterior.hasta)})`,
                  icon: Plus,
                  disabled: crear.isPending,
                  onSelect: () => crear.mutate(anterior),
                },
              ]}
            />
          </div>
        }
      />
      {lista.error ? (
        <EstadoError titulo="No se pudieron cargar las liquidaciones" error={lista.error} onRetry={() => lista.refetch()} />
      ) : lista.isLoading ? (
        <p className="py-10 text-center text-sm text-muted-foreground">Cargando…</p>
      ) : (lista.data ?? []).length === 0 ? (
        <p className="border-y border-border py-10 text-center text-sm text-muted-foreground">
          Todavía no hay liquidaciones. Crea la de la quincena para ver lo que se le debe a cada persona.
        </p>
      ) : (
        <div className="divide-y divide-border border-y border-border">
          {(lista.data ?? []).map((l) => (
            <button key={l.id} type="button" className="flex w-full flex-wrap items-center gap-3 px-2 py-2.5 text-left transition-colors hover:bg-muted/40" onClick={() => setAbierta(l.id)}>
              <span className="min-w-0 flex-1">
                <span className="text-[14px] font-medium text-foreground">{formatFecha(l.desde)} – {formatFecha(l.hasta)}</span>
                <span className="text-[12px] text-muted-foreground"> · {l.personas} personas · {l.turnos} turnos</span>
              </span>
              <EstadoPunto tono={l.estado === "pagada" ? "primary" : "warning"}>
                {l.estado === "pagada" ? `Pagada ${formatFecha(l.fecha_pago)}` : "Borrador"}
              </EstadoPunto>
              <span className="w-32 text-right text-[13.5px] font-medium tabular-nums text-foreground">{formatCOP(l.total)}</span>
            </button>
          ))}
        </div>
      )}
      <div className="space-y-1 pt-4">
        <ConsumosDelMes esFinanzas={puedeMarcar} />
        <p className="text-[12px] text-muted-foreground">
          Quien está en el personal de eventos se descuenta solo en su liquidación. A los de planta se les descuenta en la nómina y aquí se marca.
        </p>
      </div>
    </div>
  );
}

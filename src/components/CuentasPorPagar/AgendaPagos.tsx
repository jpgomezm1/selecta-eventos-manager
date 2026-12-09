import { useMemo, useState } from "react";
import { CampoFecha } from "@/components/Forms/CampoFecha";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { CalendarClock, ChevronLeft, ChevronRight } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { ORIGEN_CXP, programarPago, type CuentaPorPagar } from "@/integrations/supabase/apiCuentasPorPagar";
import { listEmpresasEmisoras } from "@/integrations/supabase/apiCartera";
import { armarAgenda, estaVencida, moverAgenda, rangoAgenda, type ModoAgenda } from "@/lib/agendaPagos";
import { mensajeError } from "@/lib/errores";
import { formatCOP, formatFecha } from "@/lib/formato";
import { cn } from "@/lib/utils";

const NINGUNA = "__ninguna__";

function ProgramarDialog({ c, onClose }: { c: CuentaPorPagar; onClose: () => void }) {
  const qc = useQueryClient();
  const empresas = useQuery({ queryKey: ["empresas-emisoras"], queryFn: listEmpresasEmisoras });
  const [fecha, setFecha] = useState(c.fecha_programada);
  const [empresa, setEmpresa] = useState(c.empresa_emisora_id ?? NINGUNA);
  const guardar = useMutation({
    mutationFn: () => programarPago(c.id, fecha, empresa === NINGUNA ? null : empresa),
    onSuccess: () => {
      toast.success(`Pago a ${c.proveedor} programado para el ${formatFecha(fecha)}`);
      qc.invalidateQueries({ queryKey: ["cxp"] });
      onClose();
    },
    onError: (e) => toast.error("No se pudo programar el pago", { description: mensajeError(e) }),
  });
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-w-sm">
        <DialogHeader>
          <DialogTitle className="text-base">Programar {formatCOP(c.saldo)} a {c.proveedor}</DialogTitle>
        </DialogHeader>
        <p className="text-xs text-muted-foreground">Vence el {formatFecha(c.vencimiento)}.</p>
        <div className="space-y-3">
          <div className="space-y-1">
            <Label htmlFor="prog-fecha" className="text-xs">Pagar el</Label>
            <CampoFecha id="prog-fecha" value={fecha} onChange={(v) => setFecha(v)} />
          </div>
          <div className="space-y-1">
            <Label className="text-xs">Paga la empresa</Label>
            <Select value={empresa} onValueChange={setEmpresa}>
              <SelectTrigger><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value={NINGUNA}>Sin asignar</SelectItem>
                {(empresas.data ?? []).map((e) => <SelectItem key={e.id} value={e.id}>{e.nombre}</SelectItem>)}
              </SelectContent>
            </Select>
          </div>
        </div>
        <DialogFooter>
          <Button variant="ghost" onClick={onClose}>Cancelar</Button>
          <Button disabled={!fecha || guardar.isPending} onClick={() => guardar.mutate()}>Guardar</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function Fila({ c, hoy, puedePagar, onPagar, onProgramar }: {
  c: CuentaPorPagar; hoy: string; puedePagar: boolean; onPagar: (c: CuentaPorPagar) => void; onProgramar: (c: CuentaPorPagar) => void;
}) {
  const vencida = estaVencida(c, hoy);
  return (
    <tr className={cn(vencida && "bg-destructive/5")}>
      <td className="whitespace-nowrap px-2 py-2.5 tabular-nums">{formatFecha(c.fecha_programada)}</td>
      <td className="px-2 py-2.5">
        <span className="font-medium">{c.proveedor}</span>
        <span className="block text-[12px] text-muted-foreground">
          {[c.categoria ?? ORIGEN_CXP[c.origen], c.numero_factura && `Factura ${c.numero_factura}`, c.evento].filter(Boolean).join(" · ")}
        </span>
      </td>
      <td className={cn("whitespace-nowrap px-2 py-2.5 text-xs", vencida ? "font-medium text-destructive" : "text-muted-foreground")}>
        {vencida ? `Vencida desde el ${formatFecha(c.vencimiento)}` : `Vence ${formatFecha(c.vencimiento)}`}
      </td>
      <td className="px-2 py-2.5 text-right font-medium tabular-nums">{formatCOP(c.saldo)}</td>
      <td className="px-2 py-2.5 text-right">
        {puedePagar && (
          <div className="flex justify-end gap-1">
            <Button size="sm" variant="ghost" onClick={() => onProgramar(c)} aria-label={`Programar el pago a ${c.proveedor}`}>
              <CalendarClock className="h-4 w-4" />
            </Button>
            <Button size="sm" onClick={() => onPagar(c)}>Pagar</Button>
          </div>
        )}
      </td>
    </tr>
  );
}

/** F3.3.2 · agenda semanal o mensual de pagos, por empresa que paga; vencidas resaltadas. */
export function AgendaPagos({ cuentas, hoy, puedePagar, onPagar }: {
  cuentas: CuentaPorPagar[]; hoy: string; puedePagar: boolean; onPagar: (c: CuentaPorPagar) => void;
}) {
  const [modo, setModo] = useState<ModoAgenda>("semana");
  const [ref, setRef] = useState(hoy);
  const [programando, setProgramando] = useState<CuentaPorPagar | null>(null);
  const { desde, hasta } = rangoAgenda(modo, ref);
  const agenda = useMemo(() => armarAgenda(cuentas, desde, hasta, hoy), [cuentas, desde, hasta, hoy]);
  const encabezado = (
    <thead>
      <tr className="border-b border-border text-left text-[12px] text-muted-foreground">
        <th className="h-9 px-2 font-medium">Pagar el</th>
        <th className="h-9 px-2 font-medium">Proveedor</th>
        <th className="h-9 px-2 font-medium">Vencimiento</th>
        <th className="h-9 px-2 text-right font-medium">Monto</th>
        <th className="h-9 px-2" />
      </tr>
    </thead>
  );
  const filas = (l: CuentaPorPagar[]) =>
    l.map((c) => <Fila key={c.id} c={c} hoy={hoy} puedePagar={puedePagar} onPagar={onPagar} onProgramar={setProgramando} />);

  return (
    <div className="space-y-8">
      <div className="flex flex-wrap items-center gap-2">
        <Select value={modo} onValueChange={(v) => setModo(v as ModoAgenda)}>
          <SelectTrigger className="h-9 w-28"><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value="semana">Semana</SelectItem>
            <SelectItem value="mes">Mes</SelectItem>
          </SelectContent>
        </Select>
        <Button variant="ghost" size="icon" className="h-9 w-9" aria-label="Periodo anterior" onClick={() => setRef(moverAgenda(modo, ref, -1))}><ChevronLeft className="h-4 w-4" /></Button>
        <span className="text-center text-[13px] font-medium tabular-nums sm:min-w-52">{formatFecha(desde)} – {formatFecha(hasta)}</span>
        <Button variant="ghost" size="icon" className="h-9 w-9" aria-label="Periodo siguiente" onClick={() => setRef(moverAgenda(modo, ref, 1))}><ChevronRight className="h-4 w-4" /></Button>
        <Button variant="ghost" size="sm" onClick={() => setRef(hoy)}>Hoy</Button>
        <span className="w-full text-[13px] text-muted-foreground sm:ml-auto sm:w-auto">A pagar en el periodo: <span className="font-medium tabular-nums text-foreground">{formatCOP(agenda.totalPeriodo)}</span></span>
      </div>

      {agenda.atrasadas.length > 0 && (
        <section className="overflow-x-auto">
          <h3 className="text-[15px] font-semibold text-destructive">
            Atrasadas: programadas antes y sin pagar · {formatCOP(agenda.totalAtrasadas)}
          </h3>
          <table className="mt-2 w-full text-sm">{encabezado}<tbody className="divide-y divide-border border-b border-border">{filas(agenda.atrasadas)}</tbody></table>
        </section>
      )}

      {agenda.porEmpresa.length === 0 ? (
        <p className="border-y border-border py-12 text-center text-sm text-muted-foreground">No hay pagos programados en este periodo.</p>
      ) : (
        agenda.porEmpresa.map((g) => (
          <section key={g.empresaId ?? "sin"} className="overflow-x-auto">
            <div className="flex items-baseline justify-between gap-3">
              <h3 className="text-[15px] font-semibold text-foreground">{g.empresa}</h3>
              <span className="text-[13px] font-medium tabular-nums">{formatCOP(g.total)}</span>
            </div>
            <table className="mt-2 w-full text-sm">{encabezado}<tbody className="divide-y divide-border border-b border-border">{filas(g.cuentas)}</tbody></table>
          </section>
        ))
      )}
      {programando && <ProgramarDialog c={programando} onClose={() => setProgramando(null)} />}
    </div>
  );
}

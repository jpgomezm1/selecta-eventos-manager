import { useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { CalendarClock, ChevronLeft, ChevronRight } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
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
          <DialogTitle className="text-base">Programar {formatCOP(c.monto)} a {c.proveedor}</DialogTitle>
        </DialogHeader>
        <p className="text-xs text-muted-foreground">Vence el {formatFecha(c.vencimiento)}.</p>
        <div className="space-y-3">
          <div className="space-y-1">
            <Label htmlFor="prog-fecha" className="text-xs">Pagar el</Label>
            <Input id="prog-fecha" type="date" value={fecha} onChange={(e) => setFecha(e.target.value)} />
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
      <td className="whitespace-nowrap px-4 py-2 tabular-nums">{formatFecha(c.fecha_programada)}</td>
      <td className="px-4 py-2">
        <span className="font-medium">{c.proveedor}</span>
        <span className="block text-xs text-muted-foreground">
          {[c.categoria ?? ORIGEN_CXP[c.origen], c.numero_factura && `Factura ${c.numero_factura}`, c.evento].filter(Boolean).join(" · ")}
        </span>
      </td>
      <td className={cn("whitespace-nowrap px-4 py-2 text-xs", vencida ? "font-medium text-destructive" : "text-muted-foreground")}>
        {vencida ? `Vencida desde el ${formatFecha(c.vencimiento)}` : `Vence ${formatFecha(c.vencimiento)}`}
      </td>
      <td className="px-4 py-2 text-right font-medium tabular-nums">{formatCOP(c.monto)}</td>
      <td className="px-4 py-2 text-right">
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
      <tr className="border-b border-border bg-muted/40 text-left text-xs text-muted-foreground">
        <th className="px-4 py-2 font-medium">Pagar el</th>
        <th className="px-4 py-2 font-medium">Proveedor</th>
        <th className="px-4 py-2 font-medium">Vencimiento</th>
        <th className="px-4 py-2 text-right font-medium">Monto</th>
        <th className="px-4 py-2" />
      </tr>
    </thead>
  );
  const filas = (l: CuentaPorPagar[]) =>
    l.map((c) => <Fila key={c.id} c={c} hoy={hoy} puedePagar={puedePagar} onPagar={onPagar} onProgramar={setProgramando} />);

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <Select value={modo} onValueChange={(v) => setModo(v as ModoAgenda)}>
          <SelectTrigger className="w-32"><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value="semana">Semana</SelectItem>
            <SelectItem value="mes">Mes</SelectItem>
          </SelectContent>
        </Select>
        <Button variant="outline" size="icon" aria-label="Periodo anterior" onClick={() => setRef(moverAgenda(modo, ref, -1))}><ChevronLeft className="h-4 w-4" /></Button>
        <span className="min-w-52 text-center text-sm font-medium">{formatFecha(desde)} – {formatFecha(hasta)}</span>
        <Button variant="outline" size="icon" aria-label="Periodo siguiente" onClick={() => setRef(moverAgenda(modo, ref, 1))}><ChevronRight className="h-4 w-4" /></Button>
        <Button variant="ghost" size="sm" onClick={() => setRef(hoy)}>Hoy</Button>
        <span className="ml-auto text-sm">A pagar en el periodo: <span className="font-medium tabular-nums">{formatCOP(agenda.totalPeriodo)}</span></span>
      </div>

      {agenda.atrasadas.length > 0 && (
        <Card className="overflow-x-auto border-destructive/40">
          <p className="px-4 pt-3 text-sm font-medium text-destructive">
            Atrasadas: programadas antes y sin pagar · {formatCOP(agenda.totalAtrasadas)}
          </p>
          <table className="w-full text-sm">{encabezado}<tbody className="divide-y divide-border">{filas(agenda.atrasadas)}</tbody></table>
        </Card>
      )}

      {agenda.porEmpresa.length === 0 ? (
        <Card className="py-12 text-center text-sm text-muted-foreground">No hay pagos programados en este periodo.</Card>
      ) : (
        agenda.porEmpresa.map((g) => (
          <Card key={g.empresaId ?? "sin"} className="overflow-x-auto">
            <div className="flex items-center justify-between px-4 pt-3 text-sm">
              <span className="font-medium">{g.empresa}</span>
              <span className="font-medium tabular-nums">{formatCOP(g.total)}</span>
            </div>
            <table className="w-full text-sm">{encabezado}<tbody className="divide-y divide-border">{filas(g.cuentas)}</tbody></table>
          </Card>
        ))
      )}
      {programando && <ProgramarDialog c={programando} onClose={() => setProgramando(null)} />}
    </div>
  );
}

import { useState } from "react";
import { CampoFecha } from "@/components/Forms/CampoFecha";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { EstadoPunto } from "@/components/Layout/EstadoPunto";
import { listarCajas } from "@/integrations/supabase/apiCuentasPorPagar";
import {
  anticiposDe,
  anularAnticipo,
  buscarPersonalReemplazo,
  corregirPagoTurno,
  pagarTurnoIndividual,
  registrarAnticipo,
  reemplazarPersonal,
  reversarLiquidacion,
} from "@/integrations/supabase/apiLiquidacion";
import { useCan } from "@/hooks/useCan";
import { confirmar } from "@/lib/confirmar";
import { mensajeError } from "@/lib/errores";
import { formatCOP, formatFecha } from "@/lib/formato";

const hoy = () => new Date().toLocaleDateString("en-CA", { timeZone: "America/Bogota" });
const METODOS = [
  ["efectivo", "Efectivo"],
  ["transferencia", "Transferencia"],
  ["nomina", "Nómina"],
  ["otro", "Otro"],
] as const;

/** Método de pago y, si es efectivo, la caja menor de la que sale (opcional). */
function MetodoYCaja({
  metodo,
  setMetodo,
  caja,
  setCaja,
}: {
  metodo: string;
  setMetodo: (v: string) => void;
  caja: string;
  setCaja: (v: string) => void;
}) {
  const { data: cajas = [] } = useQuery({ queryKey: ["cajas-menores"], queryFn: listarCajas, retry: false });
  return (
    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
      <div className="space-y-1.5">
        <Label>Cómo se paga</Label>
        <Select value={metodo} onValueChange={(v) => { setMetodo(v); if (v !== "efectivo") setCaja("ninguna"); }}>
          <SelectTrigger aria-label="Cómo se paga"><SelectValue /></SelectTrigger>
          <SelectContent>
            {METODOS.map(([v, t]) => <SelectItem key={v} value={v}>{t}</SelectItem>)}
          </SelectContent>
        </Select>
      </div>
      {metodo === "efectivo" && cajas.length > 0 && (
        <div className="space-y-1.5">
          <Label>Sale de</Label>
          <Select value={caja} onValueChange={setCaja}>
            <SelectTrigger aria-label="De dónde sale el efectivo"><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value="ninguna">Otro efectivo (no de una caja menor)</SelectItem>
              {cajas.map((c) => (
                <SelectItem key={c.id} value={c.id}>{c.nombre} · tiene {formatCOP(c.saldo)}</SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
      )}
    </div>
  );
}

/** Encargado en sitio: quien no vino se reemplaza por alguien de la base (por cédula) o por una persona nueva. */
export function ReemplazoForm({ eventoPersonalId, nombreAusente, onListo, eventoId, abiertoInicial = false }: {
  eventoPersonalId: string;
  nombreAusente: string;
  onListo: () => void;
  /** Recorrido #98 · con el evento se busca en el personal por nombre. */
  eventoId?: string;
  abiertoInicial?: boolean;
}) {
  const [abierto, setAbierto] = useState(abiertoInicial);
  const [busca, setBusca] = useState("");
  const [elegido, setElegido] = useState<{ id: string; nombre: string } | null>(null);
  const [nueva, setNueva] = useState(!eventoId);
  const [nombre, setNombre] = useState("");
  const [cedula, setCedula] = useState("");
  const [telefono, setTelefono] = useState("");
  const opciones = useQuery({
    queryKey: ["buscar-reemplazo", eventoId, busca.trim()],
    queryFn: () => buscarPersonalReemplazo(eventoId!, busca.trim()),
    enabled: !!eventoId && !nueva && !elegido && busca.trim().length >= 3,
  });
  const guardar = useMutation({
    mutationFn: () =>
      reemplazarPersonal(eventoPersonalId, elegido ? { personalId: elegido.id } : { nombre, cedula, telefono }),
    onSuccess: () => {
      toast.success(`Reemplazo registrado: ${elegido?.nombre ?? nombre.trim()} cubre a ${nombreAusente}`, {
        description: "Ya aparece en tu personal para marcar llegada y salida.",
      });
      setAbierto(false);
      setBusca("");
      setElegido(null);
      setNombre("");
      setCedula("");
      setTelefono("");
      onListo();
    },
    onError: (e) => toast.error("No se pudo registrar el reemplazo", { description: mensajeError(e) }),
  });
  if (!abierto) {
    return (
      <Button size="sm" variant="outline" className="h-11" onClick={() => setAbierto(true)}>
        Poner reemplazo
      </Button>
    );
  }
  const listo = elegido ? true : nueva && !!nombre.trim() && !!cedula.trim();
  return (
    <div className="w-full space-y-2 rounded-md border border-border p-3">
      <p className="text-[13px] font-medium">¿Quién llegó en lugar de {nombreAusente}?</p>
      {elegido ? (
        <div className="flex h-11 items-center justify-between rounded-md border border-input px-3 text-sm">
          <span>{elegido.nombre}</span>
          <button type="button" className="text-xs text-muted-foreground hover:text-foreground" onClick={() => setElegido(null)}>cambiar</button>
        </div>
      ) : !nueva ? (
        <>
          <Input className="h-11 text-base" placeholder="Buscar por nombre o cédula" value={busca} onChange={(e) => setBusca(e.target.value)} autoFocus />
          {(opciones.data ?? []).length > 0 && (
            <ul className="divide-y divide-border rounded-md border border-border">
              {(opciones.data ?? []).map((o) => (
                <li key={o.id}>
                  <button type="button" className="flex min-h-[44px] w-full items-center justify-between gap-2 px-3 text-left text-sm hover:bg-accent" onClick={() => setElegido({ id: o.id, nombre: o.nombre })}>
                    <span className="truncate">{o.nombre}</span>
                    <span className="shrink-0 text-xs text-muted-foreground">{o.rol}{o.cedula_fin && ` · …${o.cedula_fin}`}</span>
                  </button>
                </li>
              ))}
            </ul>
          )}
          {busca.trim().length >= 3 && opciones.isSuccess && (opciones.data ?? []).length === 0 && (
            <p className="text-[12px] text-muted-foreground">No está en el personal.</p>
          )}
          <button type="button" className="text-[12.5px] font-medium text-primary" onClick={() => { setNueva(true); setNombre(busca); }}>
            Es alguien nuevo: escribir nombre y cédula
          </button>
        </>
      ) : (
        <>
          <Input className="h-11 text-base" placeholder="Nombre completo" value={nombre} onChange={(e) => setNombre(e.target.value)} />
          <div className="grid grid-cols-2 gap-2">
            <Input className="h-11 text-base" inputMode="numeric" placeholder="Cédula" value={cedula} onChange={(e) => setCedula(e.target.value)} />
            <Input className="h-11 text-base" inputMode="tel" placeholder="Celular (opcional)" value={telefono} onChange={(e) => setTelefono(e.target.value)} />
          </div>
          <p className="text-[12px] text-muted-foreground">
            Si la cédula ya está en la base, se usa esa persona. Si es nueva, queda con el mismo cargo y tarifa de quien no vino.
          </p>
          {eventoId && (
            <button type="button" className="text-[12.5px] font-medium text-primary" onClick={() => setNueva(false)}>Buscar en el personal</button>
          )}
        </>
      )}
      <div className="flex justify-end gap-2">
        <Button size="sm" variant="ghost" className="h-11" onClick={() => setAbierto(false)}>Cancelar</Button>
        <Button size="sm" className="h-11" disabled={!listo || guardar.isPending} onClick={() => guardar.mutate()}>
          Registrar reemplazo
        </Button>
      </div>
    </div>
  );
}

/** Pagar un solo turno (p. ej. en efectivo el mismo día). */
export function PagarTurnoDialog({ eventoPersonalId, evento, abierto, onCerrar }: { eventoPersonalId: string; evento: string; abierto: boolean; onCerrar: () => void }) {
  const qc = useQueryClient();
  const [fecha, setFecha] = useState(hoy());
  const [metodo, setMetodo] = useState("efectivo");
  const [caja, setCaja] = useState("ninguna");
  const [notas, setNotas] = useState("");
  const pagar = useMutation({
    mutationFn: () => pagarTurnoIndividual(eventoPersonalId, fecha, metodo, caja === "ninguna" ? null : caja, notas),
    onSuccess: () => {
      toast.success("Turno pagado", { description: "Queda con su comprobante y ya no entra en la quincena." });
      qc.invalidateQueries();
      onCerrar();
    },
    onError: (e) => toast.error("No se pudo pagar", { description: mensajeError(e) }),
  });
  return (
    <Dialog open={abierto} onOpenChange={(v) => !v && onCerrar()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Pagar este turno</DialogTitle>
          <DialogDescription>
            {evento}. Se calcula igual que en la liquidación (horas, extras y recargos) y se descuentan los almuerzos y anticipos pendientes.
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-3">
          <div className="space-y-1.5">
            <Label htmlFor="pago-fecha">Fecha del pago</Label>
            <CampoFecha id="pago-fecha" value={fecha} onChange={(v) => setFecha(v)} />
          </div>
          <MetodoYCaja metodo={metodo} setMetodo={setMetodo} caja={caja} setCaja={setCaja} />
          <Textarea rows={2} placeholder="Nota (opcional)" value={notas} onChange={(e) => setNotas(e.target.value)} />
        </div>
        <DialogFooter>
          <Button variant="ghost" onClick={onCerrar}>Cancelar</Button>
          <Button disabled={!fecha || pagar.isPending} onClick={() => pagar.mutate()}>Pagar</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/** Corregir un turno ya pagado: le faltó (pago adicional) o se le pagó de más (se descuenta después). */
export function CorregirPagoDialog({
  eventoPersonalId,
  evento,
  pagado,
  abierto,
  onCerrar,
}: {
  eventoPersonalId: string;
  evento: string;
  pagado: number;
  abierto: boolean;
  onCerrar: () => void;
}) {
  const qc = useQueryClient();
  const [sentido, setSentido] = useState<"falto" | "demas">("falto");
  const [monto, setMonto] = useState("");
  const [motivo, setMotivo] = useState("");
  const [metodo, setMetodo] = useState("transferencia");
  const [cuotas, setCuotas] = useState("1");
  const valor = Number(monto.replace(/\D/g, "")) || 0;
  const corregir = useMutation({
    mutationFn: () => corregirPagoTurno(eventoPersonalId, sentido === "falto" ? valor : -valor, motivo, hoy(), metodo, Number(cuotas) || 1),
    onSuccess: () => {
      toast.success(sentido === "falto" ? "Pago adicional registrado" : "Queda el descuento para las próximas liquidaciones");
      qc.invalidateQueries();
      onCerrar();
    },
    onError: (e) => toast.error("No se pudo corregir", { description: mensajeError(e) }),
  });
  return (
    <Dialog open={abierto} onOpenChange={(v) => !v && onCerrar()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Corregir el pago</DialogTitle>
          <DialogDescription>{evento} · se pagaron {formatCOP(pagado)}.</DialogDescription>
        </DialogHeader>
        <div className="space-y-3">
          <Select value={sentido} onValueChange={(v) => setSentido(v as "falto" | "demas")}>
            <SelectTrigger aria-label="Qué pasó"><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value="falto">Le faltó plata: se le paga la diferencia</SelectItem>
              <SelectItem value="demas">Se le pagó de más: se le descuenta en las próximas liquidaciones</SelectItem>
            </SelectContent>
          </Select>
          <div className="space-y-1.5">
            <Label htmlFor="corr-monto">Diferencia</Label>
            <Input id="corr-monto" inputMode="numeric" value={monto} onChange={(e) => setMonto(e.target.value)} placeholder="Ej: 30000" />
          </div>
          {sentido === "falto" ? (
            <MetodoYCaja metodo={metodo} setMetodo={setMetodo} caja="ninguna" setCaja={() => undefined} />
          ) : (
            <div className="space-y-1.5">
              <Label htmlFor="corr-cuotas">En cuántas liquidaciones se descuenta</Label>
              <Input id="corr-cuotas" inputMode="numeric" value={cuotas} onChange={(e) => setCuotas(e.target.value)} />
            </div>
          )}
          <Textarea rows={2} placeholder="Motivo *" value={motivo} onChange={(e) => setMotivo(e.target.value)} />
        </div>
        <DialogFooter>
          <Button variant="ghost" onClick={onCerrar}>Cancelar</Button>
          <Button disabled={!valor || !motivo.trim() || corregir.isPending} onClick={() => corregir.mutate()}>Registrar</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

const TIPO: Record<string, string> = { anticipo: "Anticipo", prestamo: "Préstamo", correccion: "Pagado de más" };

/** Anticipos, préstamos y lo que se le pagó de más: se descuentan solos en las liquidaciones. */
export function AnticiposPanel({ personalId }: { personalId: string }) {
  const qc = useQueryClient();
  const can = useCan();
  const puedeAnular = can(["admin", "finanzas"]);
  const { data = [], isLoading } = useQuery({ queryKey: ["anticipos", personalId], queryFn: () => anticiposDe(personalId) });
  const [abierto, setAbierto] = useState(false);
  const [tipo, setTipo] = useState<"anticipo" | "prestamo">("anticipo");
  const [monto, setMonto] = useState("");
  const [cuotas, setCuotas] = useState("2");
  const [fecha, setFecha] = useState(hoy());
  const [metodo, setMetodo] = useState("efectivo");
  const [caja, setCaja] = useState("ninguna");
  const [notas, setNotas] = useState("");
  const valor = Number(monto.replace(/\D/g, "")) || 0;
  const pendiente = data.filter((a) => a.estado === "activo").reduce((s, a) => s + a.saldo, 0);

  const crear = useMutation({
    mutationFn: () => registrarAnticipo(personalId, tipo, valor, tipo === "prestamo" ? Number(cuotas) || 1 : 1, fecha, metodo, caja === "ninguna" ? null : caja, notas),
    onSuccess: () => {
      toast.success(tipo === "anticipo" ? "Anticipo registrado" : "Préstamo registrado", { description: "Se descuenta solo en las próximas liquidaciones." });
      qc.invalidateQueries({ queryKey: ["anticipos", personalId] });
      qc.invalidateQueries({ queryKey: ["cajas-menores"] });
      setAbierto(false);
      setMonto("");
      setNotas("");
    },
    onError: (e) => toast.error("No se pudo registrar", { description: mensajeError(e) }),
  });
  const anular = useMutation({
    mutationFn: (id: string) => anularAnticipo(id, "Registrado por error"),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["anticipos", personalId] }),
    onError: (e) => toast.error("No se pudo anular", { description: mensajeError(e) }),
  });

  return (
    <section className="space-y-3">
      <div className="flex items-end justify-between gap-3">
        <div>
          <h3 className="text-[15px] font-semibold text-foreground">Anticipos y préstamos</h3>
          <p className="text-[13px] text-muted-foreground">
            {pendiente > 0 ? `Debe ${formatCOP(pendiente)}: se descuenta en las próximas liquidaciones.` : "No debe nada."}
          </p>
        </div>
        <Button size="sm" onClick={() => setAbierto(true)}>Nuevo anticipo o préstamo</Button>
      </div>
      {isLoading ? null : data.length === 0 ? (
        <p className="text-[13px] text-muted-foreground">Sin anticipos ni préstamos.</p>
      ) : (
        <Table>
          <TableHeader>
            <TableRow className="border-border hover:bg-transparent">
              <TableHead className="h-9 text-[12px]">Fecha</TableHead>
              <TableHead className="h-9 text-[12px]">Qué</TableHead>
              <TableHead className="h-9 text-right text-[12px]">Monto</TableHead>
              <TableHead className="h-9 text-right text-[12px]">Debe</TableHead>
              <TableHead className="h-9 text-[12px]">Estado</TableHead>
              <TableHead className="h-9" />
            </TableRow>
          </TableHeader>
          <TableBody>
            {data.map((a) => (
              <TableRow key={a.id} className="border-border">
                <TableCell className="py-2 text-[13px] tabular-nums text-muted-foreground">{formatFecha(a.fecha)}</TableCell>
                <TableCell className="py-2 text-[13px]">
                  {TIPO[a.tipo]}
                  {a.cuotas > 1 && ` · ${a.cuotas} cuotas`}
                  {a.notas && <span className="block text-[12px] text-muted-foreground">{a.notas}</span>}
                </TableCell>
                <TableCell className="py-2 text-right text-[13px] tabular-nums">{formatCOP(a.monto)}</TableCell>
                <TableCell className="py-2 text-right text-[13px] tabular-nums">{formatCOP(a.saldo)}</TableCell>
                <TableCell className="py-2">
                  <EstadoPunto tono={a.estado === "activo" ? "warning" : a.estado === "saldado" ? "primary" : "muted"}>
                    {a.estado === "activo" ? "Por descontar" : a.estado === "saldado" ? "Saldado" : "Anulado"}
                  </EstadoPunto>
                </TableCell>
                <TableCell className="py-2 text-right">
                  {puedeAnular && a.estado === "activo" && a.saldo === a.monto && a.tipo !== "correccion" && (
                    <Button
                      size="sm"
                      variant="ghost"
                      className="h-8 text-xs"
                      disabled={anular.isPending}
                      onClick={async () => {
                        if (await confirmar({ title: "¿Anular este registro?", description: "Úsalo solo si se registró por error y la plata no se entregó.", confirmText: "Anular", destructive: true })) anular.mutate(a.id);
                      }}
                    >
                      Anular
                    </Button>
                  )}
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      )}

      <Dialog open={abierto} onOpenChange={setAbierto}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Nuevo anticipo o préstamo</DialogTitle>
            <DialogDescription>Sale como pago hoy y se descuenta solo de lo que tenga por cobrar, sin dejarlo en negativo.</DialogDescription>
          </DialogHeader>
          <div className="space-y-3">
            <Select value={tipo} onValueChange={(v) => setTipo(v as "anticipo" | "prestamo")}>
              <SelectTrigger aria-label="Tipo"><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="anticipo">Anticipo: se descuenta completo en la próxima liquidación</SelectItem>
                <SelectItem value="prestamo">Préstamo: se descuenta por cuotas</SelectItem>
              </SelectContent>
            </Select>
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <Label htmlFor="ant-monto">Monto</Label>
                <Input id="ant-monto" inputMode="numeric" value={monto} onChange={(e) => setMonto(e.target.value)} placeholder="Ej: 100000" />
              </div>
              {tipo === "prestamo" ? (
                <div className="space-y-1.5">
                  <Label htmlFor="ant-cuotas">Cuotas (liquidaciones)</Label>
                  <Input id="ant-cuotas" inputMode="numeric" value={cuotas} onChange={(e) => setCuotas(e.target.value)} />
                </div>
              ) : (
                <div className="space-y-1.5">
                  <Label htmlFor="ant-fecha">Fecha</Label>
                  <CampoFecha id="ant-fecha" value={fecha} onChange={(v) => setFecha(v)} />
                </div>
              )}
            </div>
            <MetodoYCaja metodo={metodo} setMetodo={setMetodo} caja={caja} setCaja={setCaja} />
            <Textarea rows={2} placeholder="Nota (opcional)" value={notas} onChange={(e) => setNotas(e.target.value)} />
          </div>
          <DialogFooter>
            <Button variant="ghost" onClick={() => setAbierto(false)}>Cancelar</Button>
            <Button disabled={!valor || crear.isPending} onClick={() => crear.mutate()}>Registrar</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </section>
  );
}

/** Reversar una liquidación pagada que todavía no está conciliada con el banco. */
export function ReversarLiquidacionButton({ liquidacionId, onListo }: { liquidacionId: string; onListo: () => void }) {
  const can = useCan();
  const reversar = useMutation({
    mutationFn: (motivo: string) => reversarLiquidacion(liquidacionId, motivo),
    onSuccess: () => {
      toast.success("Liquidación reversada", { description: "Volvió a borrador: corrígela y vuelve a registrar el pago." });
      onListo();
    },
    onError: (e) => toast.error("No se pudo reversar", { description: mensajeError(e) }),
  });
  if (!can(["admin", "finanzas"])) return null;
  return (
    <Button
      size="sm"
      variant="outline"
      disabled={reversar.isPending}
      onClick={async () => {
        const ok = await confirmar({
          title: "¿Reversar el pago de esta liquidación?",
          description: "Los comprobantes se borran, los turnos vuelven a pendientes y la liquidación vuelve a borrador. Solo se puede si no está conciliada con el banco.",
          confirmText: "Reversar",
          destructive: true,
        });
        if (ok) reversar.mutate("Pago registrado con un error");
      }}
    >
      Reversar el pago
    </Button>
  );
}

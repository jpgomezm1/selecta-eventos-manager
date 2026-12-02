import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { FileText, FileUp, Loader2, Plus } from "lucide-react";
import { PageHeader, KPI, KPIFila } from "@/components/Layout/PageHeader";
import { Button } from "@/components/ui/button";
import { EstadoPunto } from "@/components/Layout/EstadoPunto";
import { PESTANAS } from "@/components/Layout/Segmentado";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { EstadoError } from "@/components/EstadoError";
import {
  ORIGEN_CXP,
  anularCxp,
  crearCxp,
  listarCxp,
  pagarCxp,
  registrarGasto,
  subirFacturaGasto,
  subirSoportePago,
  sugerenciasGasto,
  type CuentaPorPagar,
} from "@/integrations/supabase/apiCuentasPorPagar";
import { listEmpresasEmisoras } from "@/integrations/supabase/apiCartera";
import { AgendaPagos } from "@/components/CuentasPorPagar/AgendaPagos";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { urlFacturaCompra } from "@/integrations/supabase/apiCompras";
import { listProveedores } from "@/integrations/supabase/apiProveedores";
import { useCan } from "@/hooks/useCan";
import { mensajeError } from "@/lib/errores";
import { formatCOP, formatFecha } from "@/lib/formato";
import { cn } from "@/lib/utils";

const SIN_EMPRESA = "__sin_empresa__";

const hoyISO = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
};

async function abrirArchivo(path: string) {
  try {
    window.open(await urlFacturaCompra(path), "_blank", "noopener");
  } catch (e) {
    toast.error("No se pudo abrir el archivo", { description: mensajeError(e) });
  }
}

function PagarDialog({ c, onClose }: { c: CuentaPorPagar; onClose: () => void }) {
  const qc = useQueryClient();
  const [fecha, setFecha] = useState(hoyISO());
  const [metodo, setMetodo] = useState("transferencia");
  const [soporte, setSoporte] = useState<File | null>(null);
  const pagar = useMutation({
    mutationFn: async () => pagarCxp(c.id, fecha, metodo, soporte ? await subirSoportePago(soporte) : null),
    onSuccess: () => {
      toast.success(`Pago a ${c.proveedor} registrado`);
      qc.invalidateQueries({ queryKey: ["cxp"] });
      onClose();
    },
    onError: (e) => toast.error("No se pudo registrar el pago", { description: mensajeError(e) }),
  });
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-w-sm">
        <DialogHeader>
          <DialogTitle className="text-base">Pagar {formatCOP(c.monto)} a {c.proveedor}</DialogTitle>
        </DialogHeader>
        <div className="space-y-3">
          <div className="space-y-1">
            <Label htmlFor="cxp-fecha" className="text-xs">Fecha del pago</Label>
            <Input id="cxp-fecha" type="date" value={fecha} onChange={(e) => setFecha(e.target.value)} />
          </div>
          <div className="space-y-1">
            <Label className="text-xs">Método</Label>
            <Select value={metodo} onValueChange={setMetodo}>
              <SelectTrigger><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="transferencia">Transferencia</SelectItem>
                <SelectItem value="efectivo">Efectivo</SelectItem>
                <SelectItem value="cheque">Cheque</SelectItem>
                <SelectItem value="otro">Otro</SelectItem>
              </SelectContent>
            </Select>
          </div>
          <label className="inline-flex cursor-pointer items-center gap-2 rounded-md border border-input px-3 py-2 text-sm hover:bg-muted/40">
            <FileUp className="h-4 w-4" />
            {soporte ? soporte.name : "Adjuntar soporte (opcional)"}
            <input type="file" accept="image/*,application/pdf" className="hidden" onChange={(e) => setSoporte(e.target.files?.[0] ?? null)} />
          </label>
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

function AnularDialog({ c, onClose }: { c: CuentaPorPagar; onClose: () => void }) {
  const qc = useQueryClient();
  const [motivo, setMotivo] = useState("");
  const anular = useMutation({
    mutationFn: () => anularCxp(c.id, motivo),
    onSuccess: () => {
      toast.success("Cuenta anulada");
      qc.invalidateQueries({ queryKey: ["cxp"] });
      onClose();
    },
    onError: (e) => toast.error("No se pudo anular", { description: mensajeError(e) }),
  });
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-w-sm">
        <DialogHeader>
          <DialogTitle className="text-base">Anular la cuenta de {formatCOP(c.monto)} de {c.proveedor}</DialogTitle>
        </DialogHeader>
        <Textarea rows={2} placeholder="Motivo (obligatorio): duplicada, nota crédito…" value={motivo} onChange={(e) => setMotivo(e.target.value)} />
        <DialogFooter>
          <Button variant="ghost" onClick={onClose}>Cancelar</Button>
          <Button variant="destructive" disabled={!motivo.trim() || anular.isPending} onClick={() => anular.mutate()}>Anular</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function NuevaDialog({ onClose }: { onClose: () => void }) {
  const qc = useQueryClient();
  const proveedores = useQuery({ queryKey: ["proveedores"], queryFn: listProveedores });
  const [prov, setProv] = useState("");
  const [origen, setOrigen] = useState<"vehiculo_apoyo" | "gasto">("gasto");
  const [factura, setFactura] = useState("");
  const [fecha, setFecha] = useState(hoyISO());
  const [monto, setMonto] = useState("");
  const [vence, setVence] = useState("");
  const [notas, setNotas] = useState("");
  const [categoria, setCategoria] = useState("");
  const [centro, setCentro] = useState("");
  const [empresa, setEmpresa] = useState(SIN_EMPRESA);
  const [archivo, setArchivo] = useState<File | null>(null);
  const esGasto = origen === "gasto";
  const sugerencias = useQuery({ queryKey: ["sugerencias-gasto"], queryFn: sugerenciasGasto, enabled: esGasto });
  const empresas = useQuery({ queryKey: ["empresas-emisoras"], queryFn: listEmpresasEmisoras, enabled: esGasto });
  const valor = Number(monto.replace(/\./g, "").replace(",", ".")) || 0;
  const crear = useMutation({
    mutationFn: async () =>
      esGasto
        ? registrarGasto({
            proveedorId: prov, categoria, centroCosto: centro, empresaId: empresa === SIN_EMPRESA ? null : empresa, factura, fecha,
            monto: valor, vencimiento: vence || null, facturaPath: archivo ? await subirFacturaGasto(archivo) : null, notas,
          })
        : crearCxp({ proveedorId: prov, origen, factura, fecha, monto: valor, vencimiento: vence || null, notas }),
    onSuccess: () => {
      toast.success(esGasto ? `Gasto de ${categoria} registrado` : "Cuenta por pagar registrada");
      qc.invalidateQueries({ queryKey: ["sugerencias-gasto"] });
      qc.invalidateQueries({ queryKey: ["cxp"] });
      onClose();
    },
    onError: (e) => toast.error("No se pudo registrar", { description: mensajeError(e) }),
  });
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle className="text-base">Nueva cuenta por pagar</DialogTitle>
        </DialogHeader>
        <p className="text-xs text-muted-foreground">
          Para gastos generales (servicios, internet, arriendo, oficina) y vehículos de apoyo. Las compras de insumos se registran solas al recibir el pedido.
        </p>
        <div className="grid grid-cols-2 gap-3">
          <div className="col-span-2 space-y-1">
            <Label className="text-xs">Proveedor</Label>
            <Select value={prov} onValueChange={setProv}>
              <SelectTrigger><SelectValue placeholder="Elegir" /></SelectTrigger>
              <SelectContent>{(proveedores.data ?? []).filter((p) => p.activo).map((p) => <SelectItem key={p.id} value={p.id}>{p.nombre}</SelectItem>)}</SelectContent>
            </Select>
          </div>
          <div className="space-y-1">
            <Label className="text-xs">Tipo</Label>
            <Select value={origen} onValueChange={(v) => setOrigen(v as typeof origen)}>
              <SelectTrigger><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="gasto">Gasto general</SelectItem>
                <SelectItem value="vehiculo_apoyo">Vehículo de apoyo</SelectItem>
              </SelectContent>
            </Select>
          </div>
          <div className="space-y-1">
            <Label htmlFor="nc-fac" className="text-xs">Factura</Label>
            <Input id="nc-fac" value={factura} onChange={(e) => setFactura(e.target.value)} />
          </div>
          <div className="space-y-1">
            <Label htmlFor="nc-fecha" className="text-xs">Fecha</Label>
            <Input id="nc-fecha" type="date" value={fecha} onChange={(e) => setFecha(e.target.value)} />
          </div>
          <div className="space-y-1">
            <Label htmlFor="nc-monto" className="text-xs">Monto</Label>
            <Input id="nc-monto" inputMode="numeric" value={monto} onChange={(e) => setMonto(e.target.value)} />
          </div>
          <div className="col-span-2 space-y-1">
            <Label htmlFor="nc-vence" className="text-xs">Vence (vacío: según el crédito del proveedor)</Label>
            <Input id="nc-vence" type="date" value={vence} onChange={(e) => setVence(e.target.value)} />
          </div>
          {esGasto && (
            <>
              <div className="space-y-1">
                <Label htmlFor="nc-cat" className="text-xs">Categoría</Label>
                <Input id="nc-cat" list="nc-cats" value={categoria} onChange={(e) => setCategoria(e.target.value)} placeholder="Servicios públicos…" />
                <datalist id="nc-cats">{(sugerencias.data?.categorias ?? []).map((x) => <option key={x} value={x} />)}</datalist>
              </div>
              <div className="space-y-1">
                <Label htmlFor="nc-centro" className="text-xs">Centro de costo</Label>
                <Input id="nc-centro" list="nc-centros" value={centro} onChange={(e) => setCentro(e.target.value)} placeholder="Administración…" />
                <datalist id="nc-centros">{(sugerencias.data?.centros ?? []).map((x) => <option key={x} value={x} />)}</datalist>
              </div>
              <div className="col-span-2 space-y-1">
                <Label className="text-xs">Empresa que paga</Label>
                <Select value={empresa} onValueChange={setEmpresa}>
                  <SelectTrigger><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value={SIN_EMPRESA}>Sin asignar</SelectItem>
                    {(empresas.data ?? []).map((e) => <SelectItem key={e.id} value={e.id}>{e.nombre}</SelectItem>)}
                  </SelectContent>
                </Select>
              </div>
              <label className="col-span-2 inline-flex cursor-pointer items-center gap-2 rounded-md border border-input px-3 py-2 text-sm hover:bg-muted/40">
                <FileUp className="h-4 w-4" />
                {archivo ? archivo.name : "Adjuntar factura: foto, PDF o XML (opcional)"}
                <input type="file" accept="image/*,application/pdf,.xml,text/xml,application/xml" className="hidden" onChange={(e) => setArchivo(e.target.files?.[0] ?? null)} />
              </label>
            </>
          )}
          <Textarea className="col-span-2" rows={2} placeholder="Notas" value={notas} onChange={(e) => setNotas(e.target.value)} />
        </div>
        <DialogFooter>
          <Button variant="ghost" onClick={onClose}>Cancelar</Button>
          <Button disabled={!prov || !(valor > 0) || (esGasto && !categoria.trim()) || crear.isPending} onClick={() => crear.mutate()}>Registrar</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/** F2.2.7 · lo que se le debe a cada proveedor y cuándo vence. */
export default function CuentasPorPagarPage() {
  const can = useCan();
  const puedePagar = can(["admin", "finanzas"]);
  const puedeCrear = can(["admin", "finanzas", "compras"]);
  const [cerradas, setCerradas] = useState(false);
  const [pagando, setPagando] = useState<CuentaPorPagar | null>(null);
  const [anulando, setAnulando] = useState<CuentaPorPagar | null>(null);
  const [nueva, setNueva] = useState(false);
  const { data = [], isLoading, error, refetch } = useQuery({ queryKey: ["cxp", cerradas], queryFn: () => listarCxp(cerradas) });

  const pendientes = data.filter((c) => c.estado === "pendiente");
  const vencidas = pendientes.filter((c) => c.dias_para_vencer < 0);
  const semana = pendientes.filter((c) => c.dias_para_vencer >= 0 && c.dias_para_vencer <= 7);
  const suma = (l: CuentaPorPagar[]) => l.reduce((s, c) => s + c.monto, 0);

  return (
    <div className="space-y-6">
      <PageHeader
        kicker="Finanzas"
        title="Cuentas por pagar"
        description="Lo que se le debe a cada proveedor y cuándo vence."
        actions={puedeCrear ? <Button size="sm" onClick={() => setNueva(true)}><Plus className="mr-1 h-4 w-4" />Nueva</Button> : undefined}
      />
      <KPIFila>
        <KPI kicker="Por pagar" value={formatCOP(suma(pendientes))} />
        <KPI kicker={`Vencidas (${vencidas.length})`} value={formatCOP(suma(vencidas))} tone={vencidas.length ? "destructive" : "neutral"} />
        <KPI kicker={`Vencen en 7 días (${semana.length})`} value={formatCOP(suma(semana))} />
      </KPIFila>
      <Tabs defaultValue="lista">
        <TabsList className={PESTANAS.lista}>
          <TabsTrigger value="lista" className={PESTANAS.pestana}>Lista</TabsTrigger>
          <TabsTrigger value="agenda" className={PESTANAS.pestana}>Programación de pagos</TabsTrigger>
        </TabsList>
        <TabsContent value="agenda" className="mt-5">
          {error ? (
            <EstadoError titulo="No se pudieron cargar las cuentas" error={error} onRetry={() => refetch()} />
          ) : (
            <AgendaPagos cuentas={pendientes} hoy={hoyISO()} puedePagar={puedePagar} onPagar={setPagando} />
          )}
        </TabsContent>
        <TabsContent value="lista" className="mt-5 space-y-4">
      <div className="flex items-center gap-2">
        <Switch id="cxp-cerradas" checked={cerradas} onCheckedChange={setCerradas} />
        <Label htmlFor="cxp-cerradas" className="text-[13px] font-normal text-muted-foreground">Ver también pagadas y anuladas</Label>
      </div>
      {error ? (
        <EstadoError titulo="No se pudieron cargar las cuentas" error={error} onRetry={() => refetch()} />
      ) : isLoading ? (
        <p className="py-10 text-center text-sm text-muted-foreground">Cargando…</p>
      ) : data.length === 0 ? (
        <p className="border-y border-border py-12 text-center text-sm text-muted-foreground">No hay cuentas por pagar pendientes.</p>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-border text-left text-[12px] text-muted-foreground">
                <th className="h-9 px-2 font-medium">Proveedor</th>
                <th className="h-9 px-2 font-medium">Concepto</th>
                <th className="h-9 px-2 font-medium">Vence</th>
                <th className="h-9 px-2 text-right font-medium">Monto</th>
                <th className="h-9 px-2" />
              </tr>
            </thead>
            <tbody className="divide-y divide-border border-b border-border">
              {data.map((c) => (
                <tr key={c.id} className={cn(c.estado !== "pendiente" && "opacity-60")}>
                  <td className="px-2 py-2.5">
                    <span className="font-medium">{c.proveedor}</span>
                    {c.nit && <span className="block text-[12px] text-muted-foreground">NIT {c.nit}</span>}
                  </td>
                  <td className="px-2 py-2.5">
                    {c.origen === "gasto" && c.categoria ? `Gasto · ${c.categoria}` : ORIGEN_CXP[c.origen]}
                    <span className="block text-[12px] text-muted-foreground">
                      {[c.centro_costo, c.empresa].filter(Boolean).join(" · ")}
                    </span>
                    <span className="block text-[12px] text-muted-foreground">
                      {[c.numero_factura && `Factura ${c.numero_factura}`, c.pedido, c.evento, formatFecha(c.fecha_factura)].filter(Boolean).join(" · ")}
                    </span>
                    {c.factura_path && (
                      <Button size="sm" variant="link" className="h-auto p-0 text-xs" onClick={() => abrirArchivo(c.factura_path!)}><FileText className="mr-1 h-3 w-3" />Factura</Button>
                    )}
                  </td>
                  <td className="px-2 py-2.5">
                    {c.estado === "pendiente" ? (
                      <>
                        {formatFecha(c.vencimiento)}
                        <span className={cn("block text-xs", c.dias_para_vencer < 0 ? "text-destructive" : c.dias_para_vencer <= 7 ? "text-warning" : "text-muted-foreground")}>
                          {c.dias_para_vencer < 0 ? `vencida hace ${-c.dias_para_vencer} días` : c.dias_para_vencer === 0 ? "vence hoy" : `en ${c.dias_para_vencer} días`}
                        </span>
                      </>
                    ) : (
                      <EstadoPunto tono={c.estado === "pagada" ? "primary" : "muted"}>{c.estado === "pagada" ? `Pagada ${c.pagado_at ? formatFecha(c.pagado_at) : ""}` : "Anulada"}</EstadoPunto>
                    )}
                    {c.soporte_path && (
                      <Button size="sm" variant="link" className="block h-auto p-0 text-xs" onClick={() => abrirArchivo(c.soporte_path!)}>Soporte</Button>
                    )}
                  </td>
                  <td className="px-2 py-2.5 text-right font-medium tabular-nums">{formatCOP(c.monto)}</td>
                  <td className="px-2 py-2.5 text-right">
                    {puedePagar && c.estado === "pendiente" && (
                      <div className="flex justify-end gap-1">
                        <Button size="sm" variant="ghost" onClick={() => setAnulando(c)}>Anular</Button>
                        <Button size="sm" onClick={() => setPagando(c)}>Pagar</Button>
                      </div>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
        </TabsContent>
      </Tabs>
      {pagando && <PagarDialog c={pagando} onClose={() => setPagando(null)} />}
      {anulando && <AnularDialog c={anulando} onClose={() => setAnulando(null)} />}
      {nueva && <NuevaDialog onClose={() => setNueva(false)} />}
    </div>
  );
}

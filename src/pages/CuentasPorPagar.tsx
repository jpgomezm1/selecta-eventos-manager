import { useState } from "react";
import { CampoFecha } from "@/components/Forms/CampoFecha";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { FileText, FileUp, Plus } from "lucide-react";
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
  registrarGasto,
  subirFacturaGasto,
  sugerenciasGasto,
  type CuentaPorPagar,
} from "@/integrations/supabase/apiCuentasPorPagar";
import { listEmpresasEmisoras } from "@/integrations/supabase/apiCartera";
import { AgendaPagos } from "@/components/CuentasPorPagar/AgendaPagos";
import PagoProveedorDialog from "@/components/CuentasPorPagar/PagoProveedorDialog";
import MovimientosCxpDialog from "@/components/CuentasPorPagar/MovimientosCxpDialog";
import RetencionesPracticadas from "@/components/CuentasPorPagar/RetencionesPracticadas";
import CajaMenorPanel from "@/components/CuentasPorPagar/CajaMenorPanel";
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
  // QA2 #38 · el botón ya no queda apagado sin explicar qué falta.
  const faltan = [!prov && "proveedor", !(valor > 0) && "monto", esGasto && !categoria.trim() && "categoría"].filter(Boolean) as string[];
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
            <CampoFecha id="nc-fecha" value={fecha} onChange={(v) => setFecha(v)} />
          </div>
          <div className="space-y-1">
            <Label htmlFor="nc-monto" className="text-xs">Monto</Label>
            <Input id="nc-monto" inputMode="numeric" value={monto} onChange={(e) => setMonto(e.target.value)} />
          </div>
          <div className="col-span-2 space-y-1">
            <Label htmlFor="nc-vence" className="text-xs">Vence (vacío: según el crédito del proveedor)</Label>
            <CampoFecha id="nc-vence" value={vence} onChange={(v) => setVence(v)} />
          </div>
          {esGasto && (
            <>
              <div className="space-y-1">
                <Label htmlFor="nc-cat" className="text-xs">Categoría *</Label>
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
          {faltan.length > 0 && <p className="mr-auto self-center text-[12.5px] text-muted-foreground">Falta: {faltan.join(", ")}</p>}
          <Button disabled={faltan.length > 0 || crear.isPending} onClick={() => crear.mutate()}>Registrar</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/** F2.2.7 · lo que se le debe a cada proveedor y cuándo vence. */
export default function CuentasPorPagarPage() {
  const can = useCan();
  const puedePagar = can(["admin", "finanzas"]);
  const veCaja = can(["admin", "finanzas", "compras"]);
  const puedeCrear = can(["admin", "finanzas", "compras"]);
  const [cerradas, setCerradas] = useState(false);
  const [pagando, setPagando] = useState<CuentaPorPagar | null>(null);
  const [anulando, setAnulando] = useState<CuentaPorPagar | null>(null);
  const [viendo, setViendo] = useState<CuentaPorPagar | null>(null);
  const [nueva, setNueva] = useState(false);
  const { data = [], isLoading, error, refetch } = useQuery({ queryKey: ["cxp", cerradas], queryFn: () => listarCxp(cerradas) });

  // QA2 #38 · buscador: proveedor, NIT, factura, concepto o notas.
  const [busca, setBusca] = useState("");
  const normal = (t: string) => t.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
  const q = normal(busca.trim());
  const filtradas = q
    ? data.filter((c) =>
        normal([c.proveedor, c.nit, c.numero_factura, c.categoria, c.notas, ORIGEN_CXP[c.origen]].filter(Boolean).join(" ")).includes(q)
      )
    : data;
  const pendientes = data.filter((c) => c.estado === "pendiente");
  const vencidas = pendientes.filter((c) => c.dias_para_vencer < 0);
  const semana = pendientes.filter((c) => c.dias_para_vencer >= 0 && c.dias_para_vencer <= 7);
  const suma = (l: CuentaPorPagar[]) => l.reduce((s, c) => s + c.saldo, 0);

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
          {puedePagar && <TabsTrigger value="retenciones" className={PESTANAS.pestana}>Retenciones practicadas</TabsTrigger>}
          {veCaja && <TabsTrigger value="caja" className={PESTANAS.pestana}>Caja menor</TabsTrigger>}
        </TabsList>
        <TabsContent value="agenda" className="mt-5">
          {error ? (
            <EstadoError titulo="No se pudieron cargar las cuentas" error={error} onRetry={() => refetch()} />
          ) : (
            <AgendaPagos cuentas={pendientes.map((c) => ({ ...c, monto: c.saldo }))} hoy={hoyISO()} puedePagar={puedePagar} onPagar={setPagando} />
          )}
        </TabsContent>
        {puedePagar && (
          <TabsContent value="retenciones" className="mt-5">
            <RetencionesPracticadas />
          </TabsContent>
        )}
        {veCaja && (
          <TabsContent value="caja" className="mt-5">
            <CajaMenorPanel />
          </TabsContent>
        )}
        <TabsContent value="lista" className="mt-5 space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <Input
          type="search"
          aria-label="Buscar cuentas por pagar"
          placeholder="Buscar proveedor, NIT, factura…"
          value={busca}
          onChange={(e) => setBusca(e.target.value)}
          className="h-9 max-w-xs"
        />
        {q && <span className="text-[12.5px] text-muted-foreground">{filtradas.length} de {data.length}</span>}
        <span className="flex-1" />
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
              {filtradas.map((c) => (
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
                  <td className="px-2 py-2.5 text-right font-medium tabular-nums">
                    {formatCOP(c.estado === "pendiente" ? c.saldo : c.monto)}
                    {c.estado === "pendiente" && c.saldo < c.monto - 0.5 && (
                      <span className="block text-[12px] font-normal text-muted-foreground">falta, de {formatCOP(c.monto)}</span>
                    )}
                    {(c.pagado > 0 || c.retenido > 0 || c.nota_credito > 0) && (
                      <Button size="sm" variant="link" className="h-auto p-0 text-xs" onClick={() => setViendo(c)}>Ver pagos</Button>
                    )}
                  </td>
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
      {pagando && (
        <PagoProveedorDialog proveedorId={pagando.proveedor_id} proveedor={pagando.proveedor} cxpInicial={pagando.id} onClose={() => setPagando(null)} />
      )}
      {viendo && <MovimientosCxpDialog c={viendo} puedeDeshacer={puedePagar} onClose={() => setViendo(null)} />}
      {anulando && <AnularDialog c={anulando} onClose={() => setAnulando(null)} />}
      {nueva && <NuevaDialog onClose={() => setNueva(false)} />}
    </div>
  );
}

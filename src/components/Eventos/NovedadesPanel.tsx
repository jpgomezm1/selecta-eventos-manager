import { Link, useSearchParams } from "react-router-dom";
import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { AlertTriangle, Camera, Loader2, MoreHorizontal, Receipt, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import {
  CAUSA_COMPRA,
  CAUSA_INCIDENTE,
  listComprasEmergencia,
  listIncidentes,
  marcarReembolso,
  registrarCompraEmergencia,
  registrarIncidente,
  subirFotoEvento,
  urlFotoEvento,
  type CausaCompra,
  type CausaIncidente,
  type Gravedad,
} from "@/integrations/supabase/apiNovedades";
import { comprimirFoto } from "@/integrations/supabase/apiConteos";
import { useCan } from "@/hooks/useCan";
import { useAuth } from "@/hooks/useAuth";
import { mensajeError } from "@/lib/errores";
import { formatCOP } from "@/lib/formato";
import { cn } from "@/lib/utils";

function FotoInput({ id, foto, onFoto, etiqueta }: { id: string; foto: string | null; onFoto: (f: string | null) => void; etiqueta: string }) {
  return (
    <div className="flex items-center gap-2">
      <Label htmlFor={id} className="inline-flex cursor-pointer items-center gap-2 rounded-md border border-input px-3 py-2 text-sm">
        <Camera className="h-4 w-4" />
        {foto ? "Cambiar foto" : etiqueta}
      </Label>
      <input
        id={id}
        type="file"
        accept="image/*"
        capture="environment"
        className="sr-only"
        onChange={async (e) => {
          const f = e.target.files?.[0];
          if (!f) return;
          try {
            onFoto(await comprimirFoto(f));
          } catch {
            toast.error("No se pudo leer la foto");
          }
        }}
      />
      {foto && (
        <>
          <img src={foto} alt="Foto adjunta" className="h-12 w-12 rounded object-cover" />
          <Button variant="ghost" size="icon" aria-label="Quitar foto" onClick={() => onFoto(null)}><X className="h-4 w-4" /></Button>
        </>
      )}
    </div>
  );
}

async function abrirFoto(ruta: string) {
  const url = await urlFotoEvento(ruta);
  if (url) window.open(url, "_blank", "noopener");
  else toast.error("No se pudo abrir la foto");
}

/**
 * Compras de emergencia (F1.4.5) e incidentes (F1.4.6) del evento, para el
 * celular del encargado. Necesita señal (sube la foto y registra al momento).
 */
export default function NovedadesPanel({ eventoId, encargadoId }: { eventoId: string; encargadoId?: string | null }) {
  const qc = useQueryClient();
  const can = useCan();
  const { user } = useAuth();
  const puede = can(["admin", "comercial", "logistica"]) || (!!encargadoId && encargadoId === user?.id);
  const esFinanzas = can(["admin", "finanzas"]);

  const [params] = useSearchParams();
  const [form, setForm] = useState<null | "compra" | "incidente">(() => (params.get("nuevo") === "compra" ? "compra" : null));
  // compra
  const [desc, setDesc] = useState("");
  const [monto, setMonto] = useState("");
  const [proveedor, setProveedor] = useState("");
  const [causa, setCausa] = useState<CausaCompra>("error_despacho");
  const [pagadoPor, setPagadoPor] = useState("");
  const [pagoEmpresa, setPagoEmpresa] = useState(false);
  // incidente
  const [incDesc, setIncDesc] = useState("");
  const [incCausa, setIncCausa] = useState<CausaIncidente>("otro");
  const [responsable, setResponsable] = useState("");
  const [gravedad, setGravedad] = useState<Gravedad>("media");
  const [foto, setFoto] = useState<string | null>(null);

  const compras = useQuery({ queryKey: ["compras-emergencia", eventoId], queryFn: () => listComprasEmergencia(eventoId) });
  const incidentes = useQuery({ queryKey: ["incidentes", eventoId], queryFn: () => listIncidentes(eventoId) });

  const cerrar = () => {
    setForm(null);
    setDesc(""); setMonto(""); setProveedor(""); setCausa("error_despacho"); setPagadoPor(""); setPagoEmpresa(false);
    setIncDesc(""); setIncCausa("otro"); setResponsable(""); setGravedad("media");
    setFoto(null);
  };

  const guardarCompra = useMutation({
    mutationFn: async () => {
      const fotoPath = foto ? await subirFotoEvento(eventoId, foto) : null;
      await registrarCompraEmergencia({ eventoId, descripcion: desc, monto: Number(monto), causa, pagadoPor, pagoEmpresa, proveedor, fotoPath });
    },
    onSuccess: () => {
      ["compras-emergencia", "cargos-adicionales", "reporte-facturacion"].forEach((k) => qc.invalidateQueries({ queryKey: [k, eventoId] }));
      toast.success(causa === "pedido_cliente" ? "Compra registrada y cargada al cliente como consumo (Finanzas lo confirma)" : pagoEmpresa ? "Compra registrada como costo del evento" : "Compra registrada: finanzas tiene el reembolso pendiente");
      cerrar();
    },
    onError: (e) => toast.error("No se pudo registrar la compra", { description: mensajeError(e) }),
  });

  const guardarIncidente = useMutation({
    mutationFn: async () => {
      const fotoPath = foto ? await subirFotoEvento(eventoId, foto) : null;
      await registrarIncidente({ eventoId, descripcion: incDesc, causa: incCausa, responsable, gravedad, fotoPath });
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["incidentes", eventoId] });
      toast.success(gravedad === "alta" ? "Incidente registrado: se avisó al comercial y a administración" : "Incidente registrado");
      cerrar();
    },
    onError: (e) => toast.error("No se pudo registrar el incidente", { description: mensajeError(e) }),
  });

  const reembolsar = useMutation({
    mutationFn: (id: string) => marcarReembolso(id),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["compras-emergencia", eventoId] });
      toast.success("Reembolso marcado como pagado");
    },
    onError: (e) => toast.error("No se pudo marcar", { description: mensajeError(e) }),
  });

  const listaC = compras.data ?? [];
  const listaI = incidentes.data ?? [];

  return (
    <section className="space-y-5">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h2 className="text-[15px] font-semibold text-foreground">Compras e incidentes</h2>
          <p className="text-[13px] text-muted-foreground">
            Lo que hubo que comprar sobre la marcha y lo que salió mal, con foto. Al terminar, el acta de cierre.
          </p>
        </div>
        {puede && !form && (
          <div className="flex shrink-0 items-center gap-2">
            <Button size="sm" variant="outline" onClick={() => setForm("compra")}><Receipt className="mr-1.5 h-4 w-4" />Compra</Button>
            <Button size="sm" variant="outline" onClick={() => setForm("incidente")}><AlertTriangle className="mr-1.5 h-4 w-4" />Incidente</Button>
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button variant="ghost" size="sm" className="h-9 w-9 p-0" aria-label="Más acciones">
                  <MoreHorizontal className="h-4 w-4" />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end">
                <DropdownMenuItem asChild>
                  <Link to={`/acta/${eventoId}`}>Reporte del encargado</Link>
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          </div>
        )}
      </div>

      {form === "compra" && (
        <div className="space-y-3 rounded-lg border border-border p-4">
          <div className="flex items-center justify-between">
            <span className="text-[14px] font-semibold text-foreground">Gasto en el sitio</span>
            <Button variant="ghost" size="icon" aria-label="Cerrar" onClick={cerrar}><X className="h-4 w-4" /></Button>
          </div>
          <div className="space-y-1">
            <Label htmlFor="ce-desc" className="text-xs">¿Qué se compró? *</Label>
            <Input id="ce-desc" className="h-11" value={desc} onChange={(e) => setDesc(e.target.value)} placeholder="Ej: 10 bolsas de hielo" />
          </div>
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
            <div className="space-y-1">
              <Label htmlFor="ce-monto" className="text-xs">Monto *</Label>
              <Input id="ce-monto" inputMode="numeric" className="h-11" value={monto} onChange={(e) => setMonto(e.target.value.replace(/\D/g, ""))} />
            </div>
            <div className="space-y-1">
              <Label htmlFor="ce-prov" className="text-xs">Dónde se compró</Label>
              <Input id="ce-prov" className="h-11" value={proveedor} onChange={(e) => setProveedor(e.target.value)} />
            </div>
          </div>
          <div className="space-y-1">
            <Label htmlFor="ce-causa" className="text-xs">Causa *</Label>
            <Select value={causa} onValueChange={(v) => setCausa(v as CausaCompra)}>
              <SelectTrigger id="ce-causa" className="h-11"><SelectValue /></SelectTrigger>
              <SelectContent>
                {Object.entries(CAUSA_COMPRA).map(([k, l]) => <SelectItem key={k} value={k}>{l}</SelectItem>)}
              </SelectContent>
            </Select>
          </div>
          <div className="space-y-1">
            <Label htmlFor="ce-pago" className="text-xs">¿Quién pagó? *</Label>
            <Input id="ce-pago" className="h-11" value={pagadoPor} onChange={(e) => setPagadoPor(e.target.value)} placeholder="Nombre" />
          </div>
          <label className="flex items-start gap-2 text-sm">
            <Checkbox checked={pagoEmpresa} onCheckedChange={(v) => setPagoEmpresa(v === true)} className="mt-0.5" />
            <span>Se pagó con dinero de Selecta (no hay que reembolsarle a nadie).</span>
          </label>
          <FotoInput id="ce-foto" foto={foto} onFoto={setFoto} etiqueta="Foto de la factura" />
          <div className="flex justify-end">
            <Button className="h-11" disabled={!desc.trim() || !monto || !pagadoPor.trim() || guardarCompra.isPending} onClick={() => guardarCompra.mutate()}>
              {guardarCompra.isPending && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
              Registrar {monto ? formatCOP(Number(monto)) : ""}
            </Button>
          </div>
        </div>
      )}

      {form === "incidente" && (
        <div className="space-y-3 rounded-lg border border-border p-4">
          <div className="flex items-center justify-between">
            <span className="text-[14px] font-semibold text-foreground">Incidente</span>
            <Button variant="ghost" size="icon" aria-label="Cerrar" onClick={cerrar}><X className="h-4 w-4" /></Button>
          </div>
          <div className="space-y-1">
            <Label htmlFor="in-desc" className="text-xs">¿Qué pasó? *</Label>
            <Textarea id="in-desc" rows={3} value={incDesc} onChange={(e) => setIncDesc(e.target.value)} />
          </div>
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
            <div className="space-y-1">
              <Label htmlFor="in-causa" className="text-xs">Causa</Label>
              <Select value={incCausa} onValueChange={(v) => setIncCausa(v as CausaIncidente)}>
                <SelectTrigger id="in-causa" className="h-11"><SelectValue /></SelectTrigger>
                <SelectContent>
                  {Object.entries(CAUSA_INCIDENTE).map(([k, l]) => <SelectItem key={k} value={k}>{l}</SelectItem>)}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1">
              <Label htmlFor="in-resp" className="text-xs">Responsable</Label>
              <Input id="in-resp" className="h-11" value={responsable} onChange={(e) => setResponsable(e.target.value)} />
            </div>
            <div className="space-y-1">
              <Label htmlFor="in-grav" className="text-xs">Gravedad</Label>
              <Select value={gravedad} onValueChange={(v) => setGravedad(v as Gravedad)}>
                <SelectTrigger id="in-grav" className="h-11"><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="baja">Baja</SelectItem>
                  <SelectItem value="media">Media</SelectItem>
                  <SelectItem value="alta">Alta (avisa ya)</SelectItem>
                </SelectContent>
              </Select>
            </div>
          </div>
          <FotoInput id="in-foto" foto={foto} onFoto={setFoto} etiqueta="Tomar foto" />
          <div className="flex justify-end">
            <Button className="h-11" disabled={!incDesc.trim() || guardarIncidente.isPending} onClick={() => guardarIncidente.mutate()}>
              {guardarIncidente.isPending && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
              Registrar incidente
            </Button>
          </div>
        </div>
      )}

      {listaC.length === 0 && listaI.length === 0 && !form && (
        <p className="py-4 text-[13px] text-muted-foreground">Sin compras de emergencia ni incidentes.</p>
      )}

      {listaC.length > 0 && (
        <div className="space-y-1">
          <h3 className="text-[13px] font-medium text-muted-foreground">Compras de emergencia</h3>
          <div className="divide-y divide-border border-y border-border">
            {listaC.map((c) => (
              <div key={c.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 py-2.5 text-[13px]">
                <div className="min-w-0 flex-1">
                  <p className="text-[14px] font-medium text-foreground">{c.descripcion}</p>
                  <p className="text-[12px] text-muted-foreground">
                    {CAUSA_COMPRA[c.causa].replace(" (se le cobra)", "")} · pagó {c.pagado_por}
                    {c.proveedor ? ` · ${c.proveedor}` : ""}
                  </p>
                </div>
                {c.foto_path && <Button variant="link" size="sm" className="h-auto p-0 text-[13px]" onClick={() => abrirFoto(c.foto_path!)}>Ver factura</Button>}
                <span className="font-medium tabular-nums text-foreground">{formatCOP(c.monto)}</span>
                {c.reembolso_estado === "pendiente" && (
                  esFinanzas ? (
                    <Button size="sm" variant="outline" disabled={reembolsar.isPending} onClick={() => reembolsar.mutate(c.id)}>Marcar reembolsado</Button>
                  ) : (
                    <span className="text-[12.5px] text-warning">Reembolso pendiente</span>
                  )
                )}
                {c.reembolso_estado === "pagado" && <span className="text-[12.5px] text-muted-foreground">Reembolsado</span>}
              </div>
            ))}
          </div>
        </div>
      )}

      {listaI.length > 0 && (
        <div className="space-y-1">
          <h3 className="text-[13px] font-medium text-muted-foreground">Incidentes</h3>
          <div className="divide-y divide-border border-y border-border">
            {listaI.map((i) => (
              <div key={i.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 py-2.5 text-[13px]">
                <div className="min-w-0 flex-1">
                  <p className="text-[14px] font-medium text-foreground">{i.descripcion}</p>
                  <p className="text-[12px] text-muted-foreground">
                    {CAUSA_INCIDENTE[i.causa]}{i.responsable ? ` · responsable: ${i.responsable}` : ""} ·{" "}
                    {new Date(i.created_at).toLocaleString("es-CO", { day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit" })}
                  </p>
                </div>
                {i.foto_path && <Button variant="link" size="sm" className="h-auto p-0 text-[13px]" onClick={() => abrirFoto(i.foto_path!)}>Ver foto</Button>}
                <span
                  className={cn(
                    "inline-flex items-center gap-1.5 text-[12.5px] capitalize text-muted-foreground",
                    i.gravedad === "alta" && "text-destructive",
                  )}
                >
                  <span
                    className={cn(
                      "h-1.5 w-1.5 rounded-full bg-muted-foreground/50",
                      i.gravedad === "media" && "bg-warning",
                      i.gravedad === "alta" && "bg-destructive",
                    )}
                    aria-hidden
                  />
                  {i.gravedad}
                </span>
              </div>
            ))}
          </div>
        </div>
      )}
    </section>
  );
}

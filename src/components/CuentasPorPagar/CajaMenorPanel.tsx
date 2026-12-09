import { useState } from "react";
import { CampoFecha } from "@/components/Forms/CampoFecha";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { FileUp, Plus } from "lucide-react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { EstadoError } from "@/components/EstadoError";
import {
  anularMovimientoCaja,
  arqueoCaja,
  crearCaja,
  eventosParaGasto,
  gastoCaja,
  listarCajas,
  movimientosCaja,
  recargarCaja,
  subirFacturaGasto,
  type CajaMenor,
} from "@/integrations/supabase/apiCuentasPorPagar";
import { listEmpresasEmisoras } from "@/integrations/supabase/apiCartera";
import { CATEGORIAS_COMPRA } from "@/integrations/supabase/apiFacturasCompra";
import { listProveedores } from "@/integrations/supabase/apiProveedores";
import { useCan } from "@/hooks/useCan";
import { mensajeError } from "@/lib/errores";
import { formatCOP, formatFecha } from "@/lib/formato";
import { cn } from "@/lib/utils";

const SELECT = "h-10 w-full rounded-md border border-input bg-background px-2 text-sm";
const num = (s: string) => Number(String(s).replace(/\./g, "").replace(",", ".")) || 0;
const hoyISO = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
};
const TIPO = { recarga: "Recarga", gasto: "Gasto", ajuste: "Ajuste de arqueo" } as const;

type Accion = null | { tipo: "crear" } | { tipo: "gasto" | "recarga" | "arqueo"; caja: CajaMenor };

/**
 * Caja menor (B2): el efectivo para compras pequeñas y emergencias. Se recarga desde el banco, cada gasto
 * sale de ella (y entra al costo del evento si es de uno) y el arqueo deja el faltante o sobrante.
 */
export default function CajaMenorPanel() {
  const qc = useQueryClient();
  const can = useCan();
  const gestiona = can(["admin", "finanzas"]);
  const gasta = can(["admin", "finanzas", "compras"]);
  const [accion, setAccion] = useState<Accion>(null);
  const [abierta, setAbierta] = useState<string | null>(null);
  const [anulando, setAnulando] = useState<{ id: string; texto: string } | null>(null);
  const cajas = useQuery({ queryKey: ["cajas-menores"], queryFn: listarCajas });
  const caja = (cajas.data ?? []).find((k) => k.id === (abierta ?? cajas.data?.[0]?.id));
  const movs = useQuery({ queryKey: ["caja-movimientos", caja?.id], queryFn: () => movimientosCaja(caja!.id), enabled: Boolean(caja) });

  const refrescar = () => {
    qc.invalidateQueries({ queryKey: ["cajas-menores"] });
    qc.invalidateQueries({ queryKey: ["caja-movimientos"] });
    qc.invalidateQueries({ queryKey: ["cxp"] });
  };
  const anular = useMutation({
    mutationFn: ({ id, motivo }: { id: string; motivo: string }) => anularMovimientoCaja(id, motivo),
    onSuccess: () => {
      toast.success("Movimiento anulado");
      refrescar();
    },
    onError: (e) => toast.error("No se pudo anular", { description: mensajeError(e) }),
  });

  if (cajas.error) return <EstadoError titulo="No se pudieron cargar las cajas" error={cajas.error} onRetry={() => cajas.refetch()} />;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="max-w-2xl text-sm text-muted-foreground">
          El efectivo para compras pequeñas y emergencias. Cada gasto queda en los gastos por categoría (y en el costo del evento si es de uno); no lo busca la conciliación del banco.
        </p>
        {gestiona && (
          <Button size="sm" variant="outline" onClick={() => setAccion({ tipo: "crear" })}>
            <Plus className="mr-1 h-4 w-4" /> Nueva caja
          </Button>
        )}
      </div>

      {cajas.isLoading ? (
        <p className="py-6 text-center text-sm text-muted-foreground">Cargando…</p>
      ) : (cajas.data ?? []).length === 0 ? (
        <p className="border-y border-border py-10 text-center text-sm text-muted-foreground">
          Todavía no hay cajas menores.{gestiona ? " Crea la primera con su fondo." : ""}
        </p>
      ) : (
        <>
          <div className="flex flex-wrap gap-2">
            {(cajas.data ?? []).map((k) => (
              <button
                key={k.id}
                onClick={() => setAbierta(k.id)}
                className={cn(
                  "rounded-md border px-3 py-2 text-left text-sm",
                  k.id === caja?.id ? "border-primary bg-primary/5" : "border-border hover:bg-muted/40"
                )}
              >
                <span className="block font-medium">{k.nombre}</span>
                <span className="block text-[12px] tabular-nums text-muted-foreground">
                  {formatCOP(k.saldo)} de {formatCOP(k.fondo)}
                  {k.responsable ? ` · ${k.responsable}` : ""}
                </span>
              </button>
            ))}
          </div>

          {caja && (
            <div className="space-y-3">
              <div className="flex flex-wrap items-center gap-2">
                <p className="mr-auto text-sm">
                  Hay <strong className="tabular-nums">{formatCOP(caja.saldo)}</strong>
                  {caja.fondo > caja.saldo && <> · por reponer <strong className="tabular-nums">{formatCOP(caja.fondo - caja.saldo)}</strong></>}
                  <span className="text-muted-foreground"> · último arqueo {caja.ultimo_arqueo ? formatFecha(caja.ultimo_arqueo) : "nunca"}</span>
                </p>
                {gasta && <Button size="sm" onClick={() => setAccion({ tipo: "gasto", caja })}>Registrar gasto</Button>}
                {gestiona && <Button size="sm" variant="outline" onClick={() => setAccion({ tipo: "recarga", caja })}>Recargar</Button>}
                {gestiona && <Button size="sm" variant="outline" onClick={() => setAccion({ tipo: "arqueo", caja })}>Arqueo</Button>}
              </div>
              <div className="rounded-md border border-border">
                {movs.isLoading ? (
                  <p className="px-4 py-6 text-center text-sm text-muted-foreground">Cargando…</p>
                ) : (movs.data ?? []).length === 0 ? (
                  <p className="px-4 py-6 text-center text-sm text-muted-foreground">Sin movimientos todavía.</p>
                ) : (
                  <ul className="divide-y divide-border">
                    {(movs.data ?? []).map((m) => (
                      <li key={m.id} className={cn("flex flex-wrap items-baseline gap-x-3 gap-y-1 px-4 py-2.5 text-sm", m.anulado && "opacity-50")}>
                        <span className="w-20 tabular-nums text-muted-foreground">{formatFecha(m.fecha)}</span>
                        <span className="min-w-0 flex-1">
                          {TIPO[m.tipo]}
                          {m.descripcion ? ` · ${m.descripcion}` : ""}
                          <span className="text-muted-foreground">
                            {m.categoria ? ` · ${m.categoria}` : ""}
                            {m.numero_factura ? ` · factura ${m.numero_factura}` : ""}
                            {m.anulado ? ` · anulado: ${m.anulado_motivo}` : ""}
                          </span>
                        </span>
                        <span className="tabular-nums">
                          {m.tipo === "gasto" || (m.tipo === "ajuste" && m.monto < 0) ? "−" : "+"}
                          {formatCOP(Math.abs(m.monto))}
                        </span>
                        {gestiona && !m.anulado && m.tipo !== "ajuste" && (
                          <Button
                            size="sm"
                            variant="ghost"
                            className="h-7 text-[12px]"
                            onClick={() =>
                              setAnulando({ id: m.id, texto: `${TIPO[m.tipo].toLowerCase()} de ${formatCOP(m.monto)}${m.descripcion ? ` (${m.descripcion})` : ""}` })
                            }
                          >
                            Anular
                          </Button>
                        )}
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            </div>
          )}
        </>
      )}

      {accion?.tipo === "crear" && <CrearCajaDialog onClose={() => setAccion(null)} onListo={refrescar} />}
      {accion?.tipo === "gasto" && <GastoDialog caja={accion.caja} onClose={() => setAccion(null)} onListo={refrescar} />}
      {accion?.tipo === "recarga" && <RecargaDialog caja={accion.caja} onClose={() => setAccion(null)} onListo={refrescar} />}
      {accion?.tipo === "arqueo" && <ArqueoDialog caja={accion.caja} onClose={() => setAccion(null)} onListo={refrescar} />}
      {anulando && (
        <AnularDialog
          texto={anulando.texto}
          pendiente={anular.isPending}
          onClose={() => setAnulando(null)}
          onAnular={(motivo) => anular.mutate({ id: anulando.id, motivo }, { onSuccess: () => setAnulando(null) })}
        />
      )}
    </div>
  );
}

function AnularDialog({ texto, pendiente, onClose, onAnular }: { texto: string; pendiente: boolean; onClose: () => void; onAnular: (motivo: string) => void }) {
  const [motivo, setMotivo] = useState("");
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-w-sm">
        <DialogHeader>
          <DialogTitle className="text-base">¿Anular {texto}?</DialogTitle>
          <DialogDescription>Si es un gasto, también se anula su cuenta y sale del costo del evento.</DialogDescription>
        </DialogHeader>
        <Input autoFocus placeholder="Motivo (obligatorio)" value={motivo} onChange={(e) => setMotivo(e.target.value)} />
        <DialogFooter>
          <Button variant="ghost" onClick={onClose}>Cancelar</Button>
          <Button variant="destructive" disabled={!motivo.trim() || pendiente} onClick={() => onAnular(motivo.trim())}>Anular</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function useAccion(onListo: () => void, onClose: () => void, ok: string) {
  return useMutation({
    mutationFn: (f: () => Promise<unknown>) => f(),
    onSuccess: () => {
      toast.success(ok);
      onListo();
      onClose();
    },
    onError: (e) => toast.error("No se pudo", { description: mensajeError(e) }),
  });
}

function CrearCajaDialog({ onClose, onListo }: { onClose: () => void; onListo: () => void }) {
  const empresas = useQuery({ queryKey: ["empresas-emisoras"], queryFn: listEmpresasEmisoras });
  const [nombre, setNombre] = useState("");
  const [empresa, setEmpresa] = useState("");
  const [responsable, setResponsable] = useState("");
  const [fondo, setFondo] = useState("");
  const accion = useAccion(onListo, onClose, "Caja creada");
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-w-sm">
        <DialogHeader>
          <DialogTitle className="text-base">Nueva caja menor</DialogTitle>
          <DialogDescription>El fondo es lo que debería tener llena; la primera recarga la registras después.</DialogDescription>
        </DialogHeader>
        <div className="space-y-3">
          <div>
            <Label htmlFor="cm-nombre" className="text-xs text-muted-foreground">Nombre</Label>
            <Input id="cm-nombre" value={nombre} onChange={(e) => setNombre(e.target.value)} placeholder="Caja de cocina" />
          </div>
          <div>
            <Label htmlFor="cm-emp" className="text-xs text-muted-foreground">Empresa</Label>
            <select id="cm-emp" className={SELECT} value={empresa} onChange={(e) => setEmpresa(e.target.value)}>
              <option value="">Sin asignar</option>
              {(empresas.data ?? []).map((e) => <option key={e.id} value={e.id}>{e.nombre}</option>)}
            </select>
          </div>
          <div>
            <Label htmlFor="cm-resp" className="text-xs text-muted-foreground">Responsable</Label>
            <Input id="cm-resp" value={responsable} onChange={(e) => setResponsable(e.target.value)} />
          </div>
          <div>
            <Label htmlFor="cm-fondo" className="text-xs text-muted-foreground">Fondo</Label>
            <Input id="cm-fondo" inputMode="numeric" value={fondo} onChange={(e) => setFondo(e.target.value)} />
          </div>
        </div>
        <DialogFooter>
          <Button variant="ghost" onClick={onClose}>Cancelar</Button>
          <Button disabled={!nombre.trim() || accion.isPending} onClick={() => accion.mutate(() => crearCaja(nombre, empresa || null, responsable, num(fondo)))}>
            Crear
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function GastoDialog({ caja, onClose, onListo }: { caja: CajaMenor; onClose: () => void; onListo: () => void }) {
  const eventos = useQuery({ queryKey: ["eventos-para-gasto"], queryFn: eventosParaGasto });
  const proveedores = useQuery({ queryKey: ["proveedores"], queryFn: listProveedores });
  const [fecha, setFecha] = useState(hoyISO());
  const [monto, setMonto] = useState("");
  const [descripcion, setDescripcion] = useState("");
  const [categoria, setCategoria] = useState("");
  const [evento, setEvento] = useState("");
  const [proveedor, setProveedor] = useState("");
  const [factura, setFactura] = useState("");
  const [archivo, setArchivo] = useState<File | null>(null);
  const accion = useAccion(onListo, onClose, "Gasto registrado");
  const valor = num(monto);
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle className="text-base">Gasto de {caja.nombre}</DialogTitle>
          <DialogDescription>En la caja hay {formatCOP(caja.saldo)}.</DialogDescription>
        </DialogHeader>
        <div className="grid grid-cols-2 gap-3">
          <div>
            <Label htmlFor="cg-fecha" className="text-xs text-muted-foreground">Fecha</Label>
            <CampoFecha id="cg-fecha" value={fecha} onChange={(v) => setFecha(v)} />
          </div>
          <div>
            <Label htmlFor="cg-monto" className="text-xs text-muted-foreground">Valor</Label>
            <Input id="cg-monto" inputMode="numeric" value={monto} onChange={(e) => setMonto(e.target.value)} />
          </div>
          <div className="col-span-2">
            <Label htmlFor="cg-desc" className="text-xs text-muted-foreground">Qué se compró</Label>
            <Input id="cg-desc" value={descripcion} onChange={(e) => setDescripcion(e.target.value)} placeholder="Hielo para el evento, taxi, papelería…" />
          </div>
          <div className="col-span-2">
            <Label htmlFor="cg-cat" className="text-xs text-muted-foreground">Categoría</Label>
            <select id="cg-cat" className={SELECT} value={categoria} onChange={(e) => setCategoria(e.target.value)}>
              <option value="">Elige…</option>
              {CATEGORIAS_COMPRA.map((c) => <option key={c} value={c}>{c}</option>)}
            </select>
          </div>
          <div className="col-span-2">
            <Label htmlFor="cg-evento" className="text-xs text-muted-foreground">Evento (si es para uno)</Label>
            <select id="cg-evento" className={SELECT} value={evento} onChange={(e) => setEvento(e.target.value)}>
              <option value="">No es de un evento</option>
              {(eventos.data ?? []).map((e) => (
                <option key={e.id} value={e.id}>{formatFecha(e.fecha_evento)} · {e.nombre_evento}</option>
              ))}
            </select>
          </div>
          <div>
            <Label htmlFor="cg-prov" className="text-xs text-muted-foreground">Proveedor (opcional)</Label>
            <select id="cg-prov" className={SELECT} value={proveedor} onChange={(e) => setProveedor(e.target.value)}>
              <option value="">Sin proveedor</option>
              {(proveedores.data ?? []).filter((p) => p.activo).map((p) => <option key={p.id} value={p.id}>{p.nombre}</option>)}
            </select>
          </div>
          <div>
            <Label htmlFor="cg-fac" className="text-xs text-muted-foreground">Factura o recibo</Label>
            <Input id="cg-fac" value={factura} onChange={(e) => setFactura(e.target.value)} />
          </div>
          <label className="col-span-2 inline-flex cursor-pointer items-center gap-2 rounded-md border border-input px-3 py-2 text-sm hover:bg-muted/40">
            <FileUp className="h-4 w-4" />
            {archivo ? archivo.name : "Foto del recibo (opcional)"}
            <input type="file" accept="image/*,application/pdf" className="hidden" onChange={(e) => setArchivo(e.target.files?.[0] ?? null)} />
          </label>
          {valor > caja.saldo && <p className="col-span-2 text-sm text-destructive">En la caja no alcanza: hay {formatCOP(caja.saldo)}.</p>}
        </div>
        <DialogFooter>
          <Button variant="ghost" onClick={onClose}>Cancelar</Button>
          <Button
            disabled={valor <= 0 || valor > caja.saldo || !descripcion.trim() || !categoria || accion.isPending}
            onClick={() =>
              accion.mutate(async () =>
                gastoCaja({
                  caja_id: caja.id,
                  fecha,
                  monto: valor,
                  descripcion,
                  categoria,
                  proveedor_id: proveedor || null,
                  evento_id: evento || null,
                  numero_factura: factura.trim() || null,
                  soporte_path: archivo ? await subirFacturaGasto(archivo) : null,
                })
              )
            }
          >
            Registrar
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function RecargaDialog({ caja, onClose, onListo }: { caja: CajaMenor; onClose: () => void; onListo: () => void }) {
  const [fecha, setFecha] = useState(hoyISO());
  const [monto, setMonto] = useState(caja.fondo > caja.saldo ? String(Math.round(caja.fondo - caja.saldo)) : "");
  const [nota, setNota] = useState("");
  const accion = useAccion(onListo, onClose, "Recarga registrada");
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-w-sm">
        <DialogHeader>
          <DialogTitle className="text-base">Recargar {caja.nombre}</DialogTitle>
          <DialogDescription>
            La salida del banco se concilia como "Traslado entre cuentas". Por reponer: {formatCOP(Math.max(0, caja.fondo - caja.saldo))}.
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-3">
          <div>
            <Label htmlFor="cr-fecha" className="text-xs text-muted-foreground">Fecha</Label>
            <CampoFecha id="cr-fecha" value={fecha} onChange={(v) => setFecha(v)} />
          </div>
          <div>
            <Label htmlFor="cr-monto" className="text-xs text-muted-foreground">Valor</Label>
            <Input id="cr-monto" inputMode="numeric" value={monto} onChange={(e) => setMonto(e.target.value)} />
          </div>
          <div>
            <Label htmlFor="cr-nota" className="text-xs text-muted-foreground">Nota</Label>
            <Input id="cr-nota" value={nota} onChange={(e) => setNota(e.target.value)} placeholder="Retiro del cajero, transferencia…" />
          </div>
        </div>
        <DialogFooter>
          <Button variant="ghost" onClick={onClose}>Cancelar</Button>
          <Button disabled={num(monto) <= 0 || accion.isPending} onClick={() => accion.mutate(() => recargarCaja(caja.id, fecha, num(monto), nota))}>
            Recargar
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function ArqueoDialog({ caja, onClose, onListo }: { caja: CajaMenor; onClose: () => void; onListo: () => void }) {
  const [fecha, setFecha] = useState(hoyISO());
  const [contado, setContado] = useState("");
  const [notas, setNotas] = useState("");
  const dif = contado.trim() ? Math.round(num(contado) - caja.saldo) : null;
  const accion = useMutation({
    mutationFn: () => arqueoCaja(caja.id, fecha, num(contado), notas),
    onSuccess: (d) => {
      toast.success(d === 0 ? "Arqueo sin diferencia" : d < 0 ? `Faltante de ${formatCOP(-d)} registrado` : `Sobrante de ${formatCOP(d)} registrado`);
      onListo();
      onClose();
    },
    onError: (e) => toast.error("No se pudo", { description: mensajeError(e) }),
  });
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-w-sm">
        <DialogHeader>
          <DialogTitle className="text-base">Arqueo de {caja.nombre}</DialogTitle>
          <DialogDescription>Según los movimientos debería haber {formatCOP(caja.saldo)}. Cuenta el efectivo y escribe cuánto hay.</DialogDescription>
        </DialogHeader>
        <div className="space-y-3">
          <div>
            <Label htmlFor="ca-fecha" className="text-xs text-muted-foreground">Fecha</Label>
            <CampoFecha id="ca-fecha" value={fecha} onChange={(v) => setFecha(v)} />
          </div>
          <div>
            <Label htmlFor="ca-contado" className="text-xs text-muted-foreground">Contado</Label>
            <Input id="ca-contado" inputMode="numeric" value={contado} onChange={(e) => setContado(e.target.value)} />
          </div>
          <div>
            <Label htmlFor="ca-notas" className="text-xs text-muted-foreground">Nota</Label>
            <Input id="ca-notas" value={notas} onChange={(e) => setNotas(e.target.value)} />
          </div>
          {dif != null && (
            <p className={cn("text-sm", dif === 0 ? "text-muted-foreground" : "text-destructive")}>
              {dif === 0 ? "Cuadra." : dif < 0 ? `Faltan ${formatCOP(-dif)}: queda como ajuste.` : `Sobran ${formatCOP(dif)}: queda como ajuste.`}
            </p>
          )}
        </div>
        <DialogFooter>
          <Button variant="ghost" onClick={onClose}>Cancelar</Button>
          <Button disabled={!contado.trim() || accion.isPending} onClick={() => accion.mutate()}>Registrar arqueo</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

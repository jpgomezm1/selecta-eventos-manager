import { useEffect, useState } from "react";
import { CampoFecha } from "@/components/Forms/CampoFecha";
import { Link } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { CalendarClock, CheckCircle2, ChefHat, ShoppingCart, Utensils } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { useCan } from "@/hooks/useCan";
import { confirmar } from "@/lib/confirmar";
import { mensajeError } from "@/lib/errores";
import { formatNumero } from "@/lib/formato";
import { cuandoPrueba } from "@/lib/pruebaMenu";
import { hoyColombia } from "@/lib/semana";
import {
  actualizarPrueba,
  cancelarPrueba,
  guardarApuntesPrueba,
  programarPrueba,
  pruebasDeCotizacion,
  type DatosPrueba,
  type PlatoPrueba,
  type PruebaMenu,
} from "@/integrations/supabase/apiPruebaMenu";


const ESTADO_COMPRA: Record<string, string> = {
  pendiente: "pendiente en Compras",
  en_compra: "Compras ya hizo el pedido",
  atendida: "ya llegó",
};

/**
 * Prueba de menú de una cotización (2026-12-03). Opcional: solo si el cliente la tiene.
 * Al agendarla, la base escala las recetas, revisa Insumos y le pide a Compras lo que falte.
 */
export function PruebaMenuPanel({
  cotizacionId,
  versiones,
  compacto = false,
}: {
  cotizacionId: string;
  /** Opciones de la cotización; la aprobada (si hay) se ofrece primero. */
  versiones: { id: string; nombre_opcion: string; is_definitiva?: boolean | null }[];
  compacto?: boolean;
}) {
  const can = useCan();
  const puedeGestionar = can(["admin", "comercial", "produccion"]);
  const [agendando, setAgendando] = useState(false);
  const { data: pruebas = [], isLoading } = useQuery({
    queryKey: ["pruebas-menu", cotizacionId],
    queryFn: () => pruebasDeCotizacion(cotizacionId),
  });
  const vigentes = pruebas.filter((p) => p.estado !== "cancelada");

  return (
    <section className="space-y-4" aria-labelledby={`prueba-${cotizacionId}`}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 id={`prueba-${cotizacionId}`} className="flex items-center gap-1.5 text-[15px] font-semibold text-foreground">
          <Utensils className="h-3.5 w-3.5 text-muted-foreground" strokeWidth={1.75} aria-hidden />
          Prueba de menú
        </h2>
        {puedeGestionar && versiones.length > 0 && (
          <Button size="sm" variant={vigentes.length ? "ghost" : "outline"} onClick={() => setAgendando(true)}>
            <CalendarClock className="mr-1.5 h-4 w-4" strokeWidth={1.75} />
            {vigentes.length ? "Agendar otra" : "Agendar prueba"}
          </Button>
        )}
      </div>

      {isLoading ? (
        <p className="text-[13px] text-muted-foreground">Cargando…</p>
      ) : vigentes.length === 0 ? (
        <p className="text-[13px] text-muted-foreground">Sin prueba de menú. Solo se agenda si el cliente la tiene.</p>
      ) : (
        vigentes.map((p) => <PruebaItem key={p.id} prueba={p} puedeGestionar={puedeGestionar} compacto={compacto} />)
      )}

      {agendando && (
        <DatosPruebaDialog
          titulo="Agendar prueba de menú"
          versiones={[...versiones].sort((a, b) => Number(!!b.is_definitiva) - Number(!!a.is_definitiva))}
          cotizacionId={cotizacionId}
          onClose={() => setAgendando(false)}
        />
      )}
    </section>
  );
}

function PruebaItem({ prueba: p, puedeGestionar, compacto }: { prueba: PruebaMenu; puedeGestionar: boolean; compacto: boolean }) {
  const qc = useQueryClient();
  const [editando, setEditando] = useState(false);
  const [apuntes, setApuntes] = useState(!compacto && p.estado === "realizada");
  const refrescar = () => {
    qc.invalidateQueries({ queryKey: ["pruebas-menu"] });
  };
  const cancelar = useMutation({
    mutationFn: () => cancelarPrueba(p.id),
    onSuccess: () => {
      toast.success("Prueba de menú cancelada");
      refrescar();
    },
    onError: (e) => toast.error("No se pudo cancelar", { description: mensajeError(e) }),
  });

  const ajustarHref = p.opcion_definitiva && p.evento_id
    ? `/eventos/${p.evento_id}?tab=requerimientos`
    : `/cotizaciones/${p.cotizacion_id}/editar/${p.version_id}`;
  const conAjustes = p.platos.some((x) => x.ajuste);

  return (
    <div className="space-y-3 border-t border-border pt-3 first-of-type:border-t-0 first-of-type:pt-0">
      <div className="space-y-0.5 text-[13px]">
        <p className="font-medium text-foreground first-letter:uppercase">{cuandoPrueba(p)}</p>
        <p className="text-muted-foreground">
          {[p.opcion, `${p.personas} ${p.personas === 1 ? "persona" : "personas"}`, p.lugar].filter(Boolean).join(" · ")}
        </p>
        <p className={p.estado === "realizada" ? "text-primary" : "text-muted-foreground"}>
          {p.estado === "realizada" ? (
            <>
              <CheckCircle2 className="mr-1 inline h-3.5 w-3.5" aria-hidden />
              Realizada
            </>
          ) : (
            "Programada"
          )}
        </p>
      </div>

      <div className="space-y-1 text-[12.5px]">
        <p className="flex items-start gap-1.5 text-muted-foreground">
          <ShoppingCart className="mt-0.5 h-3.5 w-3.5 shrink-0" strokeWidth={1.75} aria-hidden />
          {p.compra ? (
            <span>
              {p.compra.items.length} insumo(s) por comprar · {ESTADO_COMPRA[p.compra.estado] ?? p.compra.estado}
              <span className="block">
                {p.compra.items.map((i) => `${i.insumo} ${formatNumero(i.cantidad)} ${i.unidad}`).join(" · ")}
              </span>
            </span>
          ) : p.estado === "programada" ? (
            <span>Todo sale del inventario de cocina: no hay que comprar nada.</span>
          ) : (
            <span>Sin compras pendientes.</span>
          )}
        </p>
        {p.avisos.map((a) => (
          <p key={a} className="text-warning">{a}</p>
        ))}
      </div>

      <div className="flex flex-wrap gap-2">
        <Button size="sm" variant={apuntes ? "secondary" : "outline"} onClick={() => setApuntes((v) => !v)}>
          <ChefHat className="mr-1.5 h-4 w-4" strokeWidth={1.75} />
          {apuntes ? "Ocultar apuntes" : "Apuntes de la prueba"}
        </Button>
        {(p.estado === "realizada" || conAjustes) && puedeGestionar && (
          <Button size="sm" variant="outline" asChild>
            <Link to={ajustarHref}>{p.opcion_definitiva && p.evento_id ? "Ajustar el evento" : "Ajustar la cotización"}</Link>
          </Button>
        )}
        {p.estado === "programada" && puedeGestionar && (
          <>
            <Button size="sm" variant="ghost" onClick={() => setEditando(true)}>Reprogramar</Button>
            <Button
              size="sm"
              variant="ghost"
              className="text-destructive"
              disabled={cancelar.isPending}
              onClick={async () => {
                const ok = await confirmar({
                  title: `¿Cancelar la prueba de menú del ${cuandoPrueba(p)}?`,
                  description: p.compra?.estado === "pendiente" ? "También se cancela lo que estaba pendiente en Compras." : undefined,
                  confirmText: "Cancelar prueba",
                  destructive: true,
                });
                if (ok) cancelar.mutate();
              }}
            >
              Cancelar
            </Button>
          </>
        )}
      </div>

      {apuntes && <ApuntesPrueba prueba={p} editable={puedeGestionar} onGuardado={refrescar} />}

      {editando && (
        <DatosPruebaDialog titulo="Reprogramar prueba de menú" prueba={p} cotizacionId={p.cotizacion_id} onClose={() => setEditando(false)} />
      )}
    </div>
  );
}

/** Lo que sale de la prueba: notas generales y, por plato, sabor, presentación y el ajuste a hacer. */
function ApuntesPrueba({ prueba: p, editable, onGuardado }: { prueba: PruebaMenu; editable: boolean; onGuardado: () => void }) {
  const [notas, setNotas] = useState(p.notas ?? "");
  const [platos, setPlatos] = useState<PlatoPrueba[]>(p.platos);
  useEffect(() => {
    setNotas(p.notas ?? "");
    setPlatos(p.platos);
  }, [p]);
  const cambiar = (id: string, campo: "notas_sabor" | "notas_presentacion" | "ajuste", valor: string) =>
    setPlatos((xs) => xs.map((x) => (x.id === id ? { ...x, [campo]: valor } : x)));

  const guardar = useMutation({
    mutationFn: (realizada: boolean) =>
      guardarApuntesPrueba(
        p.id,
        notas,
        platos.map(({ id, notas_sabor, notas_presentacion, ajuste }) => ({ id, notas_sabor, notas_presentacion, ajuste })),
        realizada
      ),
    onSuccess: (_d, realizada) => {
      toast.success(realizada ? "Prueba marcada como realizada" : "Apuntes guardados");
      onGuardado();
    },
    onError: (e) => toast.error("No se pudieron guardar los apuntes", { description: mensajeError(e) }),
  });

  return (
    <div className="space-y-4 rounded-md border border-border p-3">
      {platos.map((x) => (
        <fieldset key={x.id} className="space-y-2" disabled={!editable}>
          <legend className="text-[13px] font-medium text-foreground">
            {x.nombre} <span className="font-normal text-muted-foreground">· {formatNumero(x.porciones)} porciones</span>
          </legend>
          <div className="grid gap-2 sm:grid-cols-3">
            <CampoApunte id={`sabor-${x.id}`} label="Sabor" valor={x.notas_sabor} onChange={(v) => cambiar(x.id, "notas_sabor", v)} />
            <CampoApunte id={`pres-${x.id}`} label="Presentación" valor={x.notas_presentacion} onChange={(v) => cambiar(x.id, "notas_presentacion", v)} />
            <CampoApunte id={`ajuste-${x.id}`} label="Ajuste a la cotización" valor={x.ajuste} onChange={(v) => cambiar(x.id, "ajuste", v)} />
          </div>
        </fieldset>
      ))}
      <div className="space-y-1">
        <Label htmlFor={`notas-${p.id}`} className="text-xs text-muted-foreground">Notas generales</Label>
        <Textarea id={`notas-${p.id}`} rows={2} value={notas} onChange={(e) => setNotas(e.target.value)} disabled={!editable} />
      </div>
      {editable && (
        <div className="flex flex-wrap justify-end gap-2">
          <Button size="sm" variant="outline" disabled={guardar.isPending} onClick={() => guardar.mutate(false)}>Guardar apuntes</Button>
          {p.estado === "programada" && (
            <Button size="sm" disabled={guardar.isPending} onClick={() => guardar.mutate(true)}>Guardar y marcar realizada</Button>
          )}
        </div>
      )}
    </div>
  );
}

function CampoApunte({ id, label, valor, onChange }: { id: string; label: string; valor: string | null; onChange: (v: string) => void }) {
  return (
    <div className="space-y-1">
      <Label htmlFor={id} className="text-xs text-muted-foreground">{label}</Label>
      <Textarea id={id} rows={2} value={valor ?? ""} onChange={(e) => onChange(e.target.value)} />
    </div>
  );
}

function DatosPruebaDialog({
  titulo,
  cotizacionId,
  versiones,
  prueba,
  onClose,
}: {
  titulo: string;
  cotizacionId: string;
  versiones?: { id: string; nombre_opcion: string }[];
  prueba?: PruebaMenu;
  onClose: () => void;
}) {
  const qc = useQueryClient();
  const [versionId, setVersionId] = useState(prueba?.version_id ?? versiones?.[0]?.id ?? "");
  const [d, setD] = useState<DatosPrueba>({
    fecha: prueba?.fecha ?? "",
    hora: prueba?.hora ?? "",
    personas: prueba?.personas ?? 4,
    lugar: prueba?.lugar ?? "",
  });
  const guardar = useMutation({
    mutationFn: () => (prueba ? actualizarPrueba(prueba.id, d) : programarPrueba(cotizacionId, versionId, d)),
    onSuccess: () => {
      toast.success(prueba ? "Prueba reprogramada" : "Prueba de menú agendada", {
        description: "Se revisó el inventario de cocina; lo que falte quedó pedido a Compras.",
      });
      qc.invalidateQueries({ queryKey: ["pruebas-menu"] });
      onClose();
    },
    onError: (e) => toast.error("No se pudo guardar la prueba", { description: mensajeError(e) }),
  });
  const listo = !!d.fecha && d.personas > 0 && (!!prueba || !!versionId);

  return (
    <Dialog open onOpenChange={(v) => !v && onClose()}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>{titulo}</DialogTitle>
          <DialogDescription>
            Se prepara 1 porción de cada plato de la opción por persona. Se revisa el inventario de cocina y lo que falte se le pide a Compras.
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-4">
          {!prueba && versiones && (
            <div className="space-y-1">
              <Label htmlFor="prueba-opcion">Opción que se prueba</Label>
              <Select value={versionId} onValueChange={setVersionId}>
                <SelectTrigger id="prueba-opcion" className="h-11"><SelectValue placeholder="Elegir" /></SelectTrigger>
                <SelectContent>
                  {versiones.map((v) => (
                    <SelectItem key={v.id} value={v.id}>{v.nombre_opcion}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          )}
          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1">
              <Label htmlFor="prueba-fecha">Fecha</Label>
              <CampoFecha id="prueba-fecha" className="h-11" min={hoyColombia()} value={d.fecha} onChange={(v) => setD({ ...d, fecha: v })} />
            </div>
            <div className="space-y-1">
              <Label htmlFor="prueba-hora">Hora</Label>
              <Input id="prueba-hora" type="time" className="h-11" value={d.hora ?? ""} onChange={(e) => setD({ ...d, hora: e.target.value })} />
            </div>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1">
              <Label htmlFor="prueba-personas">Personas que prueban</Label>
              <Input
                id="prueba-personas"
                type="number"
                inputMode="numeric"
                min={1}
                className="h-11"
                value={d.personas || ""}
                onChange={(e) => setD({ ...d, personas: Math.max(0, parseInt(e.target.value, 10) || 0) })}
              />
            </div>
            <div className="space-y-1">
              <Label htmlFor="prueba-lugar">Lugar</Label>
              <Input id="prueba-lugar" className="h-11" placeholder="Ej: cocina de Selecta" value={d.lugar} onChange={(e) => setD({ ...d, lugar: e.target.value })} />
            </div>
          </div>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>Volver</Button>
          <Button disabled={!listo || guardar.isPending} onClick={() => guardar.mutate()}>
            {guardar.isPending ? "Guardando…" : prueba ? "Reprogramar" : "Agendar"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/** Aviso corto para la cabecera del evento: la próxima prueba programada (o la última realizada). */
export function PruebaMenuChip({ cotizacionId, onClick }: { cotizacionId: string; onClick?: () => void }) {
  const { data: pruebas = [] } = useQuery({
    queryKey: ["pruebas-menu", cotizacionId],
    queryFn: () => pruebasDeCotizacion(cotizacionId),
  });
  const programada = pruebas.find((p) => p.estado === "programada");
  const realizada = [...pruebas].reverse().find((p) => p.estado === "realizada");
  const p = programada ?? realizada;
  if (!p) return null;
  return (
    <button type="button" onClick={onClick} className="inline-flex items-center gap-1.5 text-[12.5px] text-primary hover:underline">
      <Utensils className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden />
      {programada ? `Prueba de menú: ${cuandoPrueba(p)}` : "Prueba de menú realizada"}
    </button>
  );
}

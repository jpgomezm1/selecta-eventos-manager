import { useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { addDays, format, parseISO } from "date-fns";
import { es } from "date-fns/locale";
import { Loader2, Search } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import {
  agregarProduccionManual,
  moverProduccion,
  planProduccion,
  quitarProduccionManual,
  type LineaPlan,
} from "@/integrations/supabase/apiCocina";
import { getIngredientesCatalogo, getPlatosCatalogo } from "@/integrations/supabase/apiCotizador";
import { confirmar } from "@/lib/confirmar";
import { mensajeError } from "@/lib/errores";
import { formatCantidad, hoyISO } from "@/lib/formato";
import { cn } from "@/lib/utils";

/**
 * Cronograma de producción (pedido de JP, 22-dic): el director de producción decide qué día se hace cada cosa.
 * La regla automática (días antes del evento) es solo el punto de partida; mover un renglón no cambia las compras.
 */
const diaCorto = (f: string) => format(parseISO(f), "EEE d", { locale: es });
const invalidar = (qc: ReturnType<typeof useQueryClient>) => qc.invalidateQueries({ queryKey: ["plan-produccion"] });

/** Etiqueta de la fila: prueba de menú, nevera o movido de día. */
export function EtiquetaOrigen({ l }: { l: LineaPlan }) {
  const prueba = l.eventos.some((e) => e.origen === "prueba");
  const nevera = l.eventos.some((e) => e.origen === "stock");
  const movido = l.eventos.find((e) => e.movido);
  if (!prueba && !nevera && !movido) return null;
  return (
    <span className="block text-[12.5px] text-muted-foreground">
      {[prueba && "Prueba de menú", nevera && "Para nevera", movido?.fecha_auto && `Movido (tocaba el ${diaCorto(movido.fecha_auto)})`].filter(Boolean).join(" · ")}
    </span>
  );
}

/** Días de la semana con cuántas cosas hay que hacer: para ver dónde se carga y repartir. */
/** Carga por día: cuántas cosas faltan por hacer cada día (hoy incluye lo atrasado). QA4 #3 · se ve aunque haya un solo día. */
export function CargaDias({ dias }: { dias: [string, number][] }) {
  if (dias.length === 0) return null;
  const max = Math.max(...dias.map(([, n]) => n));
  return (
    <nav aria-label="Carga por día" className="space-y-1">
      <p className="text-[12px] text-muted-foreground">Cosas por hacer cada día (hoy suma lo atrasado)</p>
      <div className="flex gap-2 overflow-x-auto pb-1">
        {dias.map(([f, n]) => (
          <a key={f} href={`#dia-${f}`} className={cn("shrink-0 border px-3 py-2 text-center text-[13px] hover:bg-muted/40", n === max && max > 1 && dias.length > 1 ? "border-warning" : "border-border")}>
            <span className="block first-letter:uppercase text-muted-foreground">{diaCorto(f)}</span>
            <span className="block text-[16px] font-semibold tabular-nums text-foreground">{n}</span>
          </a>
        ))}
      </div>
    </nav>
  );
}

export function MoverDialog({ l, onClose }: { l: LineaPlan; onClose: () => void }) {
  const qc = useQueryClient();
  const hoy = hoyISO();
  const reales = l.eventos.filter((e) => e.origen !== "stock");
  const tope = reales.length ? reales.map((e) => e.fecha).sort()[0] : format(addDays(parseISO(hoy), 14), "yyyy-MM-dd");
  const dias = useMemo(() => {
    const out: string[] = [];
    for (let d = parseISO(hoy); format(d, "yyyy-MM-dd") <= tope && out.length < 21; d = addDays(d, 1)) out.push(format(d, "yyyy-MM-dd"));
    return out;
  }, [hoy, tope]);
  const plan = useQuery({ queryKey: ["plan-produccion", "carga", hoy, tope], queryFn: () => planProduccion(hoy, tope) });
  const carga = useMemo(() => {
    const m = new Map<string, number>();
    for (const x of plan.data ?? []) m.set(x.fecha_produccion, (m.get(x.fecha_produccion) ?? 0) + 1);
    return m;
  }, [plan.data]);
  const auto = reales.find((e) => e.movido)?.fecha_auto;
  const stock = l.eventos.filter((e) => e.origen === "stock");

  const mover = useMutation({
    mutationFn: (f: string) => moverProduccion(l, f),
    onSuccess: (_, f) => {
      toast.success(`${l.nombre}: pasa al ${format(parseISO(f), "EEEE d 'de' MMMM", { locale: es })}`);
      invalidar(qc);
      onClose();
    },
    onError: (e) => toast.error("No se pudo mover", { description: mensajeError(e) }),
  });
  const quitar = useMutation({
    mutationFn: async () => {
      for (const e of stock) if (e.origen_id) await quitarProduccionManual(e.origen_id);
    },
    onSuccess: () => {
      toast.success("Quitado del plan");
      invalidar(qc);
      onClose();
    },
    onError: (e) => toast.error("No se pudo quitar", { description: mensajeError(e) }),
  });

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-w-lg">
        <DialogHeader>
          <DialogTitle>¿Qué día se hace {l.nombre}?</DialogTitle>
          <DialogDescription>
            {formatCantidad(l.cantidad, l.unidad)} {l.unidad} para {l.eventos.map((e) => e.evento).join(" · ")}.
            {reales.length > 0 && ` Hasta el ${diaCorto(tope)}.`} El número es cuántas cosas hay ese día.
          </DialogDescription>
        </DialogHeader>
        <div className="grid grid-cols-4 gap-2 sm:grid-cols-5">
          {dias.map((f) => (
            <Button
              key={f}
              variant={f === l.fecha_produccion ? "default" : "outline"}
              className="h-14 flex-col gap-0 px-1"
              disabled={mover.isPending || f === l.fecha_produccion}
              onClick={() => mover.mutate(f)}
            >
              <span className="text-[13px] first-letter:uppercase">{diaCorto(f)}</span>
              <span className="text-[12px] tabular-nums opacity-80">{carga.get(f) ?? 0}</span>
            </Button>
          ))}
        </div>
        <DialogFooter className="flex-wrap gap-2 sm:justify-between">
          <div className="flex gap-2">
            {auto && auto >= hoy && auto !== l.fecha_produccion && (
              <Button variant="ghost" disabled={mover.isPending} onClick={() => mover.mutate(auto)}>Volver al {diaCorto(auto)}</Button>
            )}
            {stock.length > 0 && (
              <Button
                variant="ghost"
                className="text-destructive"
                disabled={quitar.isPending}
                onClick={async () => {
                  if (await confirmar({ title: `¿Quitar ${l.nombre} del plan?`, description: "Era producción para nevera; no toca el inventario.", confirmText: "Quitar", destructive: true })) quitar.mutate();
                }}
              >
                Quitar del plan
              </Button>
            )}
          </div>
          <Button variant="outline" onClick={onClose}>Cerrar</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/** Producir algo sin evento (caldos, salsas, aderezos, masas para la nevera). */
export function AgregarAlPlanDialog({ fecha, onClose }: { fecha: string; onClose: () => void }) {
  const qc = useQueryClient();
  const [q, setQ] = useState("");
  const [elegida, setElegida] = useState<{ id: string; nombre: string; unidad: string } | null>(null);
  const [cant, setCant] = useState("");
  const [dia, setDia] = useState(fecha < hoyISO() ? hoyISO() : fecha);
  const [nota, setNota] = useState("");
  const platos = useQuery({ queryKey: ["platos-catalogo"], queryFn: getPlatosCatalogo });
  const insumos = useQuery({ queryKey: ["ingredientes-catalogo"], queryFn: getIngredientesCatalogo });
  const opciones = useMemo(() => {
    const prep = new Map<string, string>();
    for (const i of insumos.data ?? []) {
      const r = (i as { receta_id?: string | null }).receta_id;
      if (r) prep.set(r, i.unidad);
    }
    const t = q.trim().toLowerCase();
    return (platos.data ?? [])
      .filter((p) => !t || p.nombre.toLowerCase().includes(t))
      .map((p) => ({ id: p.id, nombre: p.nombre, unidad: prep.get(p.id) ?? "porciones", prep: prep.has(p.id) }))
      .sort((a, b) => Number(b.prep) - Number(a.prep) || a.nombre.localeCompare(b.nombre, "es"))
      .slice(0, 12);
  }, [platos.data, insumos.data, q]);
  const cantidad = Number(cant.replace(",", ".")) || 0;

  const guardar = useMutation({
    mutationFn: () => agregarProduccionManual(elegida!.id, cantidad, dia, nota),
    onSuccess: () => {
      toast.success(`${elegida!.nombre} en el plan del ${diaCorto(dia)}`);
      invalidar(qc);
      onClose();
    },
    onError: (e) => toast.error("No se pudo agregar", { description: mensajeError(e) }),
  });

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-w-lg">
        <DialogHeader>
          <DialogTitle>Agregar al plan</DialogTitle>
          <DialogDescription>Algo que se hace sin evento para tener en la nevera: caldos, salsas, aderezos o masas del recetario. Suma al inventario cuando se produce.</DialogDescription>
        </DialogHeader>
        {!elegida ? (
          <div className="space-y-2">
            <div className="relative">
              <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
              <Input autoFocus className="h-11 pl-10" placeholder="Buscar preparación o plato" value={q} onChange={(e) => setQ(e.target.value)} />
            </div>
            <ul className="max-h-72 divide-y divide-border overflow-y-auto border-y border-border">
              {opciones.map((o) => (
                <li key={o.id}>
                  <button type="button" className="flex min-h-[48px] w-full items-center justify-between gap-2 px-2 text-left text-[15px] hover:bg-muted/40" onClick={() => setElegida(o)}>
                    <span>{o.nombre}</span>
                    <span className="text-[12.5px] text-muted-foreground">{o.prep ? `preparación · ${o.unidad}` : "porciones"}</span>
                  </button>
                </li>
              ))}
              {opciones.length === 0 && <li className="py-4 text-center text-[13px] text-muted-foreground">Nada con ese nombre en el recetario.</li>}
            </ul>
          </div>
        ) : (
          <div className="space-y-4">
            <p className="flex items-center justify-between gap-2 text-[15px]">
              <span className="font-medium">{elegida.nombre}</span>
              <Button variant="ghost" size="sm" onClick={() => setElegida(null)}>Cambiar</Button>
            </p>
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1">
                <Label htmlFor="cant-plan">Cuánto ({elegida.unidad})</Label>
                <Input id="cant-plan" autoFocus inputMode="decimal" className="h-11 text-right tabular-nums" value={cant} onChange={(e) => setCant(e.target.value)} />
              </div>
              <div className="space-y-1">
                <Label htmlFor="dia-plan">Qué día</Label>
                <Input id="dia-plan" type="date" min={hoyISO()} className="h-11" value={dia} onChange={(e) => setDia(e.target.value)} />
              </div>
            </div>
            <div className="space-y-1">
              <Label htmlFor="nota-plan">Nota (opcional)</Label>
              <Input id="nota-plan" className="h-11" value={nota} onChange={(e) => setNota(e.target.value)} />
            </div>
          </div>
        )}
        <DialogFooter>
          <Button variant="ghost" onClick={onClose}>Cancelar</Button>
          <Button className="h-11" disabled={!elegida || cantidad <= 0 || !dia || guardar.isPending} onClick={() => guardar.mutate()}>
            {guardar.isPending && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}Agregar
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

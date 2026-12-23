import { useEffect, useMemo, useState } from "react";
import { AlertTriangle, CalendarClock, CheckCircle2, Flame, Layers, Loader2, Play, Plus, RotateCcw, Undo2, UtensilsCrossed } from "lucide-react";
import { toast } from "sonner";
import { useMutation, useQueries, useQuery, useQueryClient } from "@tanstack/react-query";
import { format, parseISO } from "date-fns";
import { es } from "date-fns/locale";
import { mensajeError } from "@/lib/errores";
import { confirmar } from "@/lib/confirmar";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Checkbox } from "@/components/ui/checkbox";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { useCan } from "@/hooks/useCan";
import { EstadoError } from "@/components/EstadoError";
import {
  aplicarRinde,
  deshacerProduccion,
  empezarTanda,
  getRecetaEscalada,
  idsEvento,
  minutosDesde,
  minutosTipicos,
  planProduccion,
  producido,
  repetirProduccion,
  tandasEnCurso,
  terminarProduccion,
  type LineaPlan,
  type PlatoTanda,
  type TandaEnCurso,
} from "@/integrations/supabase/apiCocina";
import { getIngredientesCatalogo } from "@/integrations/supabase/apiCotizador";
import type { IngredienteCatalogo } from "@/types/cotizador";
import { useParametro } from "@/hooks/useParametro";
import { formatCantidad, hoyISO } from "@/lib/formato";
import { cn } from "@/lib/utils";
import { avisoSalida, faltaPorHacer, lineasAtrasadas, salidaImposible } from "@/lib/produccionTanda";
import { CierreTurnoDialog } from "@/components/Cocina/CierreTurno";
import { AgregarAlPlanDialog, CargaDias, EtiquetaOrigen, MoverDialog } from "@/components/Cocina/Cronograma";

const num = (s: string) => Number(s.replace(",", ".")) || 0;
const clave = (l: Pick<LineaPlan, "receta_id" | "fecha_produccion" | "unidad">) => `${l.receta_id}|${l.fecha_produccion}|${l.unidad}`;

function useInvalidar() {
  const qc = useQueryClient();
  return () => {
    qc.invalidateQueries({ queryKey: ["plan-produccion"] });
    qc.invalidateQueries({ queryKey: ["tandas-en-curso"] });
    qc.invalidateQueries({ queryKey: ["registros-cocina"] });
    qc.invalidateQueries({ queryKey: ["ingredientes-catalogo"] });
    qc.invalidateQueries({ queryKey: ["producido"] });
  };
}

/**
 * Producción en cocina (rediseño R6, 2026-12-08, para la tableta a la vista de todos):
 * se eligen varios platos y se empieza UNA tanda (el inventario sale en ese momento con lo de la receta);
 * cada plato se tacha al terminar con lo que rindió; si algo se daña, "Se dañó" lo repite en dos toques
 * (sale otra vez del inventario y queda como merma). La merma es opcional.
 */
export default function PlanProduccion({
  fechaInicio,
  fechaFin,
  onOpen,
}: {
  fechaInicio: string;
  fechaFin: string;
  onOpen: (recetaId: string, cantidad: number, nombre: string, unidad: string, base?: number) => void;
}) {
  const can = useCan();
  const puede = can(["admin", "produccion", "cocina"]);
  const [elegidas, setElegidas] = useState<Set<string>>(new Set());
  const [empezando, setEmpezando] = useState(false);
  const [cerrando, setCerrando] = useState(false);
  const esJefe = can(["admin", "produccion"]);
  const [moviendo, setMoviendo] = useState<LineaPlan | null>(null);
  const [agregando, setAgregando] = useState(false);
  const onMover = esJefe ? setMoviendo : undefined;
  const dias = Number(useParametro("produccion_dias_antes", 2));
  const umbral = Number(useParametro("produccion_umbral_invitados", 200));
  const extra = Number(useParametro("produccion_dias_extra", 1));
  const { data = [], isLoading, error, refetch } = useQuery({
    queryKey: ["plan-produccion", fechaInicio, fechaFin],
    queryFn: () => planProduccion(fechaInicio, fechaFin),
    refetchInterval: 60_000,
  });
  const tandas = useQuery({ queryKey: ["tandas-en-curso"], queryFn: tandasEnCurso, refetchInterval: 30_000 });
  // Lo que tocaba producir en días anteriores y no se terminó (eventos que aún no pasan): solo si se mira desde hoy.
  const hoy = hoyISO();
  const miraHoy = fechaInicio <= hoy && fechaFin >= hoy;
  const desdeAtraso = hoyISO(new Date(Date.now() - 4 * 86_400_000));
  const ayer = hoyISO(new Date(Date.now() - 86_400_000));
  const previo = useQuery({
    queryKey: ["plan-produccion", "atrasado", desdeAtraso, ayer],
    queryFn: () => planProduccion(desdeAtraso, ayer),
    enabled: miraHoy,
    refetchInterval: 60_000,
  });
  const atrasadas = useMemo(() => (miraHoy ? lineasAtrasadas(previo.data ?? [], hoy) : []), [miraHoy, previo.data, hoy]);

  const porDia = useMemo(() => {
    const m = new Map<string, LineaPlan[]>();
    for (const l of data) m.set(l.fecha_produccion, [...(m.get(l.fecha_produccion) ?? []), l]);
    return [...m.entries()];
  }, [data]);
  // QA4 #2 · la carga cuenta lo que falta hacer (no lo ya terminado) y hoy suma lo atrasado.
  const carga = useMemo(() => {
    const pend = (ls: LineaPlan[]) => ls.filter((l) => faltaPorHacer(l) > 0).length;
    const dias = porDia.map(([f, ls]) => [f, pend(ls) + (f === hoy ? atrasadas.length : 0)] as [string, number]);
    if (atrasadas.length && !dias.some(([f]) => f === hoy)) dias.unshift([hoy, atrasadas.length]);
    return dias;
  }, [porDia, atrasadas, hoy]);
  const seleccion = [...atrasadas, ...data].filter((l) => elegidas.has(clave(l)));
  const alternar = (l: LineaPlan) =>
    setElegidas((s) => {
      const n = new Set(s);
      if (n.has(clave(l))) n.delete(clave(l));
      else n.add(clave(l));
      return n;
    });

  if (error) return <EstadoError titulo="No se pudo cargar el plan" error={error} onRetry={() => refetch()} />;
  if (isLoading) return <p className="py-10 text-center text-sm text-muted-foreground">Cargando plan…</p>;

  return (
    <div className="space-y-8 pb-20">
      {(tandas.data ?? []).map((t) => <TandaCard key={t.id} t={t} puede={puede} />)}

      {esJefe && (
        <div className="flex flex-wrap justify-end gap-2">
          <Button variant="outline" className="h-11 gap-1.5" onClick={() => setAgregando(true)}><Plus className="h-4 w-4" />Agregar al plan</Button>
          {miraHoy && <Button variant="outline" className="h-11" onClick={() => setCerrando(true)}>Cierre del turno</Button>}
        </div>
      )}
      {agregando && <AgregarAlPlanDialog fecha={fechaInicio} onClose={() => setAgregando(false)} />}
      {moviendo && <MoverDialog l={moviendo} onClose={() => setMoviendo(null)} />}
      {fechaInicio !== fechaFin && <CargaDias dias={carga} />}
      {cerrando && (
        <CierreTurnoDialog
          lineas={[...atrasadas, ...data.filter((l) => l.fecha_produccion === hoy)]}
          tandasAbiertas={(tandas.data ?? []).length}
          onClose={() => setCerrando(false)}
        />
      )}
      <p className="text-[12.5px] text-muted-foreground">
        Cada evento se produce {dias} {dias === 1 ? "día" : "días"} antes ({dias + extra} si tiene {umbral} invitados o más); las pruebas de menú, el día de la prueba.
        {esJefe && " Con «Mover» cambias el día de cualquier cosa (las compras no cambian)."}
        {puede && " Marca lo que van a preparar juntos y empieza la tanda: el inventario se descuenta al empezar."}
      </p>
      {atrasadas.length > 0 && (
        <section className="space-y-3 border-l-2 border-warning pl-4">
          <div>
            <h2 className="flex items-center gap-2 text-[16px] font-semibold text-foreground">
              <AlertTriangle className="h-4 w-4 text-warning" />Atrasado
            </h2>
            <p className="text-[13px] text-muted-foreground">
              Tocaba producirlo antes de hoy y no está terminado:{" "}
              {[...new Map(atrasadas.flatMap((l) => l.eventos.map((e) => [e.origen_id ?? e.evento_id, e] as const))).values()]
                .map((e) => `${e.evento} (${format(parseISO(e.fecha), "d MMM", { locale: es })})`)
                .join(" · ")}
            </p>
          </div>
          <div className="grid gap-x-10 gap-y-5 md:grid-cols-2">
            <Seccion titulo="Preparaciones primero" icono={<Layers className="h-4 w-4" />} lineas={atrasadas.filter((l) => l.tipo !== "plato")} vacio="Sin preparaciones" onOpen={onOpen} puede={puede} elegidas={elegidas} alternar={alternar} onMover={onMover} />
            <Seccion titulo="Platos" icono={<UtensilsCrossed className="h-4 w-4" />} lineas={atrasadas.filter((l) => l.tipo !== "subreceta")} vacio="Sin platos" onOpen={onOpen} puede={puede} elegidas={elegidas} alternar={alternar} onMover={onMover} />
          </div>
        </section>
      )}
      {porDia.length === 0 && atrasadas.length === 0 ? (
        <div className="border-y border-border px-6 py-10 text-center">
          <p className="text-[14px] font-medium text-foreground">Nada que producir en estos días</p>
          <p className="mt-0.5 text-[13px] text-muted-foreground">Cuentan los eventos confirmados, congelados o en ejecución, las pruebas de menú programadas y lo agregado para nevera.</p>
        </div>
      ) : (
        porDia.length > 0 &&
        porDia.map(([fecha, lineas]) => {
          const subs = lineas.filter((l) => l.tipo !== "plato");
          const platos = lineas.filter((l) => l.tipo !== "subreceta");
          const eventos = new Map(lineas.flatMap((l) => l.eventos.map((e) => [e.origen_id ?? e.evento_id, e] as const)));
          return (
            <section key={fecha} id={`dia-${fecha}`} className="scroll-mt-20 space-y-3">
              <div>
                <h2 className="text-[16px] font-semibold text-foreground first-letter:uppercase">{format(parseISO(fecha), "EEEE d 'de' MMMM", { locale: es })}</h2>
                <p className="text-[13px] text-muted-foreground">
                  para {[...eventos.values()].map((e) => `${e.evento} (${format(parseISO(e.fecha), "d MMM", { locale: es })})`).join(" · ")}
                </p>
              </div>
              <div className="grid gap-x-10 gap-y-5 md:grid-cols-2">
                <Seccion titulo="Preparaciones primero" icono={<Layers className="h-4 w-4" />} lineas={subs} vacio="Sin preparaciones" onOpen={onOpen} puede={puede} elegidas={elegidas} alternar={alternar} onMover={onMover} />
                <Seccion titulo="Platos" icono={<UtensilsCrossed className="h-4 w-4" />} lineas={platos} vacio="Sin platos" onOpen={onOpen} puede={puede} elegidas={elegidas} alternar={alternar} onMover={onMover} />
              </div>
            </section>
          );
        })
      )}

      {miraHoy && <ProducidoHoy puede={puede} />}

      {puede && seleccion.length > 0 && (
        <div className="fixed inset-x-0 bottom-0 z-40 lg:left-[var(--ancho-menu,0px)] border-t border-border bg-background/95 px-4 py-3 backdrop-blur">
          <div className="mx-auto flex max-w-5xl items-center justify-between gap-3">
            <span className="min-w-0 truncate text-[14px] text-foreground">
              {seleccion.length} {seleccion.length === 1 ? "elegido" : "elegidos"}: {seleccion.map((l) => l.nombre).join(", ")}
            </span>
            <div className="flex shrink-0 gap-2">
              <Button variant="ghost" className="h-12" onClick={() => setElegidas(new Set())}>Quitar</Button>
              <Button className="h-12 gap-2 px-6 text-[15px]" onClick={() => setEmpezando(true)}>
                <Play className="h-4 w-4" />Empezar tanda
              </Button>
            </div>
          </div>
        </div>
      )}
      {empezando && (
        <EmpezarTandaDialog
          lineas={seleccion}
          onClose={(ok) => {
            setEmpezando(false);
            if (ok) setElegidas(new Set());
          }}
        />
      )}
    </div>
  );
}

function Seccion({
  titulo,
  icono,
  lineas,
  vacio,
  onOpen,
  puede,
  elegidas,
  alternar,
  onMover,
}: {
  titulo: string;
  icono: React.ReactNode;
  lineas: LineaPlan[];
  vacio: string;
  onOpen: (recetaId: string, cantidad: number, nombre: string, unidad: string, base?: number) => void;
  puede: boolean;
  elegidas: Set<string>;
  alternar: (l: LineaPlan) => void;
  onMover?: (l: LineaPlan) => void;
}) {
  return (
    <div className="space-y-1">
      <p className="flex items-center gap-2 pb-1 text-[12.5px] font-medium text-muted-foreground">{icono}{titulo}</p>
      {lineas.length === 0 ? (
        <p className="border-t border-border py-3 text-[12.5px] text-muted-foreground">{vacio}</p>
      ) : (
        lineas.map((l) => <FilaPlan key={clave(l)} l={l} onOpen={onOpen} puede={puede} elegida={elegidas.has(clave(l))} alternar={() => alternar(l)} onMover={onMover} />)
      )}
    </div>
  );
}

function FilaPlan({
  l,
  onOpen,
  puede,
  elegida,
  alternar,
  onMover,
}: {
  l: LineaPlan;
  onOpen: (recetaId: string, cantidad: number, nombre: string, unidad: string, base?: number) => void;
  puede: boolean;
  elegida: boolean;
  alternar: () => void;
  onMover?: (l: LineaPlan) => void;
}) {
  const falta = faltaPorHacer(l);
  const listo = falta === 0 && l.en_curso === 0;
  const nevera = l.en_nevera != null && l.en_nevera > 0 ? l.en_nevera : 0;
  const seleccionable = puede && falta > 0;
  return (
    <div className={cn("flex items-center gap-2 border-t border-border", elegida && "bg-primary/5")}>
      {seleccionable ? (
        <Checkbox checked={elegida} onCheckedChange={alternar} className="ml-1 h-8 w-8" aria-label={`Agregar ${l.nombre} a la tanda`} />
      ) : (
        <span className="ml-1 flex h-8 w-8 items-center justify-center">
          {listo ? <CheckCircle2 className="h-5 w-5 text-primary" aria-label="Producido" /> : l.en_curso > 0 ? <Flame className="h-5 w-5 text-warning" aria-label="En curso" /> : null}
        </span>
      )}
      <button
        type="button"
        className="flex min-h-[56px] min-w-0 flex-1 items-center justify-between gap-3 px-1 py-2 text-left text-[15px] hover:bg-muted/40"
        onClick={() => onOpen(l.receta_id, l.cantidad, l.nombre, l.unidad, l.unidad === "porciones" ? undefined : l.base)}
      >
        <span className={cn("min-w-0", listo && "text-muted-foreground line-through")}>
          {l.nombre}
          {l.eventos.length > 1 && <span className="ml-2 text-[12px] text-muted-foreground">{l.eventos.length} eventos</span>}
          <EtiquetaOrigen l={l} />
          {l.en_curso > 0 && <span className="block text-[12.5px] font-medium text-warning">En la tanda: {formatCantidad(l.en_curso, l.unidad)} {l.unidad}</span>}
          {!listo && l.producido > 0 && <span className="block text-[12.5px] text-muted-foreground">Van {formatCantidad(l.producido, l.unidad)} de {formatCantidad(l.cantidad, l.unidad)}</span>}
          {!listo && l.en_nevera != null && nevera > l.producido && (
            <span className="block text-[12.5px] text-muted-foreground">En nevera {formatCantidad(nevera, l.unidad)} {l.unidad}</span>
          )}
          {!listo && falta > 0 && falta < l.cantidad && <span className="block text-[12.5px] text-foreground">Falta hacer {formatCantidad(falta, l.unidad)} {l.unidad}</span>}
        </span>
        <span className="shrink-0 tabular-nums text-muted-foreground">{formatCantidad(l.cantidad, l.unidad)} {l.unidad}</span>
      </button>
      {onMover && l.en_curso === 0 && l.producido === 0 && (
        <Button variant="ghost" size="icon" className="h-11 w-11 shrink-0 text-muted-foreground" aria-label={`Mover ${l.nombre} a otro día`} title="Mover a otro día" onClick={() => onMover(l)}>
          <CalendarClock className="h-5 w-5" />
        </Button>
      )}
    </div>
  );
}

/** Empezar: cuánto de cada plato, cuántas personas, y qué insumos van a salir (avisa los que no alcanzan, #47). */
function EmpezarTandaDialog({ lineas: elegidas, onClose }: { lineas: LineaPlan[]; onClose: (ok: boolean) => void }) {
  const invalidar = useInvalidar();
  // QA3 #17 · preparaciones de la casa que faltan y se suman a la misma tanda ("hazla primero").
  const [extras, setExtras] = useState<LineaPlan[]>([]);
  const lineas = useMemo(() => [...extras, ...elegidas], [extras, elegidas]);
  const [cant, setCant] = useState<Record<string, string>>(() => Object.fromEntries(lineas.map((l) => [clave(l), String(faltaPorHacer(l)).replace(".", ",")])));
  const [personas, setPersonas] = useState(1);
  const recetas = useQueries({
    queries: lineas.map((l) => ({
      queryKey: ["receta-escalada", l.receta_id, num(cant[clave(l)] ?? "0"), l.base],
      queryFn: () => getRecetaEscalada(l.receta_id, num(cant[clave(l)] ?? "0"), l.unidad === "porciones" ? undefined : l.base),
      enabled: num(cant[clave(l)] ?? "0") > 0,
    })),
  });
  const catalogo = useQuery({ queryKey: ["ingredientes-catalogo"], queryFn: getIngredientesCatalogo });
  const cargando = recetas.some((r) => r.isLoading && r.fetchStatus !== "idle");

  const insumos = useMemo(() => {
    const m = new Map<string, { nombre: string; unidad: string; cantidad: number }>();
    recetas.forEach((r) =>
      (r.data?.ingredientes ?? []).forEach((i) => {
        const x = m.get(i.ingrediente_id) ?? { nombre: i.nombre, unidad: i.unidad, cantidad: 0 };
        x.cantidad += i.cantidad_total;
        m.set(i.ingrediente_id, x);
      })
    );
    return [...m.entries()].map(([id, x]) => {
      const c = (catalogo.data ?? []).find((y) => y.id === id) as (IngredienteCatalogo & { receta_id?: string | null; rinde_receta?: number | null; sin_inventario?: boolean }) | undefined;
      const stock = Number(c?.stock_actual ?? 0);
      // El agua de la llave no se cuenta: nunca "falta".
      return { id, ...x, stock, falta: c?.sin_inventario ? 0 : Math.max(0, x.cantidad - stock), recetaId: c?.receta_id ?? null, rinde: Number(c?.rinde_receta ?? 0) };
    });
  }, [recetas, catalogo.data]);
  const enTanda = new Set(lineas.map((l) => l.receta_id));
  const sinAlcance = insumos.filter((i) => i.falta > 0.0005);
  const hacerPrimero = sinAlcance.filter((i) => i.recetaId && !enTanda.has(i.recetaId));
  const deBodega = sinAlcance.filter((i) => !i.recetaId);
  const agregarPreparacion = (i: (typeof insumos)[number]) => {
    const l: LineaPlan = {
      fecha_produccion: elegidas[0]?.fecha_produccion ?? hoyISO(),
      tipo: "subreceta",
      receta_id: i.recetaId!,
      nombre: i.nombre,
      cantidad: Math.ceil(i.falta),
      unidad: i.unidad,
      nivel: 1,
      eventos: [...new Map(elegidas.flatMap((x) => x.eventos.map((e) => [e.origen_id ?? e.evento_id, e] as const))).values()],
      producido: 0,
      base: i.rinde,
      en_nevera: null,
      iniciado_at: null,
      personas: null,
      en_curso: 0,
      produccion_id: null,
      tanda_id: null,
    };
    setExtras((xs) => [...xs, l]);
    setCant((c) => ({ ...c, [clave(l)]: String(Math.ceil(i.falta)) }));
  };
  const sinCantidad = lineas.every((l) => num(cant[clave(l)] ?? "0") <= 0);

  const empezar = useMutation({
    mutationFn: () =>
      empezarTanda(
        lineas
          .map((l, k) => ({
            receta_id: l.receta_id,
            fecha: l.fecha_produccion,
            unidad: l.unidad,
            cantidad: num(cant[clave(l)] ?? "0"),
            eventos: idsEvento(l),
            insumos: (recetas[k].data?.ingredientes ?? []).map((i) => ({ ingrediente_id: i.ingrediente_id, cantidad: i.cantidad_total })),
          }))
          .filter((x) => x.cantidad > 0),
        personas
      ),
    onSuccess: () => {
      toast.success("Tanda empezada: los insumos salieron del inventario");
      invalidar();
      onClose(true);
    },
    onError: (e) => toast.error("No se pudo empezar", { description: mensajeError(e) }),
  });
  const valido = lineas.some((l) => num(cant[clave(l)] ?? "0") > 0);

  return (
    <Dialog open onOpenChange={(o) => !o && onClose(false)}>
      <DialogContent className="max-h-[92vh] max-w-xl overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Empezar tanda</DialogTitle>
          <DialogDescription>Al empezar salen del inventario los insumos de la receta.</DialogDescription>
        </DialogHeader>
        <ul className="divide-y divide-border border-y border-border">
          {lineas.map((l) => (
            <li key={clave(l)} className="flex items-center gap-3 py-2.5">
              <span className="min-w-0 flex-1 text-[15px]">{l.nombre}</span>
              <Input
                className="h-11 w-28 text-right text-[15px] tabular-nums"
                inputMode="decimal"
                aria-label={`Cantidad de ${l.nombre}`}
                value={cant[clave(l)] ?? ""}
                onChange={(e) => setCant((c) => ({ ...c, [clave(l)]: e.target.value }))}
              />
              <span className="w-16 text-[13px] text-muted-foreground">{l.unidad}</span>
            </li>
          ))}
        </ul>
        <div className="flex flex-wrap items-center gap-2 text-[13px] text-muted-foreground">
          <span>Personas en la tanda</span>
          {[1, 2, 3, 4, 5, 6].map((n) => (
            <Button key={n} type="button" size="sm" variant={personas === n ? "default" : "outline"} className="h-11 w-11 p-0" onClick={() => setPersonas(n)}>{n}</Button>
          ))}
        </div>
        <div className="space-y-1">
          <p className="text-[13px] font-medium text-foreground">Insumos que salen {cargando && <Loader2 className="ml-1 inline h-3.5 w-3.5 animate-spin" />}</p>
          {hacerPrimero.length > 0 && (
            <div className="space-y-1 border-l-2 border-warning pl-2">
              <p className="flex items-center gap-1.5 text-[13px] font-medium text-foreground"><AlertTriangle className="h-3.5 w-3.5 text-warning" />Primero hay que hacer:</p>
              {hacerPrimero.map((i) => (
                <div key={i.id} className="flex items-center justify-between gap-2 text-[14px]">
                  <span>{i.nombre} <span className="tabular-nums text-muted-foreground">· faltan {formatCantidad(i.falta, i.unidad)} {i.unidad}</span></span>
                  <Button type="button" size="sm" variant="outline" className="h-11 shrink-0" onClick={() => agregarPreparacion(i)}>Agregar a la tanda</Button>
                </div>
              ))}
            </div>
          )}
          {deBodega.length > 0 && (
            <div className="space-y-0.5 border-l-2 border-warning pl-2 text-[13px] text-foreground">
              <p className="flex items-center gap-1.5 font-medium"><AlertTriangle className="h-3.5 w-3.5 text-warning" />No hay en inventario:</p>
              <ul>{deBodega.map((i) => <li key={i.id} className="tabular-nums">{i.nombre} · faltan {formatCantidad(i.falta, i.unidad)} {i.unidad}</li>)}</ul>
              <p className="text-muted-foreground">Se descuenta igual y queda en rojo hasta que llegue o se registre.</p>
            </div>
          )}
          <ul className="max-h-56 overflow-y-auto text-[13px]">
            {insumos.map((i) => (
              <li key={i.id} className={cn("flex justify-between gap-2 py-0.5", i.falta > 0.0005 && "text-warning")}>
                <span>{i.nombre}</span>
                <span className="tabular-nums">{formatCantidad(i.cantidad, i.unidad)} {i.unidad}</span>
              </li>
            ))}
            {!cargando && insumos.length === 0 && (
              <li className="text-muted-foreground">{sinCantidad ? "Escribe cuánto vas a preparar." : "Estas recetas no tienen insumos cargados."}</li>
            )}
          </ul>
        </div>
        <DialogFooter>
          <Button variant="ghost" onClick={() => onClose(false)}>Cancelar</Button>
          <Button className="h-12 px-6" disabled={!valido || cargando || empezar.isPending} onClick={() => empezar.mutate()}>
            {(cargando || empezar.isPending) && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
            {cargando ? "Calculando insumos…" : sinAlcance.length > 0 ? "Empezar igual" : "Empezar"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/** Una tanda en curso: cada plato se tacha con "Listo"; "Se dañó" repite. */
function TandaCard({ t, puede }: { t: TandaEnCurso; puede: boolean }) {
  const [ahora, setAhora] = useState(() => Date.now());
  useEffect(() => {
    const i = setInterval(() => setAhora(Date.now()), 30_000);
    return () => clearInterval(i);
  }, []);
  const [terminando, setTerminando] = useState<PlatoTanda | null>(null);
  const [repitiendo, setRepitiendo] = useState<PlatoTanda | null>(null);
  const invalidar = useInvalidar();
  const deshacer = useMutation({
    mutationFn: (p: PlatoTanda) => deshacerProduccion(p.produccion_id),
    onSuccess: () => {
      toast.success("Plato sacado de la tanda: los insumos volvieron al inventario");
      invalidar();
    },
    onError: (e) => toast.error("No se pudo deshacer", { description: mensajeError(e) }),
  });
  const hechos = t.platos.filter((p) => p.terminada).length;
  // QA3 · tanda olvidada: si pasa del doble de lo normal (o de 3 horas sin historia), se pregunta si ya salió.
  const recetas = t.platos.map((p) => p.receta_id);
  const tipicos = useQuery({ queryKey: ["minutos-tipicos", recetas.join(",")], queryFn: () => minutosTipicos(recetas), staleTime: 30 * 60_000 });
  const tipico = Math.max(0, ...recetas.map((r) => tipicos.data?.get(r) ?? 0));
  const lleva = minutosDesde(t.iniciada_at, ahora);
  const olvidada = hechos < t.platos.length && lleva > (tipico > 0 ? Math.max(2 * tipico, 30) : 180);
  return (
    <section className="space-y-2 border-l-4 border-warning bg-warning/5 px-4 py-3">
      {olvidada && (
        <p role="alert" className="flex items-start gap-2 rounded-md border border-warning bg-background px-3 py-2 text-[14px] font-medium text-foreground">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-warning" />
          ¿Ya salió? Esta tanda lleva {lleva} min{tipico > 0 ? ` y normalmente toma unos ${Math.round(tipico)}` : ""}. Toca «Listo» en lo que ya esté; si se queda abierta, los minutos de mano de obra quedan mal.
        </p>
      )}
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 className="flex items-center gap-2 text-[16px] font-semibold text-foreground">
          <Flame className="h-4 w-4 text-warning" />Tanda en curso · {minutosDesde(t.iniciada_at, ahora)} min
        </h2>
        <span className="text-[13px] text-muted-foreground">
          {hechos} de {t.platos.length} listos · {t.personas} {t.personas === 1 ? "persona" : "personas"}
        </span>
      </div>
      <ul className="divide-y divide-border">
        {t.platos.map((p) => (
          <li key={p.produccion_id} className="flex flex-wrap items-center gap-2 py-2">
            <span className={cn("min-w-0 flex-1 text-[16px]", p.terminada && "text-muted-foreground line-through")}>
              {p.nombre} <span className="text-[13px] tabular-nums text-muted-foreground">· {formatCantidad(p.terminada ? p.producida : p.cantidad, p.unidad)} {p.unidad}</span>
              {p.repeticiones > 0 && <span className="block text-[12.5px] text-warning">Se repitió {p.repeticiones === 1 ? "una vez" : `${p.repeticiones} veces`}</span>}
              {p.sin_stock && !p.terminada && <span className="block text-[12.5px] text-warning">Salió sin stock suficiente de algún insumo</span>}
            </span>
            {puede && !p.terminada && (
              <>
                <Button variant="ghost" className="h-12 gap-1 text-muted-foreground" onClick={() => setRepitiendo(p)}>
                  <RotateCcw className="h-4 w-4" />Se dañó
                </Button>
                {hechos === 0 && (
                  <Button
                    variant="ghost"
                    size="icon"
                    className="h-12 w-12 text-muted-foreground"
                    aria-label={`Sacar ${p.nombre} de la tanda`}
                    disabled={deshacer.isPending}
                    onClick={async () => {
                      if (await confirmar({ title: `¿Sacar ${p.nombre} de la tanda?`, description: "Los insumos vuelven al inventario.", confirmText: "Sacar" })) deshacer.mutate(p);
                    }}
                  >
                    <Undo2 className="h-4 w-4" />
                  </Button>
                )}
                <Button className="h-12 gap-1 px-5 text-[15px]" onClick={() => setTerminando(p)}>
                  <CheckCircle2 className="h-4 w-4" />Listo
                </Button>
              </>
            )}
          </li>
        ))}
      </ul>
      {terminando && <TerminarDialog p={terminando} onClose={() => setTerminando(null)} />}
      {repitiendo && <RepetirDialog p={repitiendo} onClose={() => setRepitiendo(null)} />}
    </section>
  );
}

/**
 * Tachar un plato de la tanda. QA3 #7 · "Salió" ya no viene lleno: "Salió lo planeado" no enseña nada;
 * "Lo pesé" sí enseña el rinde, y si cambia más de 20 % se pregunta antes de mover el costo de los platos.
 */
function TerminarDialog({ p, onClose }: { p: PlatoTanda; onClose: () => void }) {
  const invalidar = useInvalidar();
  const [pesando, setPesando] = useState(false);
  const [producida, setProducida] = useState("");
  const [merma, setMerma] = useState("");
  const esPreparacion = p.unidad !== "porciones";
  const guardar = useMutation({
    mutationFn: async ({ cant, pesado }: { cant: number; pesado: boolean }) => {
      if (pesado) {
        const imposible = salidaImposible(p.cantidad, cant, p.unidad);
        if (imposible) {
          toast.error("Esa cantidad no puede ser", { description: imposible });
          return false;
        }
        const aviso = avisoSalida(p.cantidad, cant, p.unidad);
        if (aviso && !(await confirmar({ title: "¿Seguro?", description: aviso, confirmText: "Sí, guardar" }))) return false;
      }
      const r = await terminarProduccion(p.produccion_id, cant, pesado ? num(merma) : 0, "", pesado);
      if (r?.pendiente && r.rinde_nuevo != null) {
        const ok = await confirmar({
          title: `${r.preparacion ?? p.nombre} rindió distinto`,
          description: `Con lo que pesaste, una receta completa da ${formatCantidad(r.rinde_nuevo, r.unidad)} ${r.unidad}; hasta hoy decía ${formatCantidad(r.rinde_antes ?? 0, r.unidad)}. ¿Actualizar el rinde? Cambia el costo de los platos que la llevan.`,
          confirmText: "Actualizar el rinde",
          cancelText: "Dejarlo como estaba",
        });
        if (ok) await aplicarRinde(p.produccion_id);
      }
      return true;
    },
    onSuccess: (ok) => {
      if (!ok) return;
      toast.success(`${p.nombre}: listo`);
      invalidar();
      onClose();
    },
    onError: (e) => toast.error("No se pudo guardar", { description: mensajeError(e) }),
  });
  const cantidadPlan = `${formatCantidad(p.cantidad, p.unidad)} ${p.unidad}`;
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-w-sm">
        <DialogHeader>
          <DialogTitle>{p.nombre}</DialogTitle>
          <DialogDescription>
            {pesando
              ? esPreparacion ? "Pesa lo que salió: entra a la nevera y con eso se aprende cuánto rinde." : "Cuenta cuántas porciones salieron."
              : `Se planearon ${cantidadPlan}.`}
          </DialogDescription>
        </DialogHeader>
        {!pesando ? (
          <div className="grid gap-2">
            <Button className="h-14 text-base" disabled={guardar.isPending} onClick={() => guardar.mutate({ cant: p.cantidad, pesado: false })}>
              {guardar.isPending && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}Salió lo planeado
            </Button>
            <Button variant="outline" className="h-14 text-base" disabled={guardar.isPending} onClick={() => setPesando(true)}>
              {esPreparacion ? "Lo pesé" : "Salió otra cantidad"}
            </Button>
          </div>
        ) : (
          <>
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1">
                <Label htmlFor="tp-prod" className="text-xs">Salió ({p.unidad})</Label>
                <Input id="tp-prod" autoFocus className="h-12 text-lg" inputMode="decimal" placeholder={formatCantidad(p.cantidad, p.unidad)} value={producida} onChange={(e) => setProducida(e.target.value)} />
              </div>
              <div className="space-y-1">
                <Label htmlFor="tp-merma" className="text-xs">{p.unidad === "porciones" ? "Porciones perdidas (opcional)" : `Merma pesada en ${p.unidad} (opcional)`}</Label>
                <Input id="tp-merma" className="h-12 text-lg" inputMode="decimal" placeholder="0" value={merma} onChange={(e) => setMerma(e.target.value)} />
              </div>
            </div>
            <p className="text-[12px] text-muted-foreground">La merma solo si se puede pesar (el remanente del chicharrón, sí; el agua de un jugo, no).</p>
          </>
        )}
        <DialogFooter>
          <Button variant="ghost" onClick={pesando ? () => setPesando(false) : onClose}>{pesando ? "Atrás" : "Cancelar"}</Button>
          {pesando && (
            <Button className="h-12 px-6" disabled={guardar.isPending || producida.trim() === ""} onClick={() => guardar.mutate({ cant: num(producida), pesado: true })}>
              {guardar.isPending && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}Guardar
            </Button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

const FRACCIONES: [number, string][] = [[1, "Toda"], [0.5, "La mitad"], [0.25, "Un cuarto"]];
const MOTIVOS: [string, string][] = [["danado", "Se dañó"], ["quemado", "Se quemó"], ["se_cayo", "Se cayó"]];

/** Imprevisto: se repite la receta (toda o una parte); sale otra vez del inventario y queda como merma. */
function RepetirDialog({ p, onClose }: { p: PlatoTanda; onClose: () => void }) {
  const invalidar = useInvalidar();
  const [fraccion, setFraccion] = useState(1);
  const [motivo, setMotivo] = useState("danado");
  const repetir = useMutation({
    mutationFn: () => repetirProduccion(p.produccion_id, fraccion, motivo, ""),
    onSuccess: () => {
      toast.success("Registrado: los insumos para repetir salieron del inventario");
      invalidar();
      onClose();
    },
    onError: (e) => toast.error("No se pudo registrar", { description: mensajeError(e) }),
  });
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-w-sm">
        <DialogHeader>
          <DialogTitle>Repetir {p.nombre}</DialogTitle>
          <DialogDescription>Salen otra vez los insumos de la receta y lo perdido queda como merma.</DialogDescription>
        </DialogHeader>
        <div className="space-y-3">
          <div className="space-y-1.5">
            <p className="text-[13px] text-muted-foreground">¿Cuánto se perdió?</p>
            <div className="flex gap-2">
              {FRACCIONES.map(([f, t]) => (
                <Button key={f} variant={fraccion === f ? "default" : "outline"} className="h-12 flex-1" onClick={() => setFraccion(f)}>{t}</Button>
              ))}
            </div>
          </div>
          <div className="space-y-1.5">
            <p className="text-[13px] text-muted-foreground">¿Qué pasó?</p>
            <div className="flex gap-2">
              {MOTIVOS.map(([k, t]) => (
                <Button key={k} variant={motivo === k ? "default" : "outline"} className="h-12 flex-1" onClick={() => setMotivo(k)}>{t}</Button>
              ))}
            </div>
          </div>
        </div>
        <DialogFooter>
          <Button variant="ghost" onClick={onClose}>Cancelar</Button>
          <Button className="h-12 px-6" disabled={repetir.isPending} onClick={() => repetir.mutate()}>
            {repetir.isPending && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}Repetir
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/** QA3 #20 · lo que ya salió hoy, con hora, quién y para qué evento. QA4 #1 · "Deshacer" por si se tocó "Listo" por error. */
function ProducidoHoy({ puede }: { puede: boolean }) {
  const dia = hoyISO();
  const invalidar = useInvalidar();
  const { data = [] } = useQuery({ queryKey: ["producido", dia], queryFn: () => producido(dia, dia), refetchInterval: 60_000 });
  const deshacer = useMutation({
    mutationFn: (id: string) => deshacerProduccion(id),
    onSuccess: () => {
      toast.success("Producción deshecha: los insumos y las reservas volvieron");
      invalidar();
    },
    onError: (e) => toast.error("No se pudo deshacer", { description: mensajeError(e) }),
  });
  if (data.length === 0) return null;
  return (
    <section className="space-y-1">
      <h2 className="flex items-center gap-2 text-[16px] font-semibold text-foreground"><CheckCircle2 className="h-4 w-4 text-primary" />Producido hoy</h2>
      <ul className="divide-y divide-border border-y border-border">
        {data.map((p) => (
          <li key={p.id} className="flex items-center justify-between gap-3 py-2 text-[14px]">
            <span className="min-w-0">
              {p.nombre}
              <span className="block text-[12.5px] text-muted-foreground">
                {[format(parseISO(p.terminada_at), "h:mm a"), p.quien, p.eventos, p.pesado ? "pesado" : null, p.merma ? `merma ${formatCantidad(p.merma, p.unidad)} ${p.unidad}` : null].filter(Boolean).join(" · ")}
              </span>
            </span>
            <span className="flex shrink-0 items-center gap-2">
              <span className="tabular-nums">{formatCantidad(p.cantidad, p.unidad)} {p.unidad}</span>
              {puede && (
                <Button
                  variant="outline"
                  size="sm"
                  className="h-10"
                  disabled={deshacer.isPending}
                  onClick={async () => {
                    if (
                      await confirmar({
                        title: `¿Deshacer ${p.nombre} (${formatCantidad(p.cantidad, p.unidad)} ${p.unidad})?`,
                        description: "Los insumos vuelven al inventario, lo producido sale del stock y las reservas del evento vuelven a quedar.",
                        confirmText: "Deshacer",
                        destructive: true,
                      })
                    )
                      deshacer.mutate(p.id);
                  }}
                >
                  <Undo2 className="mr-1 h-4 w-4" />Deshacer
                </Button>
              )}
            </span>
          </li>
        ))}
      </ul>
    </section>
  );
}

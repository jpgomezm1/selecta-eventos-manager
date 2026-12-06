import { useEffect, useMemo, useState } from "react";
import { CheckCircle2, Play, Square, X } from "lucide-react";
import { toast } from "sonner";
import { mensajeError } from "@/lib/errores";
import { Button } from "@/components/ui/button";
import { useCan } from "@/hooks/useCan";
import { RegistroProduccionDialog } from "@/components/Cocina/RegistroProduccionDialog";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { format, parseISO } from "date-fns";
import { es } from "date-fns/locale";
import { Layers, UtensilsCrossed } from "lucide-react";
import { EstadoError } from "@/components/EstadoError";
import { cancelarCronometro, iniciarProduccion, minutosDesde, planProduccion, type LineaPlan } from "@/integrations/supabase/apiCocina";
import { useParametro } from "@/hooks/useParametro";
import { formatNumero } from "@/lib/formato";

/**
 * Plan de producción (F2.3.3): por día de producción —no por día del evento—, lo que
 * hay que cocinar agrupado por receta, con las sub-recetas primero.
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
  const puedeRegistrar = can(["admin", "produccion", "cocina"]);
  const [registrando, setRegistrando] = useState<LineaPlan | null>(null);
  const dias = Number(useParametro("produccion_dias_antes", 2));
  const umbral = Number(useParametro("produccion_umbral_invitados", 200));
  const extra = Number(useParametro("produccion_dias_extra", 1));
  const { data = [], isLoading, error, refetch } = useQuery({
    queryKey: ["plan-produccion", fechaInicio, fechaFin],
    queryFn: () => planProduccion(fechaInicio, fechaFin),
    // Varias tablets en la cocina: el cronómetro de otro aparece solo.
    refetchInterval: 60_000,
  });

  const porDia = useMemo(() => {
    const m = new Map<string, LineaPlan[]>();
    for (const l of data) m.set(l.fecha_produccion, [...(m.get(l.fecha_produccion) ?? []), l]);
    return [...m.entries()];
  }, [data]);

  if (error) return <EstadoError titulo="No se pudo cargar el plan" error={error} onRetry={() => refetch()} />;
  if (isLoading) return <p className="py-10 text-center text-sm text-muted-foreground">Cargando plan…</p>;

  return (
    <div className="space-y-8">
      <p className="text-[12.5px] text-muted-foreground">
        Cada evento se produce {dias} {dias === 1 ? "día" : "días"} antes ({dias + extra} si tiene {umbral} invitados o más). Se cambia en Parámetros.
      </p>
      {porDia.length === 0 ? (
        <div className="border-y border-border px-6 py-10 text-center">
          <p className="text-[14px] font-medium text-foreground">Nada que producir en este rango</p>
          <p className="mt-0.5 text-[13px] text-muted-foreground">Solo cuentan los eventos confirmados, congelados o en ejecución.</p>
        </div>
      ) : (
        porDia.map(([fecha, lineas]) => {
          const subs = lineas.filter((l) => l.tipo !== "plato");
          const platos = lineas.filter((l) => l.tipo !== "subreceta");
          const eventos = new Map(lineas.flatMap((l) => l.eventos.map((e) => [e.evento_id, e] as const)));
          return (
            <section key={fecha} className="space-y-3">
              <div>
                <h2 className="inline-block text-[15px] font-semibold text-foreground first-letter:uppercase">{format(parseISO(fecha), "EEEE d 'de' MMMM", { locale: es })}</h2>
                <p className="text-[13px] text-muted-foreground">
                  para {[...eventos.values()].map((e) => `${e.evento} (${format(parseISO(e.fecha), "d MMM", { locale: es })})`).join(" · ")}
                </p>
              </div>
              <div className="grid gap-x-10 gap-y-5 md:grid-cols-2">
                <Seccion titulo="Preparaciones primero" icono={<Layers className="h-4 w-4" />} lineas={subs} vacio="Sin preparaciones" onOpen={onOpen} onRegistrar={puedeRegistrar ? setRegistrando : undefined} />
                <Seccion titulo="Platos" icono={<UtensilsCrossed className="h-4 w-4" />} lineas={platos} vacio="Sin platos" onOpen={onOpen} onRegistrar={puedeRegistrar ? setRegistrando : undefined} />
              </div>
            </section>
          );
        })
      )}
      {registrando && <RegistroProduccionDialog linea={registrando} onClose={() => setRegistrando(null)} />}
    </div>
  );
}

function Seccion({
  titulo,
  icono,
  lineas,
  vacio,
  onOpen,
  onRegistrar,
}: {
  titulo: string;
  icono: React.ReactNode;
  lineas: LineaPlan[];
  vacio: string;
  onOpen: (recetaId: string, cantidad: number, nombre: string, unidad: string, base?: number) => void;
  onRegistrar?: (l: LineaPlan) => void;
}) {
  return (
    <div className="space-y-1">
      <p className="flex items-center gap-2 pb-1 text-[12.5px] font-medium text-muted-foreground">{icono}{titulo}</p>
      {lineas.length === 0 ? (
        <p className="border-t border-border py-3 text-[12.5px] text-muted-foreground">{vacio}</p>
      ) : (
        lineas.map((l) => <FilaPlan key={`${l.receta_id}-${l.unidad}`} l={l} onOpen={onOpen} onRegistrar={onRegistrar} />)
      )}
    </div>
  );
}

/** Una línea del plan: Empezar arranca el cronómetro; Terminar abre el registro con los minutos medidos. */
function FilaPlan({
  l,
  onOpen,
  onRegistrar,
}: {
  l: LineaPlan;
  onOpen: (recetaId: string, cantidad: number, nombre: string, unidad: string, base?: number) => void;
  onRegistrar?: (l: LineaPlan) => void;
}) {
  const qc = useQueryClient();
  const [ahora, setAhora] = useState(() => Date.now());
  useEffect(() => {
    if (!l.iniciado_at) return;
    const t = setInterval(() => setAhora(Date.now()), 30_000);
    return () => clearInterval(t);
  }, [l.iniciado_at]);
  const refrescar = () => qc.invalidateQueries({ queryKey: ["plan-produccion"] });
  const empezar = useMutation({
    mutationFn: () => iniciarProduccion(l, 1),
    onSuccess: refrescar,
    onError: (e) => toast.error("No se pudo empezar", { description: mensajeError(e) }),
  });
  const cancelar = useMutation({
    mutationFn: () => cancelarCronometro(l),
    onSuccess: refrescar,
    onError: (e) => toast.error("No se pudo cancelar", { description: mensajeError(e) }),
  });

  const listo = l.producido >= l.cantidad * 0.98;
  const nevera = l.en_nevera != null && l.en_nevera > 0 ? l.en_nevera : 0;
  const falta = Math.max(0, l.cantidad - l.producido - nevera);
  return (
    <div className="flex items-center gap-1 border-t border-border">
      <button
        type="button"
        className="flex min-h-[52px] min-w-0 flex-1 items-center justify-between gap-3 px-1 py-2 text-left text-sm hover:bg-muted/40 active:bg-muted/60"
        onClick={() => onOpen(l.receta_id, l.cantidad, l.nombre, l.unidad, l.unidad === "porciones" ? undefined : l.base)}
      >
        <span className="min-w-0">
          {listo && <CheckCircle2 className="mr-1 inline h-3.5 w-3.5 text-primary" aria-label="Producido" />}
          {l.nombre}
          {l.eventos.length > 1 && <span className="ml-2 text-[12px] text-muted-foreground">{l.eventos.length} eventos</span>}
          {l.producido > 0 && !listo && <span className="block text-[12px] text-warning">van {formatNumero(l.producido)} de {formatNumero(l.cantidad)}</span>}
          {l.en_nevera != null && !listo && (
            <span className="block text-[12px] text-muted-foreground">
              En nevera {formatNumero(nevera)} {l.unidad}
              {nevera > 0 && (falta > 0 ? ` · hacer ${formatNumero(falta)}` : " · alcanza")}
            </span>
          )}
          {l.iniciado_at && (
            <span className="block text-[12px] font-medium text-primary">
              En curso · {minutosDesde(l.iniciado_at, ahora)} min
            </span>
          )}
        </span>
        <span className="shrink-0 tabular-nums">{formatNumero(l.cantidad)} {l.unidad}</span>
      </button>
      {onRegistrar && !listo && (
        l.iniciado_at ? (
          <>
            <Button size="sm" className="h-11 shrink-0 gap-1 sm:h-9" onClick={() => onRegistrar(l)}>
              <Square className="h-3.5 w-3.5" />Terminar
            </Button>
            <Button size="sm" variant="ghost" className="h-11 w-11 shrink-0 p-0 text-muted-foreground sm:h-9 sm:w-9" aria-label="Cancelar cronómetro" disabled={cancelar.isPending} onClick={() => cancelar.mutate()}>
              <X className="h-4 w-4" />
            </Button>
          </>
        ) : (
          <>
            <Button size="sm" variant="outline" className="h-11 shrink-0 gap-1 sm:h-9" disabled={empezar.isPending} onClick={() => empezar.mutate()}>
              <Play className="h-3.5 w-3.5" />Empezar
            </Button>
            <Button size="sm" variant="ghost" className="h-11 shrink-0 text-primary sm:h-9" onClick={() => onRegistrar(l)}>Registrar</Button>
          </>
        )
      )}
    </div>
  );
}

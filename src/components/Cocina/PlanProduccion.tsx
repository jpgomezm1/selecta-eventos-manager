import { useMemo, useState } from "react";
import { CheckCircle2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useCan } from "@/hooks/useCan";
import { RegistroProduccionDialog } from "@/components/Cocina/RegistroProduccionDialog";
import { useQuery } from "@tanstack/react-query";
import { format, parseISO } from "date-fns";
import { es } from "date-fns/locale";
import { Layers, UtensilsCrossed } from "lucide-react";
import { Card } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { EstadoError } from "@/components/EstadoError";
import { planProduccion, type LineaPlan } from "@/integrations/supabase/apiCocina";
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
  onOpen: (recetaId: string, cantidad: number, nombre: string, unidad: string) => void;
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
  });

  const porDia = useMemo(() => {
    const m = new Map<string, LineaPlan[]>();
    for (const l of data) m.set(l.fecha_produccion, [...(m.get(l.fecha_produccion) ?? []), l]);
    return [...m.entries()];
  }, [data]);

  if (error) return <EstadoError titulo="No se pudo cargar el plan" error={error} onRetry={() => refetch()} />;
  if (isLoading) return <p className="py-10 text-center text-sm text-muted-foreground">Cargando plan…</p>;

  return (
    <div className="space-y-5">
      <p className="text-xs text-muted-foreground">
        Cada evento se produce {dias} {dias === 1 ? "día" : "días"} antes ({dias + extra} si tiene {umbral} invitados o más). Se cambia en Parámetros.
      </p>
      {porDia.length === 0 ? (
        <div className="rounded-lg border border-dashed border-border bg-card px-6 py-16 text-center">
          <p className="font-serif text-[20px]">Nada que producir en este rango</p>
          <p className="mt-2 text-[13px] italic text-muted-foreground">Solo cuentan los eventos confirmados, congelados o en ejecución.</p>
        </div>
      ) : (
        porDia.map(([fecha, lineas]) => {
          const subs = lineas.filter((l) => l.tipo !== "plato");
          const platos = lineas.filter((l) => l.tipo !== "subreceta");
          const eventos = new Map(lineas.flatMap((l) => l.eventos.map((e) => [e.evento_id, e] as const)));
          return (
            <Card key={fecha} className="overflow-hidden">
              <div className="flex flex-wrap items-center gap-3 border-b border-border bg-muted/30 px-4 py-3">
                <span className="inline-block font-medium first-letter:uppercase">{format(parseISO(fecha), "EEEE d 'de' MMMM", { locale: es })}</span>
                <span className="text-xs text-muted-foreground">
                  para {[...eventos.values()].map((e) => `${e.evento} (${format(parseISO(e.fecha), "d MMM", { locale: es })})`).join(" · ")}
                </span>
              </div>
              <div className="grid gap-0 md:grid-cols-2 md:divide-x md:divide-border">
                <Seccion titulo="Sub-recetas primero" icono={<Layers className="h-4 w-4" />} lineas={subs} vacio="Sin sub-recetas" onOpen={onOpen} onRegistrar={puedeRegistrar ? setRegistrando : undefined} />
                <Seccion titulo="Platos" icono={<UtensilsCrossed className="h-4 w-4" />} lineas={platos} vacio="Sin platos" onOpen={onOpen} onRegistrar={puedeRegistrar ? setRegistrando : undefined} />
              </div>
            </Card>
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
  onOpen: (recetaId: string, cantidad: number, nombre: string, unidad: string) => void;
  onRegistrar?: (l: LineaPlan) => void;
}) {
  return (
    <div className="space-y-1 p-4">
      <p className="kicker flex items-center gap-2 text-muted-foreground">{icono}{titulo}</p>
      {lineas.length === 0 ? (
        <p className="text-xs text-muted-foreground">{vacio}</p>
      ) : (
        lineas.map((l) => {
          const listo = l.producido >= l.cantidad * 0.98;
          return (
            <div key={l.receta_id} className="flex items-center gap-2">
              <button
                type="button"
                className="flex min-w-0 flex-1 items-center justify-between gap-3 rounded-md px-2 py-1.5 text-left text-sm hover:bg-muted/50"
                onClick={() => onOpen(l.receta_id, l.cantidad, l.nombre, l.unidad)}
              >
                <span className="min-w-0">
                  {listo && <CheckCircle2 className="mr-1 inline h-3.5 w-3.5 text-primary" aria-label="Producido" />}
                  {l.nombre}
                  {l.eventos.length > 1 && <Badge variant="outline" className="ml-2 font-normal">{l.eventos.length} eventos</Badge>}
                  {l.producido > 0 && !listo && <span className="block text-xs text-warning">van {formatNumero(l.producido)} de {formatNumero(l.cantidad)}</span>}
                </span>
                <span className="shrink-0 tabular-nums">{formatNumero(l.cantidad)} {l.unidad}</span>
              </button>
              {onRegistrar && !listo && (
                <Button size="sm" variant="outline" className="h-8 shrink-0" onClick={() => onRegistrar(l)}>Registrar</Button>
              )}
            </div>
          );
        })
      )}
    </div>
  );
}

import { useMemo } from "react";
import { Link, useParams } from "react-router-dom";
import { useMutation, useQueries, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { AlertTriangle, ArrowLeft, Check, MapPin } from "lucide-react";
import { Button } from "@/components/ui/button";
import { EstadoError } from "@/components/EstadoError";
import { alistamientoDetalle, bandejaBodega, guardarAlistamiento, type ItemAlistamiento } from "@/integrations/supabase/apiBodega";
import { useCan } from "@/hooks/useCan";
import { mensajeError } from "@/lib/errores";
import { formatFecha, formatFechaLarga, formatNumero } from "@/lib/formato";
import { cn } from "@/lib/utils";

interface Linea {
  solicitudId: string;
  evento: string;
  fechaEvento: string;
  item: ItemAlistamiento;
}

/**
 * Recorrido #71 · alistar junto lo que sale el mismo día: cada pieza con el total de todos los
 * eventos y el reparto por evento. "Completo" marca lo de un evento; "Todo" marca todos. Si algo
 * no alcanza, se anota desde el alistamiento del evento (ahí se dice si está roto).
 */
export default function AlistamientoDiaPage() {
  const { fecha = "" } = useParams();
  const qc = useQueryClient();
  const can = useCan();
  const puede = can(["admin", "bodega"]);
  const bandeja = useQuery({ queryKey: ["bodega-bandeja"], queryFn: bandejaBodega });
  const sols = (bandeja.data ?? []).filter((s) => s.fecha_salida === fecha && ["pendiente", "en_alistamiento", "lista"].includes(s.estado));
  const detalles = useQueries({
    queries: sols.map((s) => ({ queryKey: ["bodega-alistamiento", s.id], queryFn: () => alistamientoDetalle(s.id) })),
  });

  const piezas = useMemo(() => {
    const m = new Map<string, Linea[]>();
    sols.forEach((s, k) =>
      (detalles[k]?.data ?? []).forEach((item) =>
        m.set(item.menaje_id, [...(m.get(item.menaje_id) ?? []), { solicitudId: s.id, evento: s.nombre_evento, fechaEvento: s.fecha_evento, item }])
      )
    );
    return Array.from(m.values()).sort(
      (a, b) => (a[0].item.ubicacion ?? "~").localeCompare(b[0].item.ubicacion ?? "~") || a[0].item.nombre.localeCompare(b[0].item.nombre)
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [bandeja.data, ...detalles.map((d) => d.data)]);

  const guardar = useMutation({
    mutationFn: async (lineas: Linea[]) => {
      for (const l of lineas) await guardarAlistamiento(l.solicitudId, l.item.menaje_id, l.item.cantidad_pedida);
    },
    onSuccess: (_d, lineas) => {
      new Set(lineas.map((l) => l.solicitudId)).forEach((id) => {
        qc.invalidateQueries({ queryKey: ["bodega-alistamiento", id] });
        qc.invalidateQueries({ queryKey: ["bodega-solicitud", id] });
      });
      qc.invalidateQueries({ queryKey: ["bodega-bandeja"] });
    },
    onError: (e) => toast.error("No se pudo guardar", { description: mensajeError(e) }),
  });

  if (bandeja.error) return <EstadoError titulo="No se pudo cargar la bodega" error={bandeja.error} onRetry={() => bandeja.refetch()} />;
  const cargando = bandeja.isLoading || detalles.some((d) => d.isLoading);
  const pendientes = piezas.filter((ls) => ls.some((l) => l.item.cantidad_alistada == null)).length;

  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <Button asChild variant="ghost" size="sm" className="-ml-2 -mt-2 h-9 gap-1.5 text-[12.5px] text-muted-foreground">
        <Link to="/bodega"><ArrowLeft className="h-3.5 w-3.5" />Solicitudes</Link>
      </Button>
      <header className="space-y-1 border-b border-border pb-4">
        <h1 className="font-serif text-[26px] leading-tight text-foreground first-letter:uppercase">Sale {formatFechaLarga(fecha)}</h1>
        <p className="text-[13px] text-muted-foreground">
          {sols.length} {sols.length === 1 ? "evento" : "eventos"} · {piezas.length} piezas distintas · {pendientes} por alistar
        </p>
        <ul className="flex flex-wrap gap-x-4 text-[12.5px]">
          {sols.map((s) => (
            <li key={s.id}><Link className="text-primary hover:underline" to={`/bodega/alistamiento/${s.id}`}>{s.nombre_evento}</Link></li>
          ))}
        </ul>
      </header>

      {cargando ? (
        <p className="py-10 text-center text-sm text-muted-foreground">Cargando…</p>
      ) : piezas.length === 0 ? (
        <p className="py-10 text-center text-sm text-muted-foreground">Nada por alistar ese día.</p>
      ) : (
        <ul>
          {piezas.map((ls) => {
            const i = ls[0].item;
            const total = ls.reduce((a, l) => a + l.item.cantidad_pedida, 0);
            const faltan = ls.filter((l) => l.item.cantidad_alistada == null);
            const cortos = ls.filter((l) => l.item.cantidad_alistada != null && l.item.cantidad_alistada < l.item.cantidad_pedida);
            return (
              <li key={i.menaje_id} className="space-y-2 border-b border-border py-4">
                <div className="flex items-start gap-3">
                  <div className="min-w-0 flex-1">
                    <p className="text-[16px] font-medium text-foreground">{i.nombre}</p>
                    {i.ubicacion && <p className="flex items-center gap-1 text-[13px] text-muted-foreground"><MapPin className="h-3.5 w-3.5" />{i.ubicacion}</p>}
                  </div>
                  <p className="text-right text-[22px] font-semibold leading-none tabular-nums">{formatNumero(total)}</p>
                </div>
                <ul className="space-y-1">
                  {ls.map((l) => {
                    const al = l.item.cantidad_alistada;
                    const corto = al != null && al < l.item.cantidad_pedida;
                    return (
                      <li key={l.solicitudId} className="flex items-center gap-2 text-[13px]">
                        <span className="min-w-0 flex-1 truncate text-muted-foreground">{l.evento} · {formatFecha(l.fechaEvento)}</span>
                        <span className="tabular-nums">{formatNumero(l.item.cantidad_pedida)}</span>
                        {al != null ? (
                          <span className={cn("flex w-28 items-center justify-end gap-1 tabular-nums", corto ? "text-warning" : "text-primary")}>
                            {corto ? <AlertTriangle className="h-3.5 w-3.5" /> : <Check className="h-3.5 w-3.5" />}
                            {formatNumero(al)} listas
                          </span>
                        ) : puede ? (
                          <Button size="sm" variant="secondary" className="h-8 w-28" disabled={guardar.isPending} onClick={() => guardar.mutate([l])}>Completo</Button>
                        ) : (
                          <span className="w-28 text-right text-muted-foreground">Pendiente</span>
                        )}
                      </li>
                    );
                  })}
                </ul>
                {puede && faltan.length > 1 && (
                  <Button className="h-10 w-full" disabled={guardar.isPending} onClick={() => guardar.mutate(faltan)}>
                    <Check className="mr-1.5 h-4 w-4" />Todo completo ({formatNumero(faltan.reduce((a, l) => a + l.item.cantidad_pedida, 0))})
                  </Button>
                )}
                {cortos.length > 0 && <p className="text-[12.5px] text-warning">Con faltante en {cortos.map((c) => c.evento).join(", ")}.</p>}
              </li>
            );
          })}
        </ul>
      )}
      <p className="text-[12.5px] text-muted-foreground">
        Si de algo hay menos, ábrelo en el alistamiento del evento para anotar cuántas y por qué (lo roto sale del inventario).
      </p>
    </div>
  );
}

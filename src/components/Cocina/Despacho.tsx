import { useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { format } from "date-fns";
import { es } from "date-fns/locale";
import { Loader2, Truck, Undo2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { despachar, despachoEvento, deshacerDespacho, type EventoProduccion, type GrupoDespacho, type LineaDespacho } from "@/integrations/supabase/apiCocina";
import { useCan } from "@/hooks/useCan";
import { confirmar } from "@/lib/confirmar";
import { parseLocalDate } from "@/lib/dateLocal";
import { mensajeError } from "@/lib/errores";
import { formatCantidad } from "@/lib/formato";
import { cn } from "@/lib/utils";

const GRUPOS: [GrupoDespacho, string, string][] = [
  ["plato", "Platos terminados", "Salen listos de la cocina."],
  ["preparacion", "Preparaciones", "Salsas y bases para lo que se termina allá."],
  ["crudo", "Crudo para terminar allá", "Insumos de los platos que se cocinan en el evento."],
  ["bodega", "De bodega", "Bebidas y lo que no pasa por cocina."],
];
const clave = (l: LineaDespacho) => `${l.grupo}|${l.item_id}`;
const num = (s: string) => Number(s.replace(",", ".")) || 0;

/** QA3 #12 · la bodega de alimentos (la 10A) despacha a cada evento todo lo que necesita. */
export default function Despacho({ eventos }: { eventos: EventoProduccion[] }) {
  if (eventos.length === 0) return <p className="py-10 text-center text-[14px] text-muted-foreground">No hay eventos en estos días.</p>;
  return (
    <div className="space-y-10 pb-20">
      <p className="text-[12.5px] text-muted-foreground">
        Lo que sale de la 10A para cada evento, según dónde marcó producción cada plato (pestaña «Por evento»). Al marcarlo como despachado,
        lo que no es plato terminado se descuenta del inventario.
      </p>
      {eventos.map((ev) => <DespachoEvento key={ev.id} evento={ev} />)}
    </div>
  );
}

function DespachoEvento({ evento }: { evento: EventoProduccion }) {
  const qc = useQueryClient();
  const puede = useCan()(["admin", "bodega_alimentos", "produccion"]);
  const { data = [], isLoading } = useQuery({ queryKey: ["despacho-evento", evento.id], queryFn: () => despachoEvento(evento.id) });
  const [elegidas, setElegidas] = useState<Record<string, string>>({});
  const pendiente = (l: LineaDespacho) => Math.max(0, l.cantidad - l.despachado);
  const listos = data.filter((l) => pendiente(l) === 0).length;
  const fecha = parseLocalDate(evento.fecha_evento);
  const items = useMemo(
    () => data.filter((l) => elegidas[clave(l)] != null).map((l) => ({ grupo: l.grupo, item_id: l.item_id, cantidad: num(elegidas[clave(l)]) })).filter((x) => x.cantidad > 0),
    [data, elegidas]
  );
  const refrescar = () => ["despacho-evento", "ingredientes-catalogo"].forEach((k) => qc.invalidateQueries({ queryKey: [k] }));

  const guardar = useMutation({
    mutationFn: () => despachar(evento.id, items),
    onSuccess: (n) => {
      toast.success(`${n} ${n === 1 ? "renglón despachado" : "renglones despachados"} a ${evento.nombre_evento}`);
      setElegidas({});
      refrescar();
    },
    onError: (e) => toast.error("No se pudo despachar", { description: mensajeError(e) }),
  });
  const deshacer = useMutation({
    mutationFn: (l: LineaDespacho) => deshacerDespacho(evento.id, l.grupo, l.item_id),
    onSuccess: () => refrescar(),
    onError: (e) => toast.error("No se pudo deshacer", { description: mensajeError(e) }),
  });

  return (
    <section className="space-y-3">
      <header className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 className="text-[16px] font-semibold text-foreground">
          {evento.nombre_evento}
          <span className="ml-2 text-[13px] font-normal text-muted-foreground first-letter:uppercase">{fecha ? format(fecha, "EEEE d 'de' MMMM", { locale: es }) : evento.fecha_evento}</span>
        </h2>
        {data.length > 0 && <span className={cn("text-[13px] tabular-nums", listos === data.length ? "text-primary" : "text-muted-foreground")}>{listos} de {data.length} listos</span>}
      </header>
      {isLoading ? (
        <p className="text-[13px] text-muted-foreground">Cargando…</p>
      ) : data.length === 0 ? (
        <p className="border-t border-border py-3 text-[13px] text-muted-foreground">Este evento no tiene menú.</p>
      ) : (
        GRUPOS.map(([g, titulo, ayuda]) => {
          const lineas = data.filter((l) => l.grupo === g);
          if (lineas.length === 0) return null;
          return (
            <div key={g} className="space-y-1">
              <p className="text-[12.5px] font-medium text-muted-foreground">{titulo} <span className="font-normal">· {ayuda}</span></p>
              <ul className="border-b border-border">
                {lineas.map((l) => {
                  const k = clave(l);
                  const falta = pendiente(l);
                  const elegida = elegidas[k] != null;
                  // QA4 #20 · compara con lo que se va a despachar (lo escrito), no solo con lo planeado.
                  const sale = elegida ? num(elegidas[k]) : falta;
                  const corto = l.stock != null && sale > 0 && l.stock < sale;
                  return (
                    <li key={k} className={cn("flex min-h-[56px] flex-wrap items-center gap-2 border-t border-border py-2", elegida && "bg-primary/5")}>
                      {puede && falta > 0 ? (
                        <Checkbox
                          className="ml-1 h-6 w-6"
                          checked={elegida}
                          aria-label={`Despachar ${l.nombre}`}
                          onCheckedChange={(c) =>
                            setElegidas((x) => {
                              const n = { ...x };
                              if (c) n[k] = formatCantidad(falta, l.unidad);
                              else delete n[k];
                              return n;
                            })
                          }
                        />
                      ) : (
                        <span className="ml-1 w-6" />
                      )}
                      <span className={cn("min-w-0 flex-1 text-[15px]", falta === 0 && "text-muted-foreground line-through")}>
                        {l.nombre}
                        {l.despachado > 0 && (
                          <span className="block text-[12.5px] text-muted-foreground no-underline">
                            Salió {formatCantidad(l.despachado, l.unidad)} {l.unidad}
                            {l.quien && ` · ${l.quien}`}
                            {l.ultimo_at && ` · ${format(new Date(l.ultimo_at), "d MMM h:mm a", { locale: es })}`}
                          </span>
                        )}
                        {corto && (
                          <span className="block text-[12.5px] text-destructive">
                            {l.stock! <= 0 ? "No hay en inventario" : `En inventario hay ${formatCantidad(l.stock!, l.unidad)} ${l.unidad}`}
                          </span>
                        )}
                      </span>
                      {elegida ? (
                        <Input
                          className="h-11 w-28 text-right tabular-nums"
                          inputMode="decimal"
                          aria-label={`Cantidad de ${l.nombre}`}
                          value={elegidas[k]}
                          onChange={(e) => setElegidas((x) => ({ ...x, [k]: e.target.value }))}
                        />
                      ) : (
                        <span className="shrink-0 tabular-nums text-muted-foreground">{formatCantidad(falta > 0 ? falta : l.cantidad, l.unidad)} {l.unidad}</span>
                      )}
                      {puede && l.despachado > 0 && (
                        <Button
                          variant="ghost"
                          size="icon"
                          className="h-11 w-11 shrink-0 text-muted-foreground"
                          aria-label={`Deshacer el despacho de ${l.nombre}`}
                          disabled={deshacer.isPending}
                          onClick={async () => {
                            if (await confirmar({ title: `¿Deshacer el despacho de ${l.nombre}?`, description: "Vuelve a quedar pendiente y, si salió del inventario, regresa.", confirmText: "Deshacer" })) deshacer.mutate(l);
                          }}
                        >
                          <Undo2 className="h-4 w-4" />
                        </Button>
                      )}
                    </li>
                  );
                })}
              </ul>
            </div>
          );
        })
      )}
      {puede && items.length > 0 && (
        <div className="flex justify-end">
          <Button className="h-12 gap-2 px-6" disabled={guardar.isPending} onClick={() => guardar.mutate()}>
            {guardar.isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : <Truck className="h-4 w-4" />}
            Despachar {items.length}
          </Button>
        </div>
      )}
    </section>
  );
}

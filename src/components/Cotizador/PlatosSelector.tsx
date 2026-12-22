import { useCallback, useMemo, useState } from "react";
import { Minus, Plus, Search, Sparkles, X } from "lucide-react";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import type { PlatoCatalogo } from "@/types/cotizador";
import { armarCarta, filtrarCarta } from "@/lib/cartaPlatos";
import { formatCOP } from "@/lib/formato";
import { cn } from "@/lib/utils";
import { PedirPlatoDialog } from "./PedirPlatoDialog";

type Props = {
  data: PlatoCatalogo[];
  onAdd: (p: PlatoCatalogo) => void;
  itemsSeleccionados: { plato_id: string; cantidad: number }[];
  onQtyChange: (id: string, qty: number) => void;
  /** Se conserva por compatibilidad; la carta siempre se muestra como lista por secciones. */
  viewMode?: "grid" | "list";
};

/**
 * Carta visual del portafolio (pedido del dueño): todos los platos agrupados en secciones con orden de menú,
 * con buscador, saltos por sección y "solo lo elegido". Cada fila: nombre, categoría del recetario, precio y
 * la cantidad. Pensada para PC y celular.
 */
export function PlatosSelector({ data, onAdd, itemsSeleccionados, onQtyChange }: Props) {
  const [q, setQ] = useState("");
  const [soloElegidos, setSoloElegidos] = useState(false);
  const [pedir, setPedir] = useState(false);
  const categorias = useMemo(
    () => [...new Set(data.map((p) => p.categoria).filter((c): c is string => !!c))].sort((a, b) => a.localeCompare(b, "es")),
    [data]
  );

  const cantidad = useCallback(
    (id: string) => itemsSeleccionados.find((x) => x.plato_id === id)?.cantidad ?? 0,
    [itemsSeleccionados]
  );

  const carta = useMemo(() => {
    let platos = filtrarCarta(data, q);
    if (soloElegidos) platos = platos.filter((p) => cantidad(p.id) > 0);
    return armarCarta(platos);
  }, [data, q, soloElegidos, cantidad]);

  const elegidos = itemsSeleccionados.filter((i) => i.cantidad > 0);
  const porciones = elegidos.reduce((s, i) => s + i.cantidad, 0);
  const total = elegidos.reduce((s, i) => s + Number(data.find((p) => p.id === i.plato_id)?.precio ?? 0) * i.cantidad, 0);

  const ir = (clave: string) => document.getElementById(`carta-${clave}`)?.scrollIntoView({ behavior: "smooth", block: "start" });

  return (
    <div className="space-y-4">
      {/* Barra fija: buscador, resumen y secciones */}
      <div className="sticky top-0 z-10 -mx-1 space-y-3 bg-background/95 px-1 pb-3 pt-1 backdrop-blur">
        <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
          <div className="relative flex-1">
            <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
            <Input
              placeholder="Buscar en el portafolio…"
              value={q}
              onChange={(e) => setQ(e.target.value)}
              className="pl-9"
              aria-label="Buscar platos"
            />
            {q && (
              <button
                type="button"
                aria-label="Borrar búsqueda"
                onClick={() => setQ("")}
                className="absolute right-2 top-1/2 -translate-y-1/2 rounded p-1 text-muted-foreground hover:text-foreground"
              >
                <X className="h-4 w-4" />
              </button>
            )}
          </div>
          <Button type="button" variant="outline" onClick={() => setPedir(true)} className="h-10 shrink-0">
            <Sparkles className="mr-1.5 h-4 w-4" />
            Pedir plato nuevo
          </Button>
          <button
            type="button"
            onClick={() => setSoloElegidos((v) => !v)}
            aria-pressed={soloElegidos}
            className={cn(
              "h-10 shrink-0 rounded-md border px-3 text-sm transition-colors",
              soloElegidos ? "border-primary bg-primary text-primary-foreground" : "border-input hover:bg-muted/60"
            )}
          >
            Solo lo elegido{elegidos.length ? ` (${elegidos.length})` : ""}
          </button>
        </div>
        <div className="flex items-center justify-between gap-3 text-[13px]">
          <nav className="flex gap-1 overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden" aria-label="Secciones de la carta">
            {carta.map((s) => (
              <button
                key={s.clave}
                type="button"
                onClick={() => ir(s.clave)}
                className="shrink-0 rounded-full px-2.5 py-1 text-muted-foreground hover:bg-muted hover:text-foreground"
              >
                {s.titulo}
              </button>
            ))}
          </nav>
          {porciones > 0 && (
            <span className="hidden shrink-0 tabular-nums text-foreground sm:inline">
              {porciones.toLocaleString("es-CO")} porciones · {formatCOP(total)}
            </span>
          )}
        </div>
      </div>

      {carta.length === 0 ? (
        <div className="py-12 text-center">
          <p className="font-serif text-lg">No hay platos {soloElegidos ? "elegidos" : "con esa búsqueda"}</p>
          {!soloElegidos && q.trim() && (
            <Button variant="outline" className="mt-3" onClick={() => setPedir(true)}>
              <Sparkles className="mr-1.5 h-4 w-4" />
              Pedir «{q.trim()}» como plato nuevo
            </Button>
          )}
          <Button
            variant="link"
            onClick={() => {
              setQ("");
              setSoloElegidos(false);
            }}
          >
            Ver toda la carta
          </Button>
        </div>
      ) : (
        <div className="space-y-10">
          {carta.map((s) => (
            <section key={s.clave} id={`carta-${s.clave}`} className="scroll-mt-32">
              <div className="mb-1 flex items-baseline justify-between border-b border-border pb-2">
                <h3 className="font-serif text-xl tracking-tight text-foreground">{s.titulo}</h3>
                <span className="text-[12px] tabular-nums text-muted-foreground">{s.platos.length}</span>
              </div>
              <ul className="divide-y divide-border">
                {s.platos.map((plato) => {
                  const qty = cantidad(plato.id);
                  const precio = Number(plato.precio);
                  return (
                    <li key={plato.id} className={cn("flex items-center gap-3 py-2.5", qty > 0 && "bg-primary/5 -mx-2 px-2 rounded-md")}>
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-[14px] text-foreground">
                          {plato.nombre}
                          {plato.receta_por_confirmar && (
                            <span className="ml-1.5 text-[11px] text-warning" title="Plato a pedido: cocina aún no confirma la receta">
                              receta por confirmar
                            </span>
                          )}
                        </p>
                        <p className="text-[12px] text-muted-foreground">
                          {plato.categoria ?? "Sin categoría"}
                          {plato.tipo_menu !== "Menu General" ? " · personalizable" : ""}
                        </p>
                      </div>
                      <span className="shrink-0 text-[13px] tabular-nums text-muted-foreground">
                        {precio > 0 ? formatCOP(precio) : "Sin precio"}
                      </span>
                      {qty > 0 ? (
                        <div className="flex shrink-0 items-center gap-1">
                          <Button
                            aria-label={`Una porción menos de ${plato.nombre}`}
                            variant="outline"
                            size="sm"
                            className="h-9 w-9 p-0"
                            onClick={() => onQtyChange(plato.id, Math.max(0, qty - 1))}
                          >
                            <Minus className="h-3.5 w-3.5" />
                          </Button>
                          <Input
                            type="number"
                            min={0}
                            value={qty}
                            aria-label={`Porciones de ${plato.nombre}`}
                            onChange={(e) => {
                              const v = parseInt(e.target.value, 10);
                              onQtyChange(plato.id, Number.isNaN(v) ? 0 : Math.max(0, v));
                            }}
                            className="h-9 w-16 text-center tabular-nums"
                          />
                          <Button
                            aria-label={`Una porción más de ${plato.nombre}`}
                            variant="outline"
                            size="sm"
                            className="h-9 w-9 p-0"
                            onClick={() => onQtyChange(plato.id, qty + 1)}
                          >
                            <Plus className="h-3.5 w-3.5" />
                          </Button>
                        </div>
                      ) : (
                        <Button
                          size="sm"
                          variant="outline"
                          className="h-9 shrink-0"
                          disabled={!(precio > 0)}
                          title={precio > 0 ? undefined : "Este plato no tiene precio todavía. Pídele a producción o a administración que se lo pongan en el Recetario."}
                          onClick={() => onAdd(plato)}
                        >
                          <Plus className="mr-1 h-3.5 w-3.5" />
                          Añadir
                        </Button>
                      )}
                    </li>
                  );
                })}
              </ul>
            </section>
          ))}
        </div>
      )}
      <PedirPlatoDialog
        open={pedir}
        onOpenChange={setPedir}
        sugerencia={q.trim()}
        categorias={categorias}
        onCreado={(p) => {
          setQ("");
          onAdd(p);
        }}
      />
    </div>
  );
}

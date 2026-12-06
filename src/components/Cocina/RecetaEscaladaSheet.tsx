import { useQuery } from "@tanstack/react-query";
import { Sheet, SheetContent, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { Clock, Thermometer, FileText, Package } from "lucide-react";
import { getRecetaEscalada } from "@/integrations/supabase/apiCocina";

interface Props {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  platoId: string | null;
  cantidad: number;
  nombre: string;
  /** Unidad de la cantidad (porciones, o la del rendimiento de una sub-receta). */
  unidad?: string;
  /** Cuánto sale de una receta completa en esa unidad (preparaciones en g o ml). */
  base?: number | null;
}

export default function RecetaEscaladaSheet({ open, onOpenChange, platoId, cantidad, nombre, unidad, base }: Props) {
  const { data, isLoading, error } = useQuery({
    queryKey: ["receta-escalada", platoId, cantidad, base ?? null],
    queryFn: () => getRecetaEscalada(platoId!, cantidad, base),
    enabled: !!platoId && open,
  });

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent className="w-full overflow-y-auto sm:max-w-xl">
        <SheetHeader>
          <SheetTitle className="font-serif text-[24px] leading-tight">{nombre}</SheetTitle>
          <p className="text-[12px] text-muted-foreground">
            Receta escalada a <span className="font-medium text-foreground">{cantidad}</span> {base ? unidad : "porciones"}
            {base ? (
              <span className="text-muted-foreground/80"> (una receta completa rinde {base} {unidad})</span>
            ) : data?.porciones_receta ? (
              <span className="text-muted-foreground/80"> (receta base: {data.porciones_receta})</span>
            ) : null}
          </p>
        </SheetHeader>

        {isLoading ? (
          <div className="flex flex-col items-center justify-center gap-3 py-16">
            <div className="h-8 w-8 animate-pulse rounded-full bg-muted/70" />
            <p className="text-sm italic text-muted-foreground">Cargando receta…</p>
          </div>
        ) : error ? (
          <p className="mt-8 text-center text-[13px] text-destructive">
            No se pudo cargar la receta: {(error as Error).message}
          </p>
        ) : data ? (
          <div className="mt-6 space-y-6">
            {/* Metadata grid */}
            <section className="grid grid-cols-2 gap-4 border-y border-border py-4">
              <Meta icon={<Clock className="h-3.5 w-3.5" strokeWidth={1.75} />} label="Tiempo prep" value={data.tiempo_preparacion} />
              <Meta icon={<Thermometer className="h-3.5 w-3.5" strokeWidth={1.75} />} label="Temperatura" value={data.temperatura_coccion} />
              <Meta icon={<Package className="h-3.5 w-3.5" strokeWidth={1.75} />} label="Rendimiento" value={data.rendimiento} />
              <Meta icon={<FileText className="h-3.5 w-3.5" strokeWidth={1.75} />} label="Notas" value={data.notas} multiline />
            </section>

            {/* Ingredientes escalados */}
            <section className="space-y-3">
              <h3 className="text-[15px] font-semibold text-foreground">Ingredientes para {cantidad} {unidad ?? "porciones"}</h3>
              {data.ingredientes.length === 0 && data.subrecetas.length > 0 ? (
                <p className="text-[12.5px] text-muted-foreground">Solo lleva sub-recetas (abajo).</p>
              ) : data.ingredientes.length === 0 ? (
                <p className="border-y border-border px-4 py-6 text-center text-[12.5px] text-muted-foreground">
                  Este plato no tiene ingredientes cargados en el recetario.
                </p>
              ) : (
                <ul className="border-t border-border">
                  {data.ingredientes.map((ing) => (
                    <li key={ing.ingrediente_id} className="flex items-start justify-between gap-3 border-b border-border px-1 py-2.5 text-[13.5px]">
                      <span className="min-w-0">
                        <span className="font-medium text-foreground">{ing.nombre}</span>
                        {ing.proveedor_referencia && <span className="block text-[12px] text-muted-foreground">{ing.proveedor_referencia}</span>}
                      </span>
                      <span className="shrink-0 tabular-nums text-foreground">
                        {ing.cantidad_total} <span className="text-muted-foreground">{ing.unidad}</span>
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </section>

            {/* F2.3.8 · procedimiento del recetario oficial */}
            {data.procedimiento && (
              <section className="space-y-3">
                <h3 className="text-[15px] font-semibold text-foreground">Procedimiento</h3>
                <ol className="list-decimal space-y-1.5 pl-5 text-[13.5px] leading-relaxed">
                  {data.procedimiento.split(/\r?\n/).map((l) => l.trim()).filter(Boolean).map((l, i) => (
                    <li key={i}>{l}</li>
                  ))}
                </ol>
              </section>
            )}

            {/* F2.3.1 · sub-recetas que hay que preparar para este plato */}
            {data.subrecetas.length > 0 && (
              <section className="space-y-3">
                <h3 className="text-[15px] font-semibold text-foreground">Sub-recetas a preparar</h3>
                <ul className="border-t border-border">
                  {data.subrecetas.map((s) => (
                    <li key={s.subreceta_id} className="flex items-center justify-between gap-3 border-b border-border px-1 py-2.5 text-[13.5px]">
                      <span className="font-medium text-foreground">{s.nombre}</span>
                      <span className="shrink-0 tabular-nums text-foreground">
                        {s.cantidad_total} <span className="text-muted-foreground">{s.unidad}</span>
                      </span>
                    </li>
                  ))}
                </ul>
                <p className="text-xs text-muted-foreground">Cada sub-receta tiene su propia ficha en el recetario con sus ingredientes.</p>
              </section>
            )}
          </div>
        ) : null}
      </SheetContent>
    </Sheet>
  );
}

function Meta({
  icon,
  label,
  value,
  multiline,
}: {
  icon: React.ReactNode;
  label: string;
  value: string | null;
  multiline?: boolean;
}) {
  return (
    <div className={multiline ? "col-span-2 space-y-1" : "space-y-1"}>
      <div className="flex items-center gap-1.5 text-[12px] text-muted-foreground">
        {icon}
        {label}
      </div>
      <div className={`text-[13px] text-foreground ${value ? "" : "italic text-muted-foreground"}`}>
        {value ?? "—"}
      </div>
    </div>
  );
}

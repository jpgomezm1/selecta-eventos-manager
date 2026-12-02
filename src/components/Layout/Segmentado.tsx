import { cn } from "@/lib/utils";
import type { ReactNode } from "react";

export interface OpcionSegmentado<T extends string> {
  valor: T;
  label: ReactNode;
  conteo?: number;
}

/**
 * Filtro de pocas opciones excluyentes (pendientes / vencidas / todas…): una
 * fila de botones con borde fino, la activa con fondo `muted`. Es el mismo
 * control de empresa del encabezado de Cartera; se desplaza en celular.
 */
export function Segmentado<T extends string>({
  opciones,
  valor,
  onChange,
  ariaLabel,
  className,
}: {
  opciones: OpcionSegmentado<T>[];
  valor: T;
  onChange: (v: NoInfer<T>) => void;
  ariaLabel?: string;
  className?: string;
}) {
  return (
    <div
      className={cn("flex max-w-full items-center gap-0.5 overflow-x-auto rounded-md border border-border p-0.5", className)}
      role="group"
      aria-label={ariaLabel}
    >
      {opciones.map((o) => (
        <button
          key={o.valor}
          type="button"
          onClick={() => onChange(o.valor)}
          aria-pressed={valor === o.valor}
          className={cn(
            "h-8 shrink-0 whitespace-nowrap rounded-sm px-3 text-[13px] transition-colors",
            valor === o.valor ? "bg-muted font-medium text-foreground" : "text-muted-foreground hover:text-foreground"
          )}
        >
          {o.label}
          {o.conteo !== undefined && <span className="ml-1.5 text-[11.5px] tabular-nums opacity-70">{o.conteo}</span>}
        </button>
      ))}
    </div>
  );
}

/** Clases para tablas sin caja: cabecera sin fondo, filas densas. */
export const TABLA = {
  filaCabecera: "border-border hover:bg-transparent",
  th: "h-9 px-2 text-[12px] font-medium text-muted-foreground",
  td: "px-2 py-2.5",
} as const;

/** Pestañas subrayadas (como en la ficha del evento y Cartera): clases para `TabsList` y `TabsTrigger`. */
export const PESTANAS = {
  lista:
    "flex h-auto w-full justify-start gap-0 overflow-x-auto rounded-none border-b border-border bg-transparent p-0 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden",
  pestana:
    "-mb-px flex min-h-[44px] shrink-0 items-center gap-1.5 rounded-none border-b-2 border-transparent bg-transparent px-3 text-[13px] font-medium text-muted-foreground shadow-none data-[state=active]:border-primary data-[state=active]:bg-transparent data-[state=active]:text-foreground data-[state=active]:shadow-none",
} as const;

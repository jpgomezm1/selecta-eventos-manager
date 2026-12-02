import type { LucideIcon } from "lucide-react";
import type { ReactNode } from "react";
import { TabsList, TabsTrigger } from "@/components/ui/tabs";
import { cn } from "@/lib/utils";

/**
 * Pestañas internas subrayadas, como las de la ficha del evento: una línea fina abajo y
 * la activa marcada con el color primario. En celular se desplazan de lado sin barra.
 */
export function PestanasLista({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <TabsList
      className={cn(
        "flex h-auto w-full justify-start gap-0 overflow-x-auto rounded-none border-b border-border bg-transparent p-0 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden",
        className
      )}
    >
      {children}
    </TabsList>
  );
}

export function Pestana({
  value,
  icon: Icon,
  children,
  contador,
}: {
  value: string;
  icon?: LucideIcon;
  children: ReactNode;
  /** Número discreto al lado del nombre (p. ej. pendientes). */
  contador?: number;
}) {
  return (
    <TabsTrigger
      value={value}
      className="-mb-px flex min-h-[44px] shrink-0 items-center gap-1.5 rounded-none border-b-2 border-transparent bg-transparent px-3 text-[13px] font-medium text-muted-foreground shadow-none data-[state=active]:border-primary data-[state=active]:bg-transparent data-[state=active]:text-foreground data-[state=active]:shadow-none"
    >
      {Icon && <Icon className="h-3.5 w-3.5" strokeWidth={1.75} />}
      {children}
      {contador != null && contador > 0 && (
        <span className="text-[11.5px] tabular-nums text-muted-foreground">{contador}</span>
      )}
    </TabsTrigger>
  );
}

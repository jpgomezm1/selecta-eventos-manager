import { cn } from "@/lib/utils";
import type { ReactNode } from "react";

export type TonoEstado = "primary" | "warning" | "destructive" | "muted";

const PUNTO: Record<TonoEstado, string> = {
  primary: "bg-primary",
  warning: "bg-warning",
  destructive: "bg-destructive",
  muted: "bg-muted-foreground/50",
};

const TEXTO: Record<TonoEstado, string> = {
  primary: "text-foreground",
  warning: "text-warning",
  destructive: "text-destructive",
  muted: "text-muted-foreground",
};

/** Estado discreto: punto de color + texto, sin pastilla ni borde. */
export function EstadoPunto({ tono = "muted", children, className }: { tono?: TonoEstado; children: ReactNode; className?: string }) {
  return (
    <span className={cn("inline-flex items-center gap-1.5 whitespace-nowrap text-[12.5px]", TEXTO[tono], className)}>
      <span className={cn("h-1.5 w-1.5 shrink-0 rounded-full", PUNTO[tono])} aria-hidden />
      {children}
    </span>
  );
}

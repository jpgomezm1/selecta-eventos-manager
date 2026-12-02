import type { LucideIcon } from "lucide-react";
import type { ReactNode } from "react";
import { cn } from "@/lib/utils";

/** Bloque gris que late mientras carga, con la forma del contenido real. */
export function Esqueleto({ className }: { className?: string }) {
  return <div className={cn("animate-pulse rounded-2xl bg-muted", className)} aria-hidden />;
}

/** Lista cargando. */
export function EsqueletoTarjetas({ n = 3 }: { n?: number }) {
  return (
    <div className="space-y-3" role="status" aria-label="Cargando">
      {Array.from({ length: n }, (_, i) => <Esqueleto key={i} className="h-32" />)}
    </div>
  );
}

/** Estado vacío con ícono, título, texto y acción opcional. */
export function Vacio({ icono: Icono, titulo, texto, accion }: { icono: LucideIcon; titulo: string; texto?: ReactNode; accion?: ReactNode }) {
  return (
    <div className="flex flex-col items-center border-y border-border px-6 py-12 text-center">
      <Icono className="mb-3 h-7 w-7 text-muted-foreground/60" strokeWidth={1.5} />
      <p className="font-medium">{titulo}</p>
      {texto && <p className="mt-1 max-w-sm text-sm text-muted-foreground">{texto}</p>}
      {accion && <div className="mt-5">{accion}</div>}
    </div>
  );
}

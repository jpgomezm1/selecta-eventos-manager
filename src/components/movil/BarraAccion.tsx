import type { ReactNode } from "react";
import { cn } from "@/lib/utils";

/**
 * Barra fija abajo con el estado y la acción principal (zona del pulgar). En el celular flota sobre la
 * barra de pestañas; en computador queda abajo a la derecha del menú lateral. Deja un espaciador para no
 * tapar el contenido.
 */
export function BarraAccion({ estado, detalle, children, className, sinPestanas = false }: {
  estado?: ReactNode;
  detalle?: ReactNode;
  children: ReactNode;
  className?: string;
  /** Pantallas sin barra de pestañas (p. ej. el link público del turno): la barra va pegada abajo. */
  sinPestanas?: boolean;
}) {
  return (
    <>
      <div className="h-24 lg:h-20" aria-hidden />
      <div
        className={cn(
          "fixed inset-x-0 z-20 px-4",
          sinPestanas ? "bottom-[max(1rem,env(safe-area-inset-bottom))]" : "bottom-[calc(4.25rem+env(safe-area-inset-bottom))] lg:bottom-6 lg:left-64",
          className
        )}
      >
        <div className="mx-auto flex max-w-2xl items-center gap-3 rounded-3xl bg-sidebar p-2.5 pl-5 text-sidebar-foreground shadow-xl">
          {(estado || detalle) && (
            <div className="min-w-0 flex-1">
              {estado && <p className="text-[11px] font-medium uppercase tracking-wide text-sidebar-foreground/60">{estado}</p>}
              {detalle && <p className="truncate text-sm font-medium">{detalle}</p>}
            </div>
          )}
          <div className={cn("flex shrink-0 gap-2", !(estado || detalle) && "w-full [&>*]:flex-1")}>{children}</div>
        </div>
      </div>
    </>
  );
}

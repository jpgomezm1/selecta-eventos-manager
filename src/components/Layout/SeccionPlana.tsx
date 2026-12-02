import type { LucideIcon } from "lucide-react";
import type { ReactNode } from "react";
import { cn } from "@/lib/utils";

/**
 * Sección sin tarjeta: título, descripción opcional, acciones a la derecha y el contenido
 * debajo. Se separa de las demás solo con espacio.
 */
export function SeccionPlana({
  titulo,
  descripcion,
  acciones,
  children,
  className,
  id,
}: {
  titulo: ReactNode;
  descripcion?: ReactNode;
  acciones?: ReactNode;
  children?: ReactNode;
  className?: string;
  id?: string;
}) {
  return (
    <section id={id} className={cn("space-y-4", className)}>
      <div className="flex flex-wrap items-end justify-between gap-x-4 gap-y-2">
        <div className="min-w-0">
          <h2 className="text-[15px] font-semibold text-foreground">{titulo}</h2>
          {descripcion && <p className="text-[13px] text-muted-foreground">{descripcion}</p>}
        </div>
        {acciones && <div className="flex flex-wrap items-center gap-2">{acciones}</div>}
      </div>
      {children}
    </section>
  );
}

/** Lista vacía sin caja: ícono pequeño, una línea y una ayuda, entre dos líneas finas. */
export function VacioPlano({
  icono: Icono,
  titulo,
  texto,
  accion,
  className,
}: {
  icono?: LucideIcon;
  titulo: ReactNode;
  texto?: ReactNode;
  accion?: ReactNode;
  className?: string;
}) {
  return (
    <div className={cn("flex flex-col items-center border-y border-border px-4 py-10 text-center", className)}>
      {Icono && <Icono className="mb-2 h-6 w-6 text-muted-foreground/60" strokeWidth={1.5} />}
      <p className="text-[14px] font-medium text-foreground">{titulo}</p>
      {texto && <p className="mt-0.5 max-w-sm text-[13px] text-muted-foreground">{texto}</p>}
      {accion && <div className="mt-4">{accion}</div>}
    </div>
  );
}

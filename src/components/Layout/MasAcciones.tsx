import type { LucideIcon } from "lucide-react";
import { MoreHorizontal } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { cn } from "@/lib/utils";

export interface AccionSecundaria {
  label: string;
  onSelect: () => void;
  icon?: LucideIcon;
  destructive?: boolean;
  disabled?: boolean;
}

/** Menú "⋯" para las acciones secundarias del encabezado. No se muestra si no hay acciones. */
export function MasAcciones({ acciones, label = "Más acciones" }: { acciones: (AccionSecundaria | false | null | undefined)[]; label?: string }) {
  const visibles = acciones.filter(Boolean) as AccionSecundaria[];
  if (visibles.length === 0) return null;
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="ghost" size="sm" className="h-9 w-9 p-0" aria-label={label} title={label}>
          <MoreHorizontal className="h-4 w-4" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="min-w-[200px]">
        {visibles.map((a) => {
          const Icono = a.icon;
          return (
            <DropdownMenuItem
              key={a.label}
              disabled={a.disabled}
              onSelect={a.onSelect}
              className={cn(a.destructive && "text-destructive focus:text-destructive")}
            >
              {Icono && <Icono className="mr-2 h-4 w-4" />}
              {a.label}
            </DropdownMenuItem>
          );
        })}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

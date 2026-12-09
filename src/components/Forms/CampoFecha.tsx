import { forwardRef, useEffect, useState } from "react";
import { CalendarDays } from "lucide-react";
import { es } from "date-fns/locale";
import { format, parseISO } from "date-fns";
import { Calendar } from "@/components/ui/calendar";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { cn } from "@/lib/utils";
import { enmascararFecha, isoATexto, textoAIso } from "@/lib/fechaTexto";

type Props = {
  /** aaaa-mm-dd (o vacío). */
  value: string | null | undefined;
  onChange: (iso: string) => void;
  id?: string;
  className?: string;
  disabled?: boolean;
  min?: string;
  max?: string;
  placeholder?: string;
  "aria-label"?: string;
  "aria-invalid"?: boolean;
  "aria-describedby"?: string;
  onBlur?: () => void;
  name?: string;
};

/**
 * Campo de fecha en dd/mm/aaaa (recorrido #6 y #84): el campo nativo sigue el idioma del navegador
 * y en uno en inglés pide mes/día. Se escribe con las barras puestas solas o se elige en el calendario.
 * Devuelve siempre aaaa-mm-dd, igual que el campo nativo.
 */
export const CampoFecha = forwardRef<HTMLInputElement, Props>(function CampoFecha(
  { value, onChange, id, className, disabled, min, max, placeholder = "dd/mm/aaaa", onBlur, name, ...aria },
  ref,
) {
  const [texto, setTexto] = useState(isoATexto(value));
  const [abierto, setAbierto] = useState(false);
  const [invalida, setInvalida] = useState(false);

  useEffect(() => {
    // Si el valor cambia desde afuera (recuperar un borrador, limpiar el formulario), mostrarlo.
    if ((textoAIso(texto) ?? "") !== (value ?? "")) setTexto(isoATexto(value));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [value]);

  const fueraDeRango = (iso: string) => (!!min && iso < min) || (!!max && iso > max);

  const confirmar = (t: string) => {
    if (!t.trim()) {
      setInvalida(false);
      if (value) onChange("");
      return;
    }
    const iso = textoAIso(t);
    if (!iso || fueraDeRango(iso)) {
      setInvalida(true);
      return;
    }
    setInvalida(false);
    setTexto(isoATexto(iso));
    if (iso !== value) onChange(iso);
  };

  const seleccion = value ? parseISO(value) : undefined;

  return (
    <div className={cn("relative flex items-center", className)}>
      <input
        ref={ref}
        id={id}
        name={name}
        inputMode="numeric"
        autoComplete="off"
        disabled={disabled}
        placeholder={placeholder}
        value={texto}
        aria-invalid={aria["aria-invalid"] || invalida || undefined}
        aria-label={aria["aria-label"]}
        aria-describedby={aria["aria-describedby"]}
        onChange={(e) => {
          const t = enmascararFecha(e.target.value);
          setTexto(t);
          setInvalida(false);
          if (t.length === 10) confirmar(t);
        }}
        onBlur={() => {
          confirmar(texto);
          onBlur?.();
        }}
        onKeyDown={(e) => {
          if (e.key === "Enter") confirmar(texto);
        }}
        className={cn(
          "flex h-full min-h-10 w-full rounded-md border border-input bg-background py-2 pl-3 pr-10 text-sm tabular-nums ring-offset-background placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-50",
          invalida && "border-destructive",
        )}
      />
      <Popover open={abierto} onOpenChange={setAbierto}>
        <PopoverTrigger asChild>
          <button
            type="button"
            disabled={disabled}
            aria-label="Elegir en el calendario"
            className="absolute right-1 flex h-8 w-8 items-center justify-center rounded-md text-muted-foreground hover:bg-muted hover:text-foreground disabled:opacity-50"
          >
            <CalendarDays className="h-4 w-4" />
          </button>
        </PopoverTrigger>
        <PopoverContent className="w-auto p-0" align="end">
          <Calendar
            mode="single"
            locale={es}
            selected={seleccion}
            defaultMonth={seleccion}
            disabled={(d) => fueraDeRango(format(d, "yyyy-MM-dd"))}
            onSelect={(d) => {
              if (!d) return;
              const iso = format(d, "yyyy-MM-dd");
              setTexto(isoATexto(iso));
              setInvalida(false);
              onChange(iso);
              setAbierto(false);
            }}
            initialFocus
          />
        </PopoverContent>
      </Popover>
    </div>
  );
});

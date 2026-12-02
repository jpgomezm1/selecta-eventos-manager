import { useEffect, useRef, useState } from "react";
import { Loader2, MapPin, Search } from "lucide-react";
import { toast } from "sonner";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";
import { mensajeError } from "@/lib/errores";
import { buscarLugares, detalleLugar, type LugarGoogle, type SugerenciaLugar } from "@/integrations/supabase/apiMapas";

type Estado = "listo" | "buscando" | "sin_resultados" | "error" | "no_configurado";

/**
 * Autocompletar de Google Maps (F0.6.3), vía el proxy del servidor (maps-proxy): la llave nunca
 * llega al navegador. Si Google no está configurado lo dice (no desaparece) y el lugar se escribe a mano;
 * un fallo pasajero (tope, red) deja reintentar.
 */
export function BuscarLugarGoogle({ onElegir }: { onElegir: (l: LugarGoogle) => void }) {
  const [texto, setTexto] = useState("");
  const [sugerencias, setSugerencias] = useState<SugerenciaLugar[]>([]);
  const [estado, setEstado] = useState<Estado>("listo");
  const [abierto, setAbierto] = useState(false);
  const [activa, setActiva] = useState(-1);
  const [eligiendo, setEligiendo] = useState(false);
  const sesion = useRef(crypto.randomUUID());
  const pedido = useRef(0);
  const recienElegido = useRef(false);

  useEffect(() => {
    if (recienElegido.current) {
      recienElegido.current = false;
      return;
    }
    if (texto.trim().length < 3) {
      setSugerencias([]);
      setEstado((e) => (e === "no_configurado" ? e : "listo"));
      return;
    }
    const n = ++pedido.current;
    const t = setTimeout(async () => {
      setEstado("buscando");
      try {
        const r = await buscarLugares(texto.trim(), sesion.current);
        if (n !== pedido.current) return; // llegó tarde: ya se escribió otra cosa
        if (r === "no_configurado") {
          setSugerencias([]);
          return setEstado("no_configurado");
        }
        setSugerencias(r);
        setActiva(-1);
        setEstado(r.length ? "listo" : "sin_resultados");
        setAbierto(true);
      } catch {
        if (n === pedido.current) setEstado("error");
      }
    }, 350);
    return () => clearTimeout(t);
  }, [texto]);

  const elegir = async (s: SugerenciaLugar) => {
    setAbierto(false);
    recienElegido.current = true;
    setTexto(s.principal);
    setEligiendo(true);
    try {
      const d = await detalleLugar(s.placeId, sesion.current);
      if (d === "no_configurado") return setEstado("no_configurado");
      if (!d) {
        toast.error("Google no devolvió la ubicación de ese lugar", { description: "Prueba con otra sugerencia o escribe la dirección." });
        return;
      }
      onElegir({ ...d, nombre: d.nombre || s.principal, ciudad: d.ciudad ?? s.ciudad });
    } catch (e) {
      toast.error("No se pudo traer el lugar de Google", { description: mensajeError(e) });
    } finally {
      sesion.current = crypto.randomUUID(); // la sesión de Google termina al elegir
      setEligiendo(false);
    }
  };

  const onKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (!abierto || sugerencias.length === 0) return;
    if (e.key === "ArrowDown") {
      e.preventDefault();
      setActiva((i) => (i + 1) % sugerencias.length);
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setActiva((i) => (i <= 0 ? sugerencias.length - 1 : i - 1));
    } else if (e.key === "Enter" && activa >= 0) {
      e.preventDefault();
      elegir(sugerencias[activa]);
    } else if (e.key === "Escape") setAbierto(false);
  };

  if (estado === "no_configurado") {
    return (
      <p className="flex items-center gap-1.5 rounded-md border border-dashed border-border px-3 py-2 text-xs text-muted-foreground">
        <MapPin className="h-3.5 w-3.5 shrink-0" />
        La búsqueda en Google Maps no está activa: escribe la dirección a mano (sin ubicación no se calcula el transporte).
      </p>
    );
  }

  return (
    <div className="relative">
      {estado === "buscando" || eligiendo ? (
        <Loader2 className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 animate-spin text-muted-foreground" />
      ) : (
        <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
      )}
      <Input
        role="combobox"
        aria-expanded={abierto && sugerencias.length > 0}
        aria-autocomplete="list"
        aria-label="Buscar el lugar en Google Maps"
        placeholder="Buscar en Google Maps (llena dirección y ubicación)"
        className="h-9 pl-9 text-sm"
        value={texto}
        onChange={(e) => setTexto(e.target.value)}
        onKeyDown={onKeyDown}
        onBlur={() => setTimeout(() => setAbierto(false), 150)}
        onFocus={() => sugerencias.length > 0 && setAbierto(true)}
      />
      {estado === "error" && <p className="mt-1 text-xs text-destructive">No se pudo buscar en Google. Revisa la conexión y vuelve a escribir.</p>}
      {estado === "sin_resultados" && <p className="mt-1 text-xs text-muted-foreground">Google no encontró ese lugar. Prueba con el nombre y el municipio.</p>}
      {abierto && sugerencias.length > 0 && (
        <ul role="listbox" className="absolute z-20 mt-1 w-full overflow-hidden rounded-md border border-border bg-popover shadow-md">
          {sugerencias.map((s, i) => (
            <li key={s.placeId}>
              <button
                type="button"
                role="option"
                aria-selected={i === activa}
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => elegir(s)}
                className={cn("flex w-full items-start gap-2 px-3 py-2 text-left text-sm hover:bg-muted", i === activa && "bg-muted")}
              >
                <MapPin className="mt-0.5 h-4 w-4 shrink-0 text-muted-foreground" />
                <span>
                  <span className="font-medium text-foreground">{s.principal}</span>
                  {s.secundario && <span className="block text-xs text-muted-foreground">{s.secundario}</span>}
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

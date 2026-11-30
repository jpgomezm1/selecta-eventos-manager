import { useEffect, useRef, useState } from "react";
import { MapPin, Search } from "lucide-react";
import { Input } from "@/components/ui/input";
import { buscarLugares, detalleLugar, type LugarGoogle, type SugerenciaLugar } from "@/integrations/supabase/apiMapas";

/**
 * Autocompletar de Google Maps (F0.6.3), vía el proxy del servidor. Si la llave
 * no está configurada, el campo desaparece y el lugar se escribe a mano.
 */
export function BuscarLugarGoogle({ onElegir }: { onElegir: (l: LugarGoogle) => void }) {
  const [texto, setTexto] = useState("");
  const [sugerencias, setSugerencias] = useState<SugerenciaLugar[]>([]);
  const [disponible, setDisponible] = useState(true);
  const [abierto, setAbierto] = useState(false);
  const sesion = useRef(crypto.randomUUID());

  useEffect(() => {
    if (texto.trim().length < 3) {
      setSugerencias([]);
      return;
    }
    const t = setTimeout(async () => {
      let r: Awaited<ReturnType<typeof buscarLugares>>;
      try {
        r = await buscarLugares(texto, sesion.current);
      } catch {
        return setDisponible(false); // Google no respondió: se sigue a mano
      }
      if (r === "no_configurado") return setDisponible(false);
      setSugerencias(r);
      setAbierto(true);
    }, 350);
    return () => clearTimeout(t);
  }, [texto]);

  if (!disponible) return null;

  const elegir = async (s: SugerenciaLugar) => {
    setAbierto(false);
    setTexto(s.principal);
    const d = await detalleLugar(s.placeId, sesion.current).catch(() => null);
    sesion.current = crypto.randomUUID(); // la sesión de Google termina al elegir
    if (d && d !== "no_configurado") onElegir({ ...d, ciudad: d.ciudad ?? s.ciudad });
  };

  return (
    <div className="relative">
      <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
      <Input
        aria-label="Buscar el lugar en Google Maps"
        placeholder="Buscar en Google Maps (llena dirección y ubicación)"
        className="h-9 pl-9 text-sm"
        value={texto}
        onChange={(e) => setTexto(e.target.value)}
        onBlur={() => setTimeout(() => setAbierto(false), 150)}
        onFocus={() => sugerencias.length && setAbierto(true)}
      />
      {abierto && sugerencias.length > 0 && (
        <ul role="listbox" className="absolute z-20 mt-1 w-full overflow-hidden rounded-md border border-border bg-popover shadow-md">
          {sugerencias.map((s) => (
            <li key={s.placeId}>
              <button
                type="button"
                role="option"
                aria-selected={false}
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => elegir(s)}
                className="flex w-full items-start gap-2 px-3 py-2 text-left text-sm hover:bg-muted"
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

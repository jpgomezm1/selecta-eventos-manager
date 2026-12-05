import { Link } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { ArrowRight } from "lucide-react";
import { trasladosRango } from "@/integrations/supabase/apiTraslados";
import { formatFecha, formatNumero } from "@/lib/formato";

/**
 * Traslados directos de la semana: piezas que pasan de un evento al siguiente sin volver
 * a bodega. El plan de camiones todavía no los arma solos: aquí se ven para programarlos.
 */
export function TrasladosSemana({ desde, hasta }: { desde: string; hasta: string }) {
  const q = useQuery({ queryKey: ["traslados-rango", desde, hasta], queryFn: () => trasladosRango(desde, hasta) });
  const filas = q.data ?? [];
  if (filas.length === 0) return null;

  return (
    <section className="space-y-3" aria-labelledby="traslados-semana">
      <div>
        <h2 id="traslados-semana" className="text-[15px] font-semibold text-foreground">Traslados directos entre eventos</h2>
        <p className="text-[13px] text-muted-foreground">Se lavan en el sitio y siguen al siguiente evento sin pasar por bodega. Prográmalos aparte del plan de camiones.</p>
      </div>
      <ul className="border-t border-border">
        {filas.map((t) => (
          <li key={`${t.desde_evento_id}-${t.hacia_evento_id}`} className="space-y-0.5 border-b border-border px-1 py-3 text-[13px]">
            <p className="flex flex-wrap items-center gap-1.5">
              <Link className="font-medium text-foreground hover:underline" to={`/eventos/${t.desde_evento_id}`}>{t.desde_evento}</Link>
              <span className="text-muted-foreground">({formatFecha(t.desde_fecha)})</span>
              <ArrowRight className="h-3.5 w-3.5 text-muted-foreground" aria-hidden />
              <Link className="font-medium text-foreground hover:underline" to={`/eventos/${t.hacia_evento_id}`}>{t.hacia_evento}</Link>
              <span className="text-muted-foreground">({formatFecha(t.hacia_fecha)})</span>
            </p>
            <p className="text-muted-foreground">
              {t.desde_lugar ?? "Sin lugar"} → {t.hacia_lugar ?? "Sin lugar"} · {formatNumero(t.piezas)} piezas
            </p>
            <p className="text-muted-foreground">{t.detalle}</p>
          </li>
        ))}
      </ul>
    </section>
  );
}

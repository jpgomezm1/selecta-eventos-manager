import { useQuery } from "@tanstack/react-query";
import { ETIQUETA_TIPO } from "@/lib/hojaRuta";
import { tiemposReales } from "@/integrations/supabase/apiHojaRuta";

/** F3.2.2 · minutos reales en cada tipo de parada contra lo que estimó el plan (base para ajustar los tiempos). */
export function TiemposReales({ desde, hasta }: { desde: string; hasta: string }) {
  const { data = [] } = useQuery({ queryKey: ["tiempos-reales", desde, hasta], queryFn: () => tiemposReales(desde, hasta) });
  return (
    <section className="space-y-2">
      <h2 className="text-sm font-medium">Tiempos reales en las paradas</h2>
      {data.length === 0 ? (
        <p className="text-[13px] text-muted-foreground">Aún no hay paradas marcadas por los conductores esta semana.</p>
      ) : (
        <table className="w-full max-w-lg text-[13px]">
          <thead>
            <tr className="text-left text-xs text-muted-foreground">
              <th className="py-1 font-medium">Parada</th>
              <th className="py-1 text-right font-medium">Paradas</th>
              <th className="py-1 text-right font-medium">Estimado</th>
              <th className="py-1 text-right font-medium">Real</th>
            </tr>
          </thead>
          <tbody>
            {data.map((t) => (
              <tr key={t.tipo} className="border-t border-border">
                <td className="py-1">{ETIQUETA_TIPO[t.tipo] ?? t.tipo}</td>
                <td className="py-1 text-right tabular-nums">{t.paradas}</td>
                <td className="py-1 text-right tabular-nums">{t.estimado_min ?? "—"} min</td>
                <td className={"py-1 text-right tabular-nums" + (t.real_min != null && t.estimado_min != null && t.real_min > t.estimado_min * 1.2 ? " text-warning" : "")}>
                  {t.real_min ?? "—"} min
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </section>
  );
}

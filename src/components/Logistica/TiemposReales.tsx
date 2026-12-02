import { useQuery } from "@tanstack/react-query";
import { ETIQUETA_TIPO } from "@/lib/hojaRuta";
import { tiemposReales } from "@/integrations/supabase/apiHojaRuta";

/** F3.2.2 · minutos reales en cada tipo de parada contra lo que estimó el plan (base para ajustar los tiempos). */
export function TiemposReales({ desde, hasta }: { desde: string; hasta: string }) {
  const { data = [] } = useQuery({ queryKey: ["tiempos-reales", desde, hasta], queryFn: () => tiemposReales(desde, hasta) });
  return (
    <section className="space-y-3">
      <h2 className="text-[15px] font-semibold text-foreground">Tiempos reales en las paradas</h2>
      {data.length === 0 ? (
        <p className="text-[13px] text-muted-foreground">Aún no hay paradas marcadas por los conductores esta semana.</p>
      ) : (
        <table className="w-full max-w-lg text-[13px]">
          <thead>
            <tr className="border-b border-border text-left text-[12px] text-muted-foreground">
              <th className="py-2 font-medium">Parada</th>
              <th className="py-2 text-right font-medium">Paradas</th>
              <th className="py-2 text-right font-medium">Estimado</th>
              <th className="py-2 text-right font-medium">Real</th>
            </tr>
          </thead>
          <tbody>
            {data.map((t) => (
              <tr key={t.tipo} className="border-b border-border">
                <td className="py-2">{ETIQUETA_TIPO[t.tipo] ?? t.tipo}</td>
                <td className="py-2 text-right tabular-nums">{t.paradas}</td>
                <td className="py-2 text-right tabular-nums">{t.estimado_min ?? "—"} min</td>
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

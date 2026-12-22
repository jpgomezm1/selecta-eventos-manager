import { useQuery } from "@tanstack/react-query";
import { EstadoError } from "@/components/EstadoError";
import { listEventoPersonal } from "@/integrations/supabase/apiPersonal";

/**
 * QA 21-dic (hallazgo 4): quien no gestiona personal ve quién va al evento y en qué horario,
 * sin tarifas ni pagos. La gestión (asignar, horas, pago) sigue en `PersonalPanel`.
 */
export default function PersonalEventoLectura({ eventoId }: { eventoId: string }) {
  const q = useQuery({ queryKey: ["evento-personal-lectura", eventoId], queryFn: () => listEventoPersonal(eventoId) });

  if (q.error) return <EstadoError titulo="No se pudo cargar el personal" error={q.error} onRetry={() => q.refetch()} />;
  if (q.isLoading) return <p className="py-6 text-center text-sm text-muted-foreground">Cargando personal…</p>;

  const filas = (q.data ?? []).filter((p) => p.nombre_completo);
  return (
    <section className="space-y-3">
      <p className="text-[13px] text-muted-foreground">Quién va al evento y en qué horario. La asignación y los pagos los maneja Personal.</p>
      {filas.length === 0 ? (
        <p className="py-4 text-[12.5px] italic text-muted-foreground">Todavía no hay personas asignadas.</p>
      ) : (
        <ul className="divide-y divide-border border-y border-border">
          {filas.map((p, i) => (
            <li key={i} className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-0.5 py-2 text-[14px]">
              <span className="font-medium text-foreground">{p.nombre_completo}</span>
              <span className="text-[13px] text-muted-foreground">
                {p.rol}
                {p.hora_inicio && p.hora_fin ? ` · ${String(p.hora_inicio).slice(0, 5)}–${String(p.hora_fin).slice(0, 5)}` : ""}
              </span>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

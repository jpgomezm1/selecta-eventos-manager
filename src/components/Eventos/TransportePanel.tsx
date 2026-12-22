import { VolumenEventoCard } from "@/components/Transporte/VolumenEventoCard";
import { TramosEventoCard } from "@/components/Transporte/TramosEventoCard";

type Props = { eventoId: string };

/**
 * Transporte del evento: un solo lugar. El volumen y los tramos calculados salen del lugar elegido en la
 * cotización y Logística los programa en rutas. QA2 #40 · se retiró el formulario manual "Logística y
 * transporte" (transporte_ordenes), que repetía recogida y destino a mano; la tabla queda como historia.
 */
export default function TransportePanel({ eventoId }: Props) {
  return (
    <div className="space-y-12">
      {/* F2.4.2 · volumen del evento */}
      <VolumenEventoCard eventoId={eventoId} />
      {/* F2.4.3 · tramos automáticos */}
      <TramosEventoCard eventoId={eventoId} />
    </div>
  );
}

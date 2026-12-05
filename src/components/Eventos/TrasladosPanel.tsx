import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { ArrowRight, Truck } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { guardarTraslado, trasladoCandidatos, trasladosEvento } from "@/integrations/supabase/apiTraslados";
import { agruparCandidatos } from "@/lib/traslados";
import { useCan } from "@/hooks/useCan";
import { mensajeError } from "@/lib/errores";
import { formatFecha, formatNumero } from "@/lib/formato";

type Props = {
  eventoId: string;
  /** Por pieza: cuánto le falta a este evento según la disponibilidad. */
  faltan: Record<string, number>;
  /** Se llama tras guardar, para recalcular la disponibilidad de la reserva. */
  onCambio?: () => void;
};

/**
 * Traslado directo entre eventos: cuando hay mucha demanda, lo de un evento se lava en el
 * sitio y sigue al del día siguiente sin volver a bodega. Bodega no lo aliste para este
 * evento y en el regreso del primero no se cuenta como faltante.
 */
export function TrasladosPanel({ eventoId, faltan, onCambio }: Props) {
  const qc = useQueryClient();
  const can = useCan();
  const puede = can(["admin", "bodega", "logistica", "comercial"]);
  const [borrador, setBorrador] = useState<Record<string, string>>({});
  const [abierto, setAbierto] = useState(false);

  const registrados = useQuery({ queryKey: ["traslados-evento", eventoId], queryFn: () => trasladosEvento(eventoId) });
  const candidatos = useQuery({
    queryKey: ["traslado-candidatos", eventoId],
    queryFn: () => trasladoCandidatos(eventoId),
    enabled: puede,
  });

  const guardar = useMutation({
    mutationFn: (p: { desde: string; menajeId: string; cantidad: number }) => guardarTraslado(p.desde, eventoId, p.menajeId, p.cantidad),
    onSuccess: (_d, p) => {
      setBorrador((b) => {
        const c = { ...b };
        delete c[`${p.desde}:${p.menajeId}`];
        return c;
      });
      qc.invalidateQueries({ queryKey: ["traslados-evento"] });
      qc.invalidateQueries({ queryKey: ["traslado-candidatos"] });
      qc.invalidateQueries({ queryKey: ["traslados-rango"] });
      toast.success(p.cantidad > 0 ? "Traslado guardado" : "Traslado quitado");
      onCambio?.();
    },
    onError: (e) => toast.error("No se pudo guardar el traslado", { description: mensajeError(e) }),
  });

  const entran = (registrados.data ?? []).filter((t) => t.direccion === "entra");
  const salen = (registrados.data ?? []).filter((t) => t.direccion === "sale");
  const origenes = agruparCandidatos(candidatos.data ?? [], faltan);
  const hayFaltante = Object.values(faltan).some((n) => n > 0);

  if (entran.length === 0 && salen.length === 0 && origenes.length === 0) return null;

  return (
    <section className="space-y-4 border-t border-border pt-5" aria-labelledby="traslados-titulo">
      <div className="flex items-start justify-between gap-3">
        <div>
          <h3 id="traslados-titulo" className="flex items-center gap-2 text-[14px] font-semibold text-foreground">
            <Truck className="h-4 w-4 text-muted-foreground" strokeWidth={1.75} />
            Traslado directo entre eventos
          </h3>
          <p className="text-[13px] text-muted-foreground">
            Piezas que se lavan en el sitio y pasan de un evento al siguiente sin volver a bodega.
          </p>
        </div>
        {puede && origenes.length > 0 && !abierto && (
          <Button variant={hayFaltante ? "default" : "outline"} size="sm" onClick={() => setAbierto(true)}>
            Traer de otro evento
          </Button>
        )}
      </div>

      {(entran.length > 0 || salen.length > 0) && (
        <ul className="divide-y divide-border border-y border-border">
          {[...entran, ...salen].map((t) => (
            <li key={t.id} className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5 py-2.5 text-[13.5px]">
              <span className="font-medium tabular-nums text-foreground">{formatNumero(t.cantidad)}</span>
              <span className="text-foreground">{t.nombre}</span>
              <span className="text-muted-foreground">
                {t.direccion === "entra" ? "llegan directo de" : "siguen directo a"} {t.otro_evento} ({formatFecha(t.otro_fecha)}
                {t.otro_lugar ? `, ${t.otro_lugar}` : ""})
              </span>
            </li>
          ))}
        </ul>
      )}

      {abierto && (
        <div className="space-y-5">
          {origenes.map((o) => (
            <div key={o.eventoId} className="space-y-2">
              <p className="flex flex-wrap items-center gap-1.5 text-[13px] text-muted-foreground">
                <span className="font-medium text-foreground">{o.evento}</span>
                <span>· {formatFecha(o.fecha)}{o.lugar ? ` · ${o.lugar}` : ""}</span>
                <ArrowRight className="h-3.5 w-3.5" aria-hidden />
                <span>este evento</span>
              </p>
              <ul className="divide-y divide-border border-y border-border">
                {o.piezas.map((p) => {
                  const k = `${o.eventoId}:${p.menaje_id}`;
                  const valor = borrador[k] ?? String(p.sugerido);
                  const n = Math.max(0, Math.floor(Number(valor) || 0));
                  const cambia = n !== p.ya_viene;
                  return (
                    <li key={k} className="flex flex-wrap items-center gap-3 py-2.5">
                      <div className="min-w-0 flex-1">
                        <p className="text-[13.5px] font-medium text-foreground">{p.nombre}</p>
                        <p className="text-[12.5px] tabular-nums text-muted-foreground">
                          Allá hay {formatNumero(p.en_origen)} · puede mandar hasta {formatNumero(p.maximo)}
                          {(faltan[p.menaje_id] ?? 0) > 0 ? ` · aquí faltan ${formatNumero(faltan[p.menaje_id])}` : ""}
                        </p>
                      </div>
                      <Input
                        type="number"
                        min={0}
                        max={p.maximo}
                        step={1}
                        inputMode="numeric"
                        className="h-9 w-20 text-right tabular-nums"
                        aria-label={`Cantidad de ${p.nombre} que pasa directo`}
                        value={valor}
                        onChange={(e) => setBorrador((b) => ({ ...b, [k]: e.target.value }))}
                      />
                      <Button
                        size="sm"
                        variant={cambia ? "default" : "outline"}
                        disabled={!cambia || n > p.maximo || guardar.isPending}
                        onClick={() => guardar.mutate({ desde: o.eventoId, menajeId: p.menaje_id, cantidad: n })}
                      >
                        {n === 0 && p.ya_viene > 0 ? "Quitar" : "Guardar"}
                      </Button>
                    </li>
                  );
                })}
              </ul>
            </div>
          ))}
          <p className="text-[12.5px] text-muted-foreground">
            Después de guardar, sube la cantidad a reservar: la disponibilidad ya cuenta lo que llega directo.
          </p>
          <Button variant="ghost" size="sm" onClick={() => setAbierto(false)}>Cerrar</Button>
        </div>
      )}
    </section>
  );
}

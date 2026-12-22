import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { AlertTriangle, Receipt } from "lucide-react";
import { Button } from "@/components/ui/button";
import { rpc } from "@/integrations/supabase/rpc";
import { contar, formatCOP, formatFecha, formatNumero } from "@/lib/formato";

interface OrigenInsumo {
  ingrediente_id: string;
  insumo: string;
  unidad: string | null;
  cantidad: number;
  costo_unitario: number | null;
  aporte: number;
  de_factura: boolean;
  ultima_compra: string | null;
  proveedor: string | null;
}

const origenCostoPlato = (platoId: string) =>
  rpc<OrigenInsumo[]>("fn_origen_costo_plato", { p_plato: platoId }).then((d) =>
    (d ?? []).map((x) => ({ ...x, cantidad: Number(x.cantidad), aporte: Number(x.aporte), costo_unitario: x.costo_unitario == null ? null : Number(x.costo_unitario) }))
  );

/** Qué parte del costo por porción sale de facturas de compra reales y qué sigue con costo cargado a mano. */
export function OrigenCostoPlato({ platoId, porcionesEstimadas, porciones }: { platoId: string; porcionesEstimadas?: boolean; porciones?: number | null }) {
  const [verTodo, setVerTodo] = useState(false);
  const q = useQuery({ queryKey: ["origen-costo-plato", platoId], queryFn: () => origenCostoPlato(platoId) });
  const filas = q.data ?? [];
  const total = filas.reduce((s, f) => s + f.aporte, 0);
  const real = filas.filter((f) => f.de_factura).reduce((s, f) => s + f.aporte, 0);
  const manuales = filas.filter((f) => !f.de_factura && f.aporte > 0);
  const enCero = filas.filter((f) => !f.costo_unitario);
  const pct = total > 0 ? Math.round((real / total) * 100) : 0;
  const visibles = verTodo ? manuales : manuales.slice(0, 4);

  return (
    <section className="space-y-2 border-t border-border pt-5">
      <h3 className="flex items-center gap-2 text-[15px] font-semibold text-foreground"><Receipt className="h-4 w-4" />De dónde sale el costo</h3>
      {porcionesEstimadas && (
        <p className="flex items-start gap-1 rounded-md bg-warning/10 px-2 py-1.5 text-xs text-warning">
          <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
          Las {porciones ?? ""} porciones son una estimación (ver notas). Si están bien, toca «Sí, están bien» arriba; si no, escribe el número correcto y guarda.
        </p>
      )}
      {total > 0 && (
        <>
          <div className="h-2 overflow-hidden rounded-full bg-muted" aria-hidden>
            <div className="h-full bg-primary" style={{ width: `${pct}%` }} />
          </div>
          <p className="text-sm">
            <span className="font-medium">{pct} %</span> del costo por porción viene de facturas de compra (la más reciente de cada insumo, antes de IVA).
          </p>
        </>
      )}
      {manuales.length > 0 && (
        <div className="text-xs">
          <p className="text-muted-foreground">Con costo cargado a mano (no hay factura en el correo):</p>
          <ul className="mt-1 space-y-0.5">
            {visibles.map((f) => (
              <li key={f.ingrediente_id} className="flex justify-between gap-2">
                <span>{f.insumo} <span className="text-muted-foreground">· {formatCOP(f.costo_unitario ?? 0)} por {f.unidad}</span></span>
                <span className="tabular-nums">{formatCOP(f.aporte)}</span>
              </li>
            ))}
          </ul>
          {manuales.length > 4 && (
            <Button variant="link" size="sm" className="h-auto p-0 text-xs" onClick={() => setVerTodo((v) => !v)}>
              {verTodo ? "Ver menos" : `Ver los ${manuales.length}`}
            </Button>
          )}
        </div>
      )}
      {enCero.length > 0 && (
        <p className="flex items-start gap-1 text-xs text-destructive">
          <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
          Sin costo: {enCero.map((f) => f.insumo).join(", ")}. El costo del plato está incompleto.
        </p>
      )}
      {filas.length > 0 && manuales.length === 0 && enCero.length === 0 && (
        <p className="text-xs text-primary">Todos los insumos tienen precio de factura. Última compra: {formatFecha(filas.map((f) => f.ultima_compra ?? "").sort().at(-1) ?? "")}.</p>
      )}
      <p className="text-[10px] text-muted-foreground">Según la receta guardada · {contar(filas.length, "insumo")}.</p>
    </section>
  );
}

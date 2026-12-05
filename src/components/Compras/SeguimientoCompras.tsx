import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { EstadoError } from "@/components/EstadoError";
import { EstadoPunto, type TonoEstado } from "@/components/Layout/EstadoPunto";
import { KPI, KPIFila } from "@/components/Layout/PageHeader";
import { Input } from "@/components/ui/input";
import { seguimientoCompras } from "@/integrations/supabase/apiCompras";
import { formatCOP, formatFecha, formatNumero } from "@/lib/formato";
import {
  ESTADO_SEGUIMIENTO_LABEL,
  estadoSeguimiento,
  hoyISO,
  ordenarSeguimiento,
  type EstadoSeguimiento,
} from "@/lib/seguimientoCompras";
import { cn } from "@/lib/utils";

const TONO: Record<EstadoSeguimiento, TonoEstado> = {
  atrasado: "destructive",
  parcial: "warning",
  por_llegar: "primary",
  cerrado_incompleto: "warning",
  llego: "muted",
};

/**
 * Seguimiento de compras (2026-12-05): cada insumo pedido con lo que llegó, lo que falta,
 * cuándo se necesita y para qué eventos. Lo atrasado va primero.
 */
export function SeguimientoCompras() {
  const [buscar, setBuscar] = useState("");
  const [filtro, setFiltro] = useState<"pendiente" | "todo">("pendiente");
  const { data = [], isLoading, error, refetch } = useQuery({ queryKey: ["seguimiento-compras"], queryFn: () => seguimientoCompras() });
  const hoy = hoyISO();

  const lineas = useMemo(() => ordenarSeguimiento(data, hoy), [data, hoy]);
  const q = buscar.trim().toLowerCase();
  const visibles = lineas.filter(
    (l) =>
      (filtro === "todo" || l.pendiente > 0) &&
      (!q || l.insumo.toLowerCase().includes(q) || l.proveedor.toLowerCase().includes(q) || l.numero.toLowerCase().includes(q) || l.destinos.some((d) => d.nombre.toLowerCase().includes(q)))
  );
  const atrasados = lineas.filter((l) => estadoSeguimiento(l, hoy) === "atrasado").length;
  const porLlegar = lineas.filter((l) => l.pendiente > 0).length;
  const llegaron = lineas.filter((l) => l.pendiente <= 0).length;

  if (error) return <EstadoError titulo="No se pudo cargar el seguimiento" error={error} onRetry={() => refetch()} />;
  if (isLoading) return <p className="py-10 text-center text-sm text-muted-foreground">Cargando…</p>;

  return (
    <div className="space-y-5">
      <KPIFila>
        <KPI kicker="Atrasados" value={atrasados} tone={atrasados > 0 ? "destructive" : "neutral"} />
        <KPI kicker="Por llegar" value={porLlegar} />
        <KPI kicker="Llegaron (30 días)" value={llegaron} />
      </KPIFila>
      <div className="flex flex-wrap items-center gap-2">
        <Input placeholder="Buscar insumo, proveedor, pedido o evento…" value={buscar} onChange={(e) => setBuscar(e.target.value)} className="h-9 max-w-xs" />
        <div className="inline-flex rounded-md border border-input p-0.5 text-sm">
          {(["pendiente", "todo"] as const).map((f) => (
            <button
              key={f}
              type="button"
              onClick={() => setFiltro(f)}
              className={cn("rounded px-3 py-1", filtro === f ? "bg-muted font-medium text-foreground" : "text-muted-foreground hover:text-foreground")}
            >
              {f === "pendiente" ? "Lo que falta" : "Todo (incluye lo que llegó)"}
            </button>
          ))}
        </div>
      </div>

      {visibles.length === 0 ? (
        <p className="border-y border-border py-10 text-center text-sm text-muted-foreground">
          {lineas.length === 0 ? "No hay pedidos enviados. El seguimiento empieza cuando un pedido se marca como enviado." : "Nada coincide con el filtro."}
        </p>
      ) : (
        <ul className="divide-y divide-border border-y border-border">
          {visibles.map((l) => {
            const est = estadoSeguimiento(l, hoy);
            return (
              <li key={l.item_id} className="grid gap-1 py-3 text-sm md:grid-cols-[minmax(0,2fr)_minmax(0,1.3fr)_minmax(0,1.5fr)_auto] md:items-center md:gap-4">
                <div className="min-w-0">
                  <p className="font-medium text-foreground">{l.insumo}</p>
                  <p className="text-[12.5px] text-muted-foreground">
                    {l.numero} · {l.proveedor}
                  </p>
                </div>
                <div className="tabular-nums">
                  <p>
                    Llegó {formatNumero(l.cantidad_recibida)} de {formatNumero(l.cantidad_pedida)} {l.unidad ?? ""}
                  </p>
                  {l.pendiente > 0 ? (
                    <p className="text-[12.5px] font-medium text-foreground">Falta {formatNumero(l.pendiente)} {l.unidad ?? ""}</p>
                  ) : (
                    l.costo_real != null && <p className="text-[12.5px] text-muted-foreground">Costó {formatCOP(l.costo_real)} (estimado {formatCOP(l.costo_estimado)})</p>
                  )}
                </div>
                <div className="min-w-0 text-[12.5px] text-muted-foreground">
                  {l.fecha_requerida && (
                    <p className={cn(est === "atrasado" && "font-medium text-destructive")}>Se necesita el {formatFecha(l.fecha_requerida)}</p>
                  )}
                  {l.destinos.length > 0 && (
                    <p className="truncate" title={l.destinos.map((d) => d.nombre).join(", ")}>
                      Para {l.destinos.map((d) => d.nombre).join(", ")}
                    </p>
                  )}
                  {l.ultima_recepcion && <p>Última recepción {formatFecha(l.ultima_recepcion)}</p>}
                </div>
                <EstadoPunto tono={TONO[est]}>{ESTADO_SEGUIMIENTO_LABEL[est]}</EstadoPunto>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}

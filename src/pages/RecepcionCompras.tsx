import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Camera, CalendarClock } from "lucide-react";
import { RecepcionDialog } from "@/components/Compras/RecepcionDialog";
import { PageHeader } from "@/components/Layout/PageHeader";
import { EstadoError } from "@/components/EstadoError";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { pedidosCompra, type PedidoCompra } from "@/integrations/supabase/apiCompras";
import { formatFecha, formatNumero } from "@/lib/formato";
import { hoyISO } from "@/lib/seguimientoCompras";
import { cn } from "@/lib/utils";

/**
 * Recepción de compras en bodega (2026-12-05). Pensada para el celular: elegir el pedido que
 * llegó, tomar la foto de la factura, validar lo que leyó la IA y cargar al inventario.
 */
export default function RecepcionComprasPage() {
  const [buscar, setBuscar] = useState("");
  const [recibiendo, setRecibiendo] = useState<PedidoCompra | null>(null);
  const { data = [], isLoading, error, refetch } = useQuery({ queryKey: ["pedidos-compra", false], queryFn: () => pedidosCompra(false) });
  const hoy = hoyISO();
  const q = buscar.trim().toLowerCase();
  const porRecibir = data
    .filter((p) => p.estado === "enviado" || p.estado === "recibido_parcial")
    .filter((p) => !q || p.proveedor.toLowerCase().includes(q) || p.numero.toLowerCase().includes(q) || p.items.some((i) => i.insumo.toLowerCase().includes(q)));

  return (
    <div className="space-y-5">
      <PageHeader title="Recibir compras" description="Elige el pedido que llegó, toma la foto de la factura y valida lo que leyó la IA." />
      <Input placeholder="Buscar proveedor, pedido o insumo…" value={buscar} onChange={(e) => setBuscar(e.target.value)} className="h-11" />
      {error ? (
        <EstadoError titulo="No se pudieron cargar los pedidos" error={error} onRetry={() => refetch()} />
      ) : isLoading ? (
        <p className="py-10 text-center text-sm text-muted-foreground">Cargando…</p>
      ) : porRecibir.length === 0 ? (
        <p className="border-y border-border py-10 text-center text-sm text-muted-foreground">
          {q ? "Ningún pedido coincide con la búsqueda." : "No hay pedidos por recibir. Aparecen aquí cuando compras los envía al proveedor."}
        </p>
      ) : (
        <ul className="divide-y divide-border border-y border-border">
          {porRecibir.map((p) => {
            const pendientes = p.items.filter((i) => (i.cantidad_recibida ?? 0) < i.cantidad_pedida * 0.98);
            const atrasado = !!p.fecha_requerida && p.fecha_requerida < hoy;
            return (
              <li key={p.id} className="space-y-2 py-4">
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <p className="text-[15px] font-semibold text-foreground">{p.proveedor}</p>
                    <p className="text-[12.5px] text-muted-foreground">
                      {p.numero}
                      {p.estado === "recibido_parcial" && " · ya llegó una parte"}
                    </p>
                    {p.fecha_requerida && (
                      <p className={cn("flex items-center gap-1 text-[12.5px]", atrasado ? "font-medium text-destructive" : "text-muted-foreground")}>
                        <CalendarClock className="h-3.5 w-3.5" />
                        {atrasado ? "Se necesitaba el " : "Se necesita el "}
                        {formatFecha(p.fecha_requerida)}
                      </p>
                    )}
                  </div>
                  <Button className="min-h-[44px] shrink-0" onClick={() => setRecibiendo(p)}>
                    <Camera className="mr-2 h-4 w-4" />Recibir
                  </Button>
                </div>
                <p className="text-[12.5px] text-muted-foreground">
                  {pendientes
                    .slice(0, 6)
                    .map((i) => `${i.insumo} ${formatNumero(i.cantidad_pedida - (i.cantidad_recibida ?? 0))} ${i.unidad ?? ""}`.trim())
                    .join(" · ")}
                  {pendientes.length > 6 && ` · y ${pendientes.length - 6} más`}
                </p>
              </li>
            );
          })}
        </ul>
      )}
      {recibiendo && <RecepcionDialog pedido={recibiendo} onClose={() => setRecibiendo(null)} />}
    </div>
  );
}

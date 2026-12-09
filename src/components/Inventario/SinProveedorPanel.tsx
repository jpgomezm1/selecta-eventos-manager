import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { EstadoError } from "@/components/EstadoError";
import { EstadoPunto } from "@/components/Layout/EstadoPunto";
import { agregarProveedorInsumo, insumosSinProveedor, type InsumoSinProveedor } from "@/integrations/supabase/apiCompras";
import { listProveedores } from "@/integrations/supabase/apiProveedores";
import { useCan } from "@/hooks/useCan";
import { mensajeError } from "@/lib/errores";
import { formatCantidad, formatFecha } from "@/lib/formato";

function Fila({ x, puede }: { x: InsumoSinProveedor; puede: boolean }) {
  const qc = useQueryClient();
  const proveedores = useQuery({ queryKey: ["proveedores"], queryFn: listProveedores, enabled: puede });
  const [prov, setProv] = useState("");
  const [cant, setCant] = useState("");
  const [unidad, setUnidad] = useState(x.unidad ?? "");
  const [precio, setPrecio] = useState("");
  const num = (s: string) => Number(s.replace(/\./g, "").replace(",", "."));
  const guardar = useMutation({
    mutationFn: () => agregarProveedorInsumo({ ingredienteId: x.ingrediente_id, proveedorId: prov, cantidad: num(cant), unidad, precio: num(precio) }),
    onSuccess: (n) => {
      toast.success(n ? `Proveedor asignado: ${n} ${n === 1 ? "renglón pasó" : "renglones pasaron"} a Compras` : "Proveedor asignado");
      qc.invalidateQueries({ queryKey: ["insumos-sin-proveedor"] });
      qc.invalidateQueries({ queryKey: ["bandeja-compras"] });
    },
    onError: (e) => toast.error("No se pudo asignar", { description: mensajeError(e) }),
  });
  return (
    <li className="space-y-2 py-3">
      <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
        <span className="text-sm font-medium text-foreground">{x.insumo}</span>
        {x.pedido_en_eventos > 0 && (
          <EstadoPunto tono="warning">
            Pedido: {formatCantidad(x.pedido_en_eventos, x.unidad)} {x.unidad}
          </EstadoPunto>
        )}
        {x.eventos.length > 0 && (
          <span className="text-xs text-muted-foreground">{x.eventos.map((e) => `${e.evento} (${formatFecha(e.fecha)})`).join(" · ")}</span>
        )}
      </div>
      {puede && (
        <div className="flex flex-wrap items-center gap-2">
          <Select value={prov} onValueChange={setProv}>
            <SelectTrigger className="h-9 w-52 text-sm" aria-label={`Proveedor de ${x.insumo}`}><SelectValue placeholder="Proveedor" /></SelectTrigger>
            <SelectContent>
              {(proveedores.data ?? []).filter((p) => p.activo).map((p) => <SelectItem key={p.id} value={p.id}>{p.nombre}</SelectItem>)}
            </SelectContent>
          </Select>
          <Input className="h-9 w-24 text-right" inputMode="decimal" placeholder="Empaque" aria-label="Cantidad del empaque" value={cant} onChange={(e) => setCant(e.target.value)} />
          <Input className="h-9 w-20" placeholder="Unidad" aria-label="Unidad del empaque" value={unidad} onChange={(e) => setUnidad(e.target.value)} />
          <Input className="h-9 w-32 text-right" inputMode="numeric" placeholder="Precio" aria-label="Precio del empaque" value={precio} onChange={(e) => setPrecio(e.target.value)} />
          <Button size="sm" className="h-9" disabled={!prov || !(num(cant) > 0) || !(num(precio) >= 0) || precio === "" || guardar.isPending} onClick={() => guardar.mutate()}>
            Asignar
          </Button>
        </div>
      )}
    </li>
  );
}

/**
 * Recorrido #30 (decisión de JP) · los insumos sin ningún proveedor no viven en Compras: se resuelven aquí.
 * Las preparaciones propias (salsas, bases con receta) no salen: se producen, no se compran.
 */
export default function SinProveedorPanel() {
  const can = useCan();
  const puede = can(["admin", "compras"]);
  const { data = [], isLoading, error, refetch } = useQuery({ queryKey: ["insumos-sin-proveedor"], queryFn: insumosSinProveedor });
  const [todos, setTodos] = useState(false);
  if (error) return <EstadoError titulo="No se pudo cargar la lista" error={error} onRetry={() => refetch()} />;
  if (isLoading) return <p className="py-10 text-center text-sm text-muted-foreground">Cargando…</p>;
  const pedidos = data.filter((x) => x.pedido_en_eventos > 0);
  const lista = todos ? data : pedidos;
  return (
    <div className="space-y-3">
      <p className="text-[13px] text-muted-foreground">
        {pedidos.length > 0
          ? `${pedidos.length} ${pedidos.length === 1 ? "insumo lo piden" : "insumos los piden"} eventos y no tienen proveedor: asígnalo con su empaque y precio para que pasen a Compras.`
          : "Ningún evento está esperando un insumo sin proveedor."}{" "}
        {data.length - pedidos.length > 0 && (
          <Button variant="link" className="h-auto p-0 text-[13px]" onClick={() => setTodos((v) => !v)}>
            {todos ? "Ver solo los que piden eventos" : `Ver también los otros ${data.length - pedidos.length} sin proveedor`}
          </Button>
        )}
      </p>
      {lista.length > 0 && (
        <ul className="divide-y divide-border border-y border-border">
          {lista.map((x) => <Fila key={x.ingrediente_id} x={x} puede={puede} />)}
        </ul>
      )}
    </div>
  );
}

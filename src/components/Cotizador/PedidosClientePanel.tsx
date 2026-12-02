import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Check, MessageSquarePlus, RotateCcw, X } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { listarPedidosCliente, resolverPedidoCliente } from "@/integrations/supabase/apiShare";
import { confirmar } from "@/lib/confirmar";
import { mensajeError } from "@/lib/errores";
import { formatFecha, formatNumero } from "@/lib/formato";
import { ESTADO_PEDIDO_LABEL, TIPO_PEDIDO_CORTO, type EstadoPedido, type PedidoCliente } from "@/lib/pedidosCliente";
import { cn } from "@/lib/utils";

/**
 * "Pedidos del cliente": lo que el cliente pidió cambiar desde el enlace de la
 * propuesta. El comercial ajusta la cotización y marca cada pedido aplicado o
 * descartado.
 */
export function PedidosClientePanel({
  cotizacionId,
  versiones,
}: {
  cotizacionId: string;
  versiones: Array<{ id: string; nombre_opcion: string }>;
}) {
  const qc = useQueryClient();
  const [verResueltos, setVerResueltos] = useState(false);
  const { data: pedidos = [], isLoading } = useQuery({
    queryKey: ["pedidos-cliente", cotizacionId],
    queryFn: () => listarPedidosCliente(cotizacionId),
  });

  const { mutate: resolver, isPending, variables } = useMutation({
    mutationFn: ({ id, estado }: { id: string; estado: EstadoPedido }) => resolverPedidoCliente(id, estado),
    onSuccess: (_, { estado }) => {
      toast.success(estado === "pendiente" ? "Pedido devuelto a pendientes" : `Pedido marcado como ${ESTADO_PEDIDO_LABEL[estado].toLowerCase()}`);
      qc.invalidateQueries({ queryKey: ["pedidos-cliente", cotizacionId] });
    },
    onError: (e) => toast.error("No se pudo actualizar el pedido", { description: mensajeError(e) }),
  });

  const pendientes = pedidos.filter((p) => p.estado === "pendiente");
  const resueltos = pedidos.filter((p) => p.estado !== "pendiente");
  if (isLoading || pedidos.length === 0) return null;

  const opcion = (id: string | null) => versiones.find((v) => v.id === id)?.nombre_opcion;
  const titulo = (p: PedidoCliente) =>
    `${TIPO_PEDIDO_CORTO[p.tipo]}${p.item_nombre ? ` · ${p.item_nombre}` : ""}${
      p.tipo === "cantidad" && p.cantidad != null ? ` → ${formatNumero(p.cantidad)}` : ""
    }`;

  const descartar = async (p: PedidoCliente) => {
    if (!(await confirmar({ title: `¿Descartar el pedido "${titulo(p)}"?`, description: "El cliente lo verá como descartado.", confirmText: "Descartar", destructive: true }))) return;
    resolver({ id: p.id, estado: "descartado" });
  };

  const Fila = ({ p }: { p: PedidoCliente }) => {
    const ocupado = isPending && variables?.id === p.id;
    return (
      <li className="space-y-1.5 py-3">
        <div className="flex flex-wrap items-baseline justify-between gap-x-2 gap-y-1">
          <span className="text-sm font-medium text-foreground">{titulo(p)}</span>
          {p.estado !== "pendiente" && (
            <Badge variant="outline" className={cn("font-normal", p.estado === "aplicado" ? "border-primary/40 text-primary" : "text-muted-foreground")}>
              {ESTADO_PEDIDO_LABEL[p.estado]}
            </Badge>
          )}
        </div>
        {p.nota && <p className="whitespace-pre-line text-sm text-muted-foreground">{p.nota}</p>}
        <p className="text-xs text-muted-foreground">
          {formatFecha(p.created_at)}
          {opcion(p.version_id) ? ` · ${opcion(p.version_id)}` : ""}
        </p>
        <div className="flex flex-wrap gap-2 pt-1">
          {p.estado === "pendiente" ? (
            <>
              <Button size="sm" variant="outline" disabled={ocupado} onClick={() => resolver({ id: p.id, estado: "aplicado" })}>
                <Check className="mr-1 h-3.5 w-3.5" /> Aplicado
              </Button>
              <Button size="sm" variant="ghost" disabled={ocupado} onClick={() => descartar(p)}>
                <X className="mr-1 h-3.5 w-3.5" /> Descartar
              </Button>
            </>
          ) : (
            <Button size="sm" variant="ghost" disabled={ocupado} onClick={() => resolver({ id: p.id, estado: "pendiente" })}>
              <RotateCcw className="mr-1 h-3.5 w-3.5" /> Volver a pendiente
            </Button>
          )}
        </div>
      </li>
    );
  };

  return (
    <section aria-labelledby="pedidos-cliente" className="space-y-2">
      <h2 id="pedidos-cliente" className="flex items-center gap-1.5 text-[15px] font-semibold text-foreground">
        <MessageSquarePlus className="h-3.5 w-3.5 text-muted-foreground" strokeWidth={1.75} aria-hidden />
        Pedidos del cliente
        {pendientes.length > 0 && (
          <span className="ml-auto inline-flex items-center gap-1.5 text-[12.5px] font-normal text-warning">
            <span className="h-1.5 w-1.5 rounded-full bg-warning" aria-hidden />
            {pendientes.length} pendiente{pendientes.length === 1 ? "" : "s"}
          </span>
        )}
      </h2>
      <div>
        {pendientes.length === 0 ? (
          <p className="text-sm text-muted-foreground">No hay pedidos pendientes.</p>
        ) : (
          <ul className="divide-y divide-border">
            {pendientes.map((p) => (
              <Fila key={p.id} p={p} />
            ))}
          </ul>
        )}
        {resueltos.length > 0 && (
          <div className="mt-2 border-t border-border pt-2">
            <Button variant="link" size="sm" className="h-auto px-0" onClick={() => setVerResueltos((v) => !v)} aria-expanded={verResueltos}>
              {verResueltos ? "Ocultar resueltos" : `Ver resueltos (${resueltos.length})`}
            </Button>
            {verResueltos && (
              <ul className="divide-y divide-border">
                {resueltos.map((p) => (
                  <Fila key={p.id} p={p} />
                ))}
              </ul>
            )}
          </div>
        )}
      </div>
    </section>
  );
}

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Tent } from "lucide-react";
import { toast } from "sonner";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { useCan } from "@/hooks/useCan";
import { listProveedores } from "@/integrations/supabase/apiProveedores";
import { asignarProveedorTercero, estadoCuentaTercero, listTercerosEvento } from "@/integrations/supabase/apiTerceros";
import { mensajeError } from "@/lib/errores";
import { formatCOP, formatFecha } from "@/lib/formato";

/**
 * Servicios de terceros del evento (carpa, planta…): qué se contrató, a quién y
 * cómo va la cuenta por pagar. El costo y la cuenta los crea la base al confirmar.
 */
export function TercerosEventoCard({ eventoId }: { eventoId: string }) {
  const can = useCan();
  const verCosto = can(["admin", "comercial", "finanzas", "compras", "gerencia"]);
  const verPrecio = can(["admin", "comercial", "finanzas", "gerencia"]);
  const puedeAsignar = can(["admin", "finanzas", "compras", "comercial"]);
  const qc = useQueryClient();

  const { data: terceros = [] } = useQuery({
    queryKey: ["evento-terceros", eventoId],
    queryFn: () => listTercerosEvento(eventoId),
  });
  const { data: proveedores = [] } = useQuery({
    queryKey: ["proveedores"],
    queryFn: listProveedores,
    enabled: puedeAsignar && terceros.length > 0,
  });

  const asignar = useMutation({
    mutationFn: ({ id, proveedorId }: { id: string; proveedorId: string }) => asignarProveedorTercero(id, proveedorId),
    onSuccess: () => {
      toast.success("Proveedor guardado");
      qc.invalidateQueries({ queryKey: ["evento-terceros", eventoId] });
    },
    onError: (e) => toast.error("No se pudo guardar el proveedor", { description: mensajeError(e) }),
  });

  if (terceros.length === 0) return null;

  return (
    <section className="space-y-2" aria-labelledby="titulo-terceros-evento">
      <h3 id="titulo-terceros-evento" className="flex items-center gap-2 border-b border-border pb-2 text-[14px] font-semibold text-foreground">
        <Tent className="h-3.5 w-3.5 text-muted-foreground" strokeWidth={1.75} aria-hidden />
        Servicios de terceros
        <span className="text-[12px] font-normal tabular-nums text-muted-foreground">{terceros.length}</span>
      </h3>
      <ul>
        {terceros.map((t) => {
          const editable =
            puedeAsignar && (!t.cuentas_por_pagar || (t.cuentas_por_pagar.origen === "tercero" && t.cuentas_por_pagar.estado === "pendiente"));
          return (
            <li key={t.id} className="grid gap-2 border-b border-border/60 py-2 sm:grid-cols-[minmax(0,1fr)_14rem_auto] sm:items-center">
              <div className="min-w-0">
                <p className="truncate text-[13px] text-foreground">
                  {t.descripcion} <span className="text-muted-foreground">× {t.cantidad}</span>
                </p>
                <p className="text-[12px] tabular-nums text-muted-foreground">
                  {verPrecio && <>Cobra {formatCOP(t.subtotal)}</>}
                  {verPrecio && verCosto && " · "}
                  {verCosto && <>cuesta {formatCOP(t.costo_unitario * t.cantidad)}</>}
                  {(verPrecio || verCosto) && " · "}
                  {estadoCuentaTercero(t)}
                  {t.cuentas_por_pagar && t.cuentas_por_pagar.estado === "pendiente" && <> · vence {formatFecha(t.cuentas_por_pagar.vencimiento)}</>}
                </p>
              </div>
              {editable ? (
                <Select
                  value={t.proveedor_id ?? undefined}
                  onValueChange={(v) => asignar.mutate({ id: t.id, proveedorId: v })}
                  disabled={asignar.isPending}
                >
                  <SelectTrigger aria-label={`Proveedor de ${t.descripcion}`}>
                    <SelectValue placeholder="Elegir proveedor" />
                  </SelectTrigger>
                  <SelectContent>
                    {proveedores
                      .filter((p) => p.activo || p.id === t.proveedor_id)
                      .map((p) => (
                        <SelectItem key={p.id} value={p.id}>{p.nombre}</SelectItem>
                      ))}
                  </SelectContent>
                </Select>
              ) : (
                <p className="text-[13px] text-foreground">{t.proveedores?.nombre ?? "Sin proveedor"}</p>
              )}
              <span />
            </li>
          );
        })}
      </ul>
    </section>
  );
}

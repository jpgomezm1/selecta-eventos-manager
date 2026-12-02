import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Truck } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { formatCOP } from "@/lib/formato";
import { mensajeError } from "@/lib/errores";
import { listProveedores } from "@/integrations/supabase/apiProveedores";
import { registrarApoyo, type RutaAprobada } from "@/integrations/supabase/apiOptimizador";

/**
 * F3.1.7 · vehículos de apoyo del plan aprobado: al contratarlo se registra proveedor y costo, se crea la
 * cuenta por pagar y el costo real se reparte entre los eventos de la ruta.
 */
export function ApoyoContratacion({ rutas, puedeRegistrar, semana }: { rutas: RutaAprobada[]; puedeRegistrar: boolean; semana: string }) {
  const apoyos = rutas.filter((r) => r.es_apoyo);
  const [abierta, setAbierta] = useState<RutaAprobada | null>(null);
  const [proveedor, setProveedor] = useState("");
  const [costo, setCosto] = useState("");
  const [factura, setFactura] = useState("");
  const qc = useQueryClient();
  const { data: proveedores = [] } = useQuery({ queryKey: ["proveedores"], queryFn: listProveedores, enabled: !!abierta });

  const registrar = useMutation({
    mutationFn: () => registrarApoyo(abierta!.id, proveedor, Number(costo), factura),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["rutas-aprobadas", semana] });
      toast.success("Apoyo registrado: se creó la cuenta por pagar y el costo pasó a los eventos");
      setAbierta(null);
    },
    onError: (e) => toast.error("No se pudo registrar el apoyo", { description: mensajeError(e) }),
  });

  if (apoyos.length === 0) return null;
  const abrir = (r: RutaAprobada) => {
    setAbierta(r);
    setProveedor(r.apoyo_proveedor_id ?? "");
    setCosto(String(r.apoyo_costo ?? r.costo ?? ""));
    setFactura("");
  };

  return (
    <div className="space-y-2 border-l-2 border-warning py-1 pl-3 text-[13px]">
      <p className="flex items-center gap-1.5 font-medium text-foreground"><Truck className="h-4 w-4 text-warning" /> Vehículos de apoyo del plan aprobado</p>
      {apoyos.map((r) => {
        const pagada = r.apoyo_cxp_estado && r.apoyo_cxp_estado !== "pendiente";
        return (
          <div key={r.id} className="flex flex-wrap items-center justify-between gap-2">
            <span>
              {r.paradas.filter((p) => p.evento && p.tipo !== "cargue").map((p) => p.evento).filter((v, i, a) => a.indexOf(v) === i).join(", ")}
              {r.apoyo_proveedor ? (
                <span className="text-muted-foreground">
                  {" "}· contratado con {r.apoyo_proveedor} por {formatCOP(r.apoyo_costo ?? 0)}
                  {r.costo_estimado != null ? ` (estimado ${formatCOP(r.costo_estimado)})` : ""} · cuenta por pagar {r.apoyo_cxp_estado ?? "—"}
                </span>
              ) : (
                <span className="text-warning"> · sin contratar (estimado {formatCOP(r.costo)})</span>
              )}
            </span>
            {puedeRegistrar && !pagada && (
              <Button size="sm" variant="ghost" onClick={() => abrir(r)}>
                {r.apoyo_proveedor ? "Corregir" : "Registrar contratación"}
              </Button>
            )}
          </div>
        );
      })}

      <Dialog open={!!abierta} onOpenChange={(o) => !o && setAbierta(null)}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>Vehículo de apoyo contratado</DialogTitle>
            <DialogDescription>Crea la cuenta por pagar al proveedor y reparte el costo real entre los eventos de la ruta.</DialogDescription>
          </DialogHeader>
          <div className="space-y-3 text-sm">
            <label className="block space-y-1">
              <span className="text-xs font-medium text-muted-foreground">Proveedor</span>
              <Select value={proveedor} onValueChange={setProveedor}>
                <SelectTrigger><SelectValue placeholder="Elige el proveedor" /></SelectTrigger>
                <SelectContent>
                  {proveedores.filter((p) => p.activo).map((p) => <SelectItem key={p.id} value={p.id}>{p.nombre}</SelectItem>)}
                </SelectContent>
              </Select>
              <span className="block text-xs text-muted-foreground">Si no está, créalo en Proveedores.</span>
            </label>
            <label className="block space-y-1">
              <span className="text-xs font-medium text-muted-foreground">Costo del apoyo</span>
              <Input type="number" min={0} value={costo} onChange={(e) => setCosto(e.target.value)} />
            </label>
            <label className="block space-y-1">
              <span className="text-xs font-medium text-muted-foreground">Número de factura (opcional)</span>
              <Input value={factura} onChange={(e) => setFactura(e.target.value)} />
            </label>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setAbierta(null)}>Cancelar</Button>
            <Button disabled={!proveedor || !(Number(costo) > 0) || registrar.isPending} onClick={() => registrar.mutate()}>
              {registrar.isPending ? "Registrando…" : "Registrar"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

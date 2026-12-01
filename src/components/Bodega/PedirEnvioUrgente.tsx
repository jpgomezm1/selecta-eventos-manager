import { useState } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { Truck } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { conteoDetalle } from "@/integrations/supabase/apiConteos";
import { pedirEnvioUrgente, type CausaEnvio } from "@/integrations/supabase/apiEncargado";
import { mensajeError } from "@/lib/errores";

const CAUSAS: { value: CausaEnvio; label: string }[] = [
  { value: "error_despacho", label: "No llegó o llegó roto" },
  { value: "pedido_cliente", label: "El cliente pidió más" },
  { value: "otro", label: "Otro" },
];

/**
 * El menaje no se cuenta en el lugar del evento (solo en bodega): si algo hace falta,
 * el encargado lo pide aquí y bodega, logística y el comercial reciben el aviso.
 */
export function PedirEnvioUrgente({ eventoId, remisionId, nombreEvento }: { eventoId: string; remisionId: string; nombreEvento: string }) {
  const [abierto, setAbierto] = useState(false);
  const [cantidades, setCantidades] = useState<Record<string, string>>({});
  const [causa, setCausa] = useState<CausaEnvio>("error_despacho");
  const items = useQuery({ queryKey: ["conteo-detalle", remisionId], queryFn: () => conteoDetalle(remisionId), enabled: abierto });

  const pedidos = Object.entries(cantidades)
    .map(([menaje_id, c]) => ({ menaje_id, cantidad: Math.floor(Number(c)) }))
    .filter((x) => x.cantidad > 0);

  const pedir = useMutation({
    mutationFn: () => pedirEnvioUrgente(eventoId, pedidos, causa),
    onSuccess: () => {
      toast.success("Envío urgente pedido: se avisó a bodega, logística y al comercial");
      setAbierto(false);
      setCantidades({});
    },
    onError: (e) => toast.error("No se pudo pedir el envío", { description: mensajeError(e) }),
  });

  return (
    <>
      <Button variant="outline" className="h-11" onClick={() => setAbierto(true)}>
        <Truck className="mr-2 h-4 w-4" />
        Pedir envío urgente
      </Button>
      <Dialog open={abierto} onOpenChange={setAbierto}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>Envío urgente · {nombreEvento}</DialogTitle>
            <DialogDescription>Escribe cuánto falta de cada ítem. El menaje se cuenta en bodega al regresar, no aquí.</DialogDescription>
          </DialogHeader>
          <div className="space-y-3">
            <Select value={causa} onValueChange={(v) => setCausa(v as CausaEnvio)}>
              <SelectTrigger aria-label="Motivo"><SelectValue /></SelectTrigger>
              <SelectContent>
                {CAUSAS.map((c) => <SelectItem key={c.value} value={c.value}>{c.label}</SelectItem>)}
              </SelectContent>
            </Select>
            {items.isLoading ? (
              <p className="text-sm italic text-muted-foreground">Cargando la remisión…</p>
            ) : (items.data ?? []).length === 0 ? (
              <p className="text-sm text-muted-foreground">La remisión no tiene ítems.</p>
            ) : (
              <ul className="max-h-72 divide-y divide-border overflow-y-auto rounded-md border border-border">
                {(items.data ?? []).map((i) => (
                  <li key={i.menaje_id} className="flex items-center justify-between gap-3 px-3 py-2 text-sm">
                    <span className="min-w-0">
                      {i.nombre}
                      <span className="block text-xs text-muted-foreground">salieron {i.despachado}</span>
                    </span>
                    <Input
                      type="number"
                      inputMode="numeric"
                      min={0}
                      className="h-9 w-20 text-right"
                      aria-label={`Cantidad de ${i.nombre}`}
                      value={cantidades[i.menaje_id] ?? ""}
                      onChange={(ev) => setCantidades((c) => ({ ...c, [i.menaje_id]: ev.target.value }))}
                    />
                  </li>
                ))}
              </ul>
            )}
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setAbierto(false)}>Cancelar</Button>
            <Button disabled={pedidos.length === 0 || pedir.isPending} onClick={() => pedir.mutate()}>
              {pedir.isPending ? "Pidiendo…" : "Pedir a bodega"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}

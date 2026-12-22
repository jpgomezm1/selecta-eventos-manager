import { useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Check, ChevronsUpDown, Plus, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Command, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList } from "@/components/ui/command";
import { CampoFecha } from "@/components/Forms/CampoFecha";
import { getIngredientesCatalogo } from "@/integrations/supabase/apiCotizador";
import { crearCompraGeneral } from "@/integrations/supabase/apiCompras";
import { mensajeError } from "@/lib/errores";
import { hoyISO } from "@/lib/seguimientoCompras";
import { cn } from "@/lib/utils";

type Linea = { ingrediente_id: string; nombre: string; unidad: string; cantidad: string };

/**
 * Recorrido #43 · compra por fuera de los eventos (reposición, insumos generales). Queda como solicitud
 * "Compra general": entra a la bandeja con el proveedor principal de cada insumo y se pide como cualquier otra.
 */
export function CompraGeneralDialog({ abierto, onClose }: { abierto: boolean; onClose: () => void }) {
  const qc = useQueryClient();
  const { data: insumos = [] } = useQuery({ queryKey: ["ingredientes-catalogo"], queryFn: getIngredientesCatalogo, enabled: abierto });
  const comprables = useMemo(() => insumos.filter((i) => !(i as { receta_id?: string | null }).receta_id), [insumos]);
  const [lineas, setLineas] = useState<Linea[]>([]);
  const [fecha, setFecha] = useState(hoyISO());
  const [motivo, setMotivo] = useState("");
  const [buscando, setBuscando] = useState(false);

  const cerrar = () => {
    setLineas([]);
    setMotivo("");
    setFecha(hoyISO());
    onClose();
  };
  const crear = useMutation({
    mutationFn: () =>
      crearCompraGeneral(
        lineas.map((l) => ({ ingrediente_id: l.ingrediente_id, cantidad: Number(l.cantidad.replace(",", ".")) })),
        fecha,
        motivo
      ),
    onSuccess: () => {
      toast.success("Compra general agregada a Por pedir");
      qc.invalidateQueries({ queryKey: ["bandeja-compras"] });
      cerrar();
    },
    onError: (e) => toast.error("No se pudo registrar", { description: mensajeError(e) }),
  });
  const valido = lineas.length > 0 && lineas.every((l) => Number(l.cantidad.replace(",", ".")) > 0) && motivo.trim().length > 0;

  return (
    <Dialog open={abierto} onOpenChange={(o) => !o && cerrar()}>
      <DialogContent className="sm:max-w-xl">
        <DialogHeader>
          <DialogTitle>Compra general</DialogTitle>
          <DialogDescription>Para reponer o comprar insumos que no son de un evento. Entra a "Por pedir" con el proveedor principal de cada insumo.</DialogDescription>
        </DialogHeader>
        <div className="space-y-4">
          <div className="grid gap-3 sm:grid-cols-[1fr_160px]">
            <div className="space-y-1.5">
              <Label htmlFor="cg-motivo">Para qué *</Label>
              <Input id="cg-motivo" value={motivo} onChange={(e) => setMotivo(e.target.value)} placeholder="Reposición de secos, aseo de cocina…" />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="cg-fecha">Se necesita el</Label>
              <CampoFecha id="cg-fecha" value={fecha} onChange={setFecha} min={hoyISO()} />
            </div>
          </div>

          <div className="space-y-2">
            {lineas.map((l, i) => (
              <div key={l.ingrediente_id} className="flex items-center gap-2">
                <span className="min-w-0 flex-1 truncate text-sm">{l.nombre}</span>
                <Input
                  className="h-9 w-28 text-right tabular-nums"
                  inputMode="decimal"
                  aria-label={`Cantidad de ${l.nombre}`}
                  value={l.cantidad}
                  onChange={(e) => setLineas((ls) => ls.map((x, j) => (j === i ? { ...x, cantidad: e.target.value } : x)))}
                />
                <span className="w-10 text-xs text-muted-foreground">{l.unidad}</span>
                <Button size="icon" variant="ghost" className="h-8 w-8" aria-label={`Quitar ${l.nombre}`} onClick={() => setLineas((ls) => ls.filter((_, j) => j !== i))}>
                  <X className="h-4 w-4" />
                </Button>
              </div>
            ))}
            <Popover modal open={buscando} onOpenChange={setBuscando}>
              <PopoverTrigger asChild>
                <Button variant="outline" size="sm" className="w-full justify-between font-normal" role="combobox" aria-expanded={buscando}>
                  <span className="flex items-center gap-2 text-muted-foreground"><Plus className="h-4 w-4" />Agregar insumo</span>
                  <ChevronsUpDown className="h-4 w-4 opacity-50" />
                </Button>
              </PopoverTrigger>
              <PopoverContent className="w-[420px] p-0" align="start">
                <Command>
                  <CommandInput placeholder="Buscar insumo…" />
                  <CommandList className="max-h-72">
                    <CommandEmpty>No hay insumos con ese nombre.</CommandEmpty>
                    <CommandGroup>
                      {comprables.map((ins) => {
                        const ya = lineas.some((l) => l.ingrediente_id === ins.id);
                        return (
                          <CommandItem
                            key={ins.id}
                            value={ins.nombre}
                            disabled={ya}
                            onSelect={() => {
                              setLineas((ls) => [...ls, { ingrediente_id: ins.id, nombre: ins.nombre, unidad: ins.unidad, cantidad: "" }]);
                              setBuscando(false);
                            }}
                          >
                            <Check className={cn("mr-2 h-4 w-4", ya ? "opacity-100" : "opacity-0")} />
                            {ins.nombre}
                            <span className="ml-auto text-xs text-muted-foreground">{ins.unidad}</span>
                          </CommandItem>
                        );
                      })}
                    </CommandGroup>
                  </CommandList>
                </Command>
              </PopoverContent>
            </Popover>
          </div>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={cerrar}>Cancelar</Button>
          <Button disabled={!valido || crear.isPending} onClick={() => crear.mutate()}>Agregar a Por pedir</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

import { useEffect, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Flame, Plus, Save, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { guardarEquipoSitio, listarEquipoSitio, menajeParaEquipo } from "@/integrations/supabase/apiCotizador";
import { mensajeError } from "@/lib/errores";

interface Fila {
  menaje_id: string;
  nombre: string;
  cantidad: number;
  por_porciones: number;
}

/**
 * F2.3.7 · equipo de cocina que el plato necesita en el lugar. Fijo (una estufa sirve
 * para todo el evento) o por cada cierta cantidad de porciones (1 chafing cada 50).
 */
export function EquipoSitioEditor({ platoId }: { platoId: string }) {
  const qc = useQueryClient();
  const equipo = useQuery({ queryKey: ["equipo-sitio", platoId], queryFn: () => listarEquipoSitio(platoId) });
  const catalogo = useQuery({ queryKey: ["menaje-equipo"], queryFn: menajeParaEquipo });
  const [filas, setFilas] = useState<Fila[]>([]);
  const [nuevo, setNuevo] = useState("");
  const [cambiado, setCambiado] = useState(false);

  useEffect(() => {
    setFilas(equipo.data ?? []);
    setCambiado(false);
  }, [equipo.data]);

  const guardar = useMutation({
    mutationFn: () => guardarEquipoSitio(platoId, filas),
    onSuccess: () => {
      toast.success("Equipo guardado: se agrega solo al menaje de los eventos con este plato");
      setCambiado(false);
      qc.invalidateQueries({ queryKey: ["equipo-sitio", platoId] });
    },
    onError: (e) => toast.error("No se pudo guardar", { description: mensajeError(e) }),
  });

  const set = (id: string, patch: Partial<Fila>) => {
    setFilas((fs) => fs.map((f) => (f.menaje_id === id ? { ...f, ...patch } : f)));
    setCambiado(true);
  };
  const opciones = (catalogo.data ?? []).filter((m) => !filas.some((f) => f.menaje_id === m.id));

  return (
    <div className="space-y-2 rounded-md border border-border p-3">
      <p className="flex items-center gap-2 text-sm font-medium"><Flame className="h-4 w-4" />Equipo de cocina en el lugar</p>
      {filas.length === 0 && <p className="text-xs text-muted-foreground">Agrega lo que hay que llevar para terminarlo allá (estufa, chafing, horno…).</p>}
      {filas.map((f) => (
        <div key={f.menaje_id} className="flex flex-wrap items-center gap-2 text-sm">
          <span className="min-w-0 flex-1">{f.nombre}</span>
          <Input className="h-8 w-16 text-right" inputMode="numeric" aria-label={`Cantidad de ${f.nombre}`} value={String(f.cantidad)}
            onChange={(e) => set(f.menaje_id, { cantidad: Math.max(0, Number(e.target.value) || 0) })} />
          <Select value={f.por_porciones > 0 ? "por" : "fijo"} onValueChange={(v) => set(f.menaje_id, { por_porciones: v === "fijo" ? 0 : f.por_porciones || 50 })}>
            <SelectTrigger className="h-8 w-40 text-xs"><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value="fijo">por evento</SelectItem>
              <SelectItem value="por">por cada… porciones</SelectItem>
            </SelectContent>
          </Select>
          {f.por_porciones > 0 && (
            <Input className="h-8 w-16 text-right" inputMode="numeric" aria-label="Porciones" value={String(f.por_porciones)}
              onChange={(e) => set(f.menaje_id, { por_porciones: Math.max(1, Number(e.target.value) || 1) })} />
          )}
          <Button size="icon" variant="ghost" className="h-8 w-8" aria-label={`Quitar ${f.nombre}`}
            onClick={() => { setFilas((fs) => fs.filter((x) => x.menaje_id !== f.menaje_id)); setCambiado(true); }}>
            <X className="h-4 w-4" />
          </Button>
        </div>
      ))}
      <div className="flex flex-wrap items-center gap-2">
        <Select value={nuevo} onValueChange={setNuevo}>
          <SelectTrigger className="h-8 flex-1 text-sm"><SelectValue placeholder="Agregar equipo de bodega" /></SelectTrigger>
          <SelectContent>
            {opciones.map((m) => <SelectItem key={m.id} value={m.id}>{m.nombre}{m.tipo_bodega === "equipo_cocina" ? "" : ` · ${m.categoria ?? ""}`}</SelectItem>)}
          </SelectContent>
        </Select>
        <Button size="sm" variant="outline" className="h-8" disabled={!nuevo}
          onClick={() => {
            const m = (catalogo.data ?? []).find((x) => x.id === nuevo);
            if (m) setFilas((fs) => [...fs, { menaje_id: m.id, nombre: m.nombre, cantidad: 1, por_porciones: 0 }]);
            setNuevo("");
            setCambiado(true);
          }}>
          <Plus className="mr-1 h-4 w-4" />Agregar
        </Button>
        {cambiado && <Button size="sm" className="h-8" disabled={guardar.isPending} onClick={() => guardar.mutate()}><Save className="mr-1 h-4 w-4" />Guardar equipo</Button>}
      </div>
    </div>
  );
}

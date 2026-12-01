import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { useAuth } from "@/hooks/useAuth";
import { hasAnyRole } from "@/types/roles";
import { formatCOP } from "@/lib/formato";
import { mensajeError } from "@/lib/errores";
import { listarPeajes } from "@/integrations/supabase/apiTramos";
import { guardarTarifaPeaje } from "@/integrations/supabase/apiVehiculos";

/** F2.4.5 · peajes de Antioquia con su tarifa por categoría (se actualiza cada enero). */
export function PeajesPanel() {
  const { roles } = useAuth();
  const puedeEditar = hasAnyRole(roles, ["admin", "logistica"]);
  const qc = useQueryClient();
  const [categoria, setCategoria] = useState("3");
  const [edicion, setEdicion] = useState<Record<string, string>>({});
  const { data: peajes = [], isLoading } = useQuery({ queryKey: ["peajes"], queryFn: listarPeajes });

  const guardar = useMutation({
    mutationFn: (p: { id: string; tarifas: Record<string, number>; valor: number | null }) => {
      const tarifas = { ...p.tarifas };
      if (p.valor == null) delete tarifas[categoria];
      else tarifas[categoria] = p.valor;
      return guardarTarifaPeaje(p.id, tarifas);
    },
    onSuccess: (_r, p) => {
      qc.invalidateQueries({ queryKey: ["peajes"] });
      setEdicion((e) => {
        const n = { ...e };
        delete n[p.id];
        return n;
      });
      toast.success("Tarifa guardada: las rutas se recalculan al abrir cada evento");
    },
    onError: (e) => toast.error("No se pudo guardar la tarifa", { description: mensajeError(e) }),
  });

  const sinPrecio = peajes.filter((p) => p.activo && p.tarifas[categoria] == null).length;

  return (
    <section className="space-y-3">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 className="kicker">Peajes</h2>
          <p className="text-[13px] text-muted-foreground">
            Se detectan sobre la ruta de cada tramo y se cobran con la categoría del vehículo.
            {sinPrecio > 0 && <span className="text-warning"> {sinPrecio} sin precio para la categoría {categoria}.</span>}
          </p>
        </div>
        <Select value={categoria} onValueChange={setCategoria}>
          <SelectTrigger className="h-9 w-48" aria-label="Categoría"><SelectValue /></SelectTrigger>
          <SelectContent>
            {["1", "2", "3", "4", "5", "6"].map((c) => <SelectItem key={c} value={c}>Categoría {c}</SelectItem>)}
          </SelectContent>
        </Select>
      </div>
      {isLoading ? (
        <p className="text-sm italic text-muted-foreground">Cargando peajes…</p>
      ) : (
        <div className="overflow-x-auto rounded-md border border-border">
          <table className="w-full text-[13px]">
            <thead>
              <tr className="border-b border-border text-left text-[10px] uppercase tracking-[0.16em] text-muted-foreground">
                <th className="px-3 py-2">Peaje</th>
                <th className="px-3 py-2">Corredor</th>
                <th className="px-3 py-2 text-right">Categoría {categoria}</th>
                <th className="px-3 py-2">Fuente</th>
              </tr>
            </thead>
            <tbody>
              {peajes.map((p) => {
                const valor = p.tarifas[categoria];
                const editando = edicion[p.id] !== undefined;
                return (
                  <tr key={p.id} className="border-b border-border last:border-0">
                    <td className="px-3 py-2">
                      {p.nombre}
                      {p.restringe_carga_desde != null && (
                        <span className="block text-xs text-warning">Carga desde categoría {p.restringe_carga_desde}: restringida</span>
                      )}
                      {p.lat == null && <span className="block text-xs text-muted-foreground">Sin ubicación: no se detecta</span>}
                    </td>
                    <td className="px-3 py-2 text-muted-foreground">{p.corredor}</td>
                    <td className="px-3 py-2 text-right tabular-nums">
                      {editando ? (
                        <div className="flex justify-end gap-1">
                          <Input
                            type="number"
                            min={0}
                            className="h-8 w-28 text-right"
                            value={edicion[p.id]}
                            aria-label={`Tarifa de ${p.nombre}`}
                            onChange={(e) => setEdicion((x) => ({ ...x, [p.id]: e.target.value }))}
                          />
                          <Button
                            size="sm"
                            className="h-8"
                            disabled={guardar.isPending}
                            onClick={() => guardar.mutate({ id: p.id, tarifas: p.tarifas, valor: edicion[p.id] === "" ? null : Number(edicion[p.id]) })}
                          >
                            Guardar
                          </Button>
                        </div>
                      ) : puedeEditar ? (
                        <button
                          type="button"
                          className={`underline-offset-2 hover:underline ${valor == null ? "text-warning" : ""}`}
                          onClick={() => setEdicion((x) => ({ ...x, [p.id]: valor == null ? "" : String(valor) }))}
                        >
                          {valor == null ? "Por confirmar" : formatCOP(valor)}
                        </button>
                      ) : (
                        <span className={valor == null ? "text-warning" : ""}>{valor == null ? "Por confirmar" : formatCOP(valor)}</span>
                      )}
                    </td>
                    <td className="px-3 py-2 text-xs text-muted-foreground">{p.fuente ?? "—"}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}

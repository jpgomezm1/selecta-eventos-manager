import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Card } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { guardarListaPrecio, listListasPrecio } from "@/integrations/supabase/apiListasPrecio";
import { listaVigente, type ListaPrecio } from "@/lib/listasPrecio";
import { mensajeError } from "@/lib/errores";
import { formatFecha } from "@/lib/formato";

const VACIA = { nombre: "", pct: "", desde: new Date().toISOString().slice(0, 10), hasta: "" };

/**
 * Listas de precios (F1.1.5): % de descuento sobre el portafolio con vigencia.
 * La base de datos solo deja crearlas o cambiarlas a las aprobadoras y a
 * administración.
 */
export default function ListasPrecioTab({ puedeEditar = true }: { puedeEditar?: boolean }) {
  const qc = useQueryClient();
  const { data: listas = [] } = useQuery({ queryKey: ["listas-precio"], queryFn: listListasPrecio });
  const [nueva, setNueva] = useState(VACIA);

  const guardar = useMutation({
    mutationFn: (l: Omit<ListaPrecio, "id"> & { id?: string }) => guardarListaPrecio(l),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["listas-precio"] });
      toast.success("Lista guardada");
      setNueva(VACIA);
    },
    onError: (e) => toast.error("No se pudo guardar", { description: mensajeError(e) }),
  });

  const pct = Number(nueva.pct.replace(",", "."));
  const valida = nueva.nombre.trim() && pct >= 0 && pct < 100 && nueva.desde && (!nueva.hasta || nueva.hasta >= nueva.desde);

  return (
    <div className="space-y-6">
      {puedeEditar && <Card className="space-y-4 p-4">
        <p className="text-sm font-medium">Nueva lista</p>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-4">
          <div className="space-y-1.5 sm:col-span-2">
            <Label htmlFor="lp-nombre">Nombre *</Label>
            <Input id="lp-nombre" placeholder="Ej: Corporativos 2026" value={nueva.nombre} onChange={(e) => setNueva({ ...nueva, nombre: e.target.value })} />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="lp-pct">Descuento (%) *</Label>
            <Input id="lp-pct" inputMode="decimal" placeholder="8" value={nueva.pct} onChange={(e) => setNueva({ ...nueva, pct: e.target.value })} />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="lp-desde">Desde *</Label>
            <Input id="lp-desde" type="date" value={nueva.desde} onChange={(e) => setNueva({ ...nueva, desde: e.target.value })} />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="lp-hasta">Hasta</Label>
            <Input id="lp-hasta" type="date" value={nueva.hasta} onChange={(e) => setNueva({ ...nueva, hasta: e.target.value })} />
          </div>
        </div>
        <Button
          disabled={!valida || guardar.isPending}
          onClick={() =>
            guardar.mutate({
              nombre: nueva.nombre,
              pct_descuento: pct,
              vigente_desde: nueva.desde,
              vigente_hasta: nueva.hasta || null,
              activa: true,
            })
          }
        >
          Crear lista
        </Button>
        <p className="text-xs text-muted-foreground">
          La lista se asigna en la ficha de cada cliente (Condiciones de pago). El cotizador la aplica sola.
        </p>
      </Card>}

      {listas.length === 0 ? (
        <p className="text-sm text-muted-foreground">Todavía no hay listas: todos cotizan con el portafolio.</p>
      ) : (
        <Card className="divide-y divide-border">
          {listas.map((l) => (
            <div key={l.id} className="flex flex-wrap items-center gap-3 p-4">
              <div className="min-w-[10rem] flex-1">
                <p className="font-medium">{l.nombre}</p>
                <p className="text-xs text-muted-foreground">
                  Desde {formatFecha(l.vigente_desde)}
                  {l.vigente_hasta ? ` hasta ${formatFecha(l.vigente_hasta)}` : " · sin fecha de fin"}
                </p>
              </div>
              <Badge variant="outline" className="tabular-nums">−{l.pct_descuento}%</Badge>
              <Badge variant="outline" className={listaVigente(l) ? "border-primary/40 text-primary" : "text-muted-foreground"}>
                {listaVigente(l) ? "Vigente" : "No vigente"}
              </Badge>
              <label className="flex items-center gap-2 text-sm">
                <Switch
                  disabled={!puedeEditar}
                  checked={l.activa}
                  aria-label={`Lista ${l.nombre} activa`}
                  onCheckedChange={(activa) => guardar.mutate({ ...l, activa })}
                />
                Activa
              </label>
            </div>
          ))}
        </Card>
      )}
    </div>
  );
}

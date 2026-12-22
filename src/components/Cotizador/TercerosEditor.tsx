import { useQuery } from "@tanstack/react-query";
import { Plus, Tent, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { listProveedores } from "@/integrations/supabase/apiProveedores";
import { formatCOP } from "@/lib/formato";
import { costoTerceros, margenTercero, totalTerceros } from "@/lib/terceros";
import type { CotizacionTerceroLocal } from "@/types/cotizador";

const SIN_PROVEEDOR = "__sin__";

/**
 * Servicios que presta un tercero y Selecta cobra (carpa, planta, pista, sonido…).
 * Costo = lo que cobra el proveedor; no llega a la propuesta del cliente. Al
 * confirmar el evento se crean solos el costo del evento y la cuenta por pagar.
 */
export function TercerosEditor({
  terceros,
  onChange,
}: {
  terceros: CotizacionTerceroLocal[];
  onChange: (terceros: CotizacionTerceroLocal[]) => void;
}) {
  const { data: proveedores = [] } = useQuery({ queryKey: ["proveedores"], queryFn: listProveedores });
  const activos = proveedores.filter((p) => p.activo);

  const cambiar = (i: number, cambio: Partial<CotizacionTerceroLocal>) =>
    onChange(terceros.map((t, j) => (j === i ? { ...t, ...cambio } : t)));
  const agregar = () =>
    onChange([...terceros, { descripcion: "", proveedor_id: null, cantidad: 1, costo_unitario: 0, precio_unitario: 0 }]);
  const quitar = (i: number) => onChange(terceros.filter((_, j) => j !== i));
  const numero = (v: string) => {
    const n = Number(v.replace(/[^\d.]/g, ""));
    return Number.isFinite(n) ? n : 0;
  };

  return (
    <section className="mb-6 rounded-lg border border-border p-4" aria-labelledby="titulo-terceros">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h3 id="titulo-terceros" className="flex items-center gap-2 text-[15px] font-semibold text-foreground">
            <Tent className="h-4 w-4 text-muted-foreground" strokeWidth={1.75} aria-hidden />
            Servicios de terceros
          </h3>
          <p className="mt-0.5 text-[13px] text-muted-foreground">
            Carpa, planta, pista, sonido… lo que presta otro proveedor. El cliente ve solo el precio; al confirmar el evento
            quedan creados el costo y la cuenta por pagar.
          </p>
        </div>
        <Button type="button" variant="outline" size="sm" onClick={agregar}>
          <Plus className="mr-1 h-4 w-4" /> Agregar servicio
        </Button>
      </div>

      {terceros.length > 0 && (
        <ul className="mt-4 space-y-3">
          {terceros.map((t, i) => {
            const margen = margenTercero(t);
            const id = `tercero-${i}`;
            return (
              <li key={i} className="grid gap-3 rounded-md border border-border/70 p-3 sm:grid-cols-12">
                <div className="sm:col-span-4">
                  <Label htmlFor={`${id}-desc`} className="text-[12px]">Servicio</Label>
                  <Input
                    id={`${id}-desc`}
                    value={t.descripcion}
                    placeholder="Carpa 10 × 10 m con piso"
                    onChange={(e) => cambiar(i, { descripcion: e.target.value })}
                    aria-invalid={t.descripcion.trim() === ""}
                  />
                </div>
                <div className="sm:col-span-3">
                  <Label htmlFor={`${id}-prov`} className="text-[12px]">Proveedor</Label>
                  <Select
                    value={t.proveedor_id ?? SIN_PROVEEDOR}
                    onValueChange={(v) => cambiar(i, { proveedor_id: v === SIN_PROVEEDOR ? null : v })}
                  >
                    <SelectTrigger id={`${id}-prov`}>
                      <SelectValue placeholder="Sin definir" />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value={SIN_PROVEEDOR}>Sin definir todavía</SelectItem>
                      {activos.map((p) => (
                        <SelectItem key={p.id} value={p.id}>{p.nombre}</SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
                <div className="sm:col-span-1">
                  <Label htmlFor={`${id}-cant`} className="text-[12px]">Cant.</Label>
                  <Input
                    id={`${id}-cant`}
                    inputMode="decimal"
                    value={t.cantidad || ""}
                    onChange={(e) => cambiar(i, { cantidad: numero(e.target.value) })}
                    aria-invalid={!(t.cantidad > 0)}
                  />
                </div>
                <div className="sm:col-span-2">
                  <Label htmlFor={`${id}-costo`} className="text-[12px]">Costo c/u</Label>
                  <Input
                    id={`${id}-costo`}
                    inputMode="numeric"
                    value={t.costo_unitario || ""}
                    placeholder="0"
                    onChange={(e) => cambiar(i, { costo_unitario: numero(e.target.value) })}
                  />
                </div>
                <div className="sm:col-span-2">
                  <Label htmlFor={`${id}-precio`} className="text-[12px]">Precio c/u</Label>
                  <div className="flex gap-1">
                    <Input
                      id={`${id}-precio`}
                      inputMode="numeric"
                      value={t.precio_unitario || ""}
                      placeholder="0"
                      onChange={(e) => cambiar(i, { precio_unitario: numero(e.target.value) })}
                    />
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon"
                      onClick={() => quitar(i)}
                      aria-label={`Quitar ${t.descripcion || "el servicio"}`}
                    >
                      <Trash2 className="h-4 w-4" />
                    </Button>
                  </div>
                </div>
                <p className="text-[12px] tabular-nums text-muted-foreground sm:col-span-12">
                  Cobra {formatCOP(t.precio_unitario * t.cantidad)} · cuesta {formatCOP(t.costo_unitario * t.cantidad)}
                  {margen != null && (
                    <span className={margen < 0 ? "text-destructive" : undefined}>
                      {" "}· margen {margen.toLocaleString("es-CO", { maximumFractionDigits: 0 })} %
                    </span>
                  )}
                  {!t.proveedor_id && " · sin proveedor: la cuenta por pagar se crea cuando se defina"}
                </p>
              </li>
            );
          })}
        </ul>
      )}

      {terceros.length > 0 && (
        <p className="mt-3 text-right text-[13px] tabular-nums text-foreground">
          Total terceros {formatCOP(totalTerceros({ terceros }))}
          <span className="text-muted-foreground"> · costo {formatCOP(costoTerceros({ terceros }))}</span>
        </p>
      )}
    </section>
  );
}

import { useQuery } from "@tanstack/react-query";
import { AlertTriangle, Package } from "lucide-react";
import { formatNumero } from "@/lib/formato";
import { viajesNecesarios } from "@/lib/vehiculos";
import { getVolumenEvento, listarVehiculos } from "@/integrations/supabase/apiVehiculos";

const CATEGORIA: Record<string, string> = {
  menaje: "Menaje",
  mobiliario: "Mobiliario",
  "decoración": "Decoración",
  "equipo de cocina": "Equipo de cocina",
  "equipo eléctrico": "Equipo eléctrico",
};

/** F2.4.2 · cuánto ocupa lo que viaja al evento y cuántos viajes de camión son. */
export function VolumenEventoCard({ eventoId }: { eventoId: string }) {
  const { data: vol, isLoading, error } = useQuery({
    queryKey: ["volumen-evento", eventoId],
    queryFn: () => getVolumenEvento(eventoId),
  });
  const { data: vehiculos = [] } = useQuery({ queryKey: ["vehiculos"], queryFn: listarVehiculos });
  const camion = vehiculos.find((v) => v.activo && v.tipo === "propio") ?? vehiculos.find((v) => v.activo);

  if (isLoading) return <p className="text-sm italic text-muted-foreground">Calculando volumen…</p>;
  if (error || !vol) return <p className="text-sm text-destructive">No se pudo calcular el volumen del evento.</p>;

  const viajes = camion ? viajesNecesarios(vol.total_m3, camion) : null;
  const viajesPeso = camion && vol.total_kg > 0 ? Math.ceil(vol.total_kg / camion.capacidad_kg) : 0;
  const viajesTotal = viajes === null ? null : Math.max(viajes, viajesPeso);
  const categorias = Object.entries(vol.bodega.por_categoria).sort((a, b) => b[1] - a[1]);

  return (
    <div className="space-y-3 rounded-md border border-border p-4">
      <div className="flex items-center gap-1.5">
        <Package className="h-4 w-4 text-primary" strokeWidth={1.75} />
        <h3 className="font-medium text-foreground">Volumen a transportar</h3>
        <span className="text-xs text-muted-foreground">· según lo {vol.origen === "reserva" ? "reservado en bodega" : "cotizado (aún sin reserva)"}</span>
      </div>

      <div className="grid grid-cols-3 gap-3">
        <Dato label="Volumen" valor={`${formatNumero(vol.total_m3)} m³`} />
        <Dato label="Peso" valor={`${formatNumero(vol.total_kg)} kg`} />
        <Dato
          label="Viajes de camión"
          valor={viajesTotal === null ? "—" : String(viajesTotal)}
          nota={camion ? `${formatNumero(Math.round(camion.capacidad_m3 * camion.factor_llenado * 10) / 10)} m³ útiles por viaje` : "Sin vehículos en la flota"}
        />
      </div>

      <ul className="space-y-0.5 text-[12.5px]">
        {categorias.map(([cat, m3]) => (
          <li key={cat} className="flex justify-between">
            <span className="text-muted-foreground">{CATEGORIA[cat] ?? cat}</span>
            <span className="tabular-nums">{formatNumero(m3)} m³</span>
          </li>
        ))}
        {vol.alimentos.cavas > 0 && (
          <li className="flex justify-between">
            <span className="text-muted-foreground">
              Comida: {vol.alimentos.cavas} cavas para {formatNumero(vol.alimentos.porciones)} porciones
            </span>
            <span className="tabular-nums">{formatNumero(vol.alimentos.m3)} m³</span>
          </li>
        )}
      </ul>

      {vol.bodega.sin_datos.length > 0 && (
        <div className="flex gap-2 rounded-md border border-warning/40 bg-warning/5 p-3 text-[12.5px]">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-warning" strokeWidth={1.75} />
          <div>
            <p className="font-medium">
              {vol.bodega.sin_datos.length} {vol.bodega.sin_datos.length === 1 ? "ítem no tiene" : "ítems no tienen"} ficha de embalaje y no entran en el volumen:
            </p>
            <p className="text-muted-foreground">
              {vol.bodega.sin_datos.map((s) => `${s.nombre} (${formatNumero(s.cantidad)})`).join(", ")}. Completar la ficha en el catálogo de bodega.
            </p>
          </div>
        </div>
      )}
    </div>
  );
}

function Dato({ label, valor, nota }: { label: string; valor: string; nota?: string }) {
  return (
    <div>
      <p className="text-[10px] font-semibold uppercase tracking-[0.16em] text-muted-foreground">{label}</p>
      <p className="text-lg font-medium tabular-nums">{valor}</p>
      {nota && <p className="text-[11px] text-muted-foreground">{nota}</p>}
    </div>
  );
}

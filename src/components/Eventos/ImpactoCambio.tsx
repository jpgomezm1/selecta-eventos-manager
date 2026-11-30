import { formatCOP } from "@/lib/formato";

export type Impacto = {
  dias_al_evento: number;
  requiere_aprobacion: boolean;
  invitados_antes: number | null;
  invitados_despues: number | null;
  horario_antes: string;
  horario_despues: string;
  lineas: Array<{ nombre: string; antes: number; despues: number; delta_precio: number; delta_costo: number }>;
  delta_precio: number;
  delta_costo: number;
  orden_compra: string;
  produccion_iniciada: boolean;
};

const OC: Record<string, string> = {
  sin_orden: "Todavía no hay orden de compra.",
  borrador: "La orden de compra está en borrador: se ajusta al regenerarla.",
  aprobada: "La orden de compra estaba aprobada: vuelve a borrador para regenerarla.",
  comprada: "Las compras ya se hicieron: compras debe comprar la diferencia.",
  cancelada: "La orden de compra está cancelada.",
};

/** Impacto de un cambio tardío (F1.2.3), para quien pide y para quien aprueba. */
export function ImpactoCambio({ impacto: i }: { impacto: Impacto }) {
  return (
    <div className="space-y-2 rounded-md border border-border bg-muted/30 p-3 text-sm">
      <p className="font-medium">Impacto</p>
      <ul className="space-y-1 text-foreground/85">
        {i.invitados_antes !== i.invitados_despues && (
          <li>Invitados: {i.invitados_antes ?? "—"} → {i.invitados_despues}</li>
        )}
        {i.horario_antes !== i.horario_despues && <li>Horario: {i.horario_antes || "—"} → {i.horario_despues}</li>}
        {i.lineas.map((l) => (
          <li key={l.nombre}>
            {l.nombre}: {l.antes} → {l.despues}{" "}
            <span className="text-muted-foreground tabular-nums">
              ({l.delta_precio >= 0 ? "+" : ""}
              {formatCOP(l.delta_precio)})
            </span>
          </li>
        ))}
        <li className="font-medium tabular-nums">
          Precio: {i.delta_precio >= 0 ? "+" : ""}
          {formatCOP(i.delta_precio)} · costo de alimentos: {i.delta_costo >= 0 ? "+" : ""}
          {formatCOP(i.delta_costo)}
        </li>
        <li className="text-muted-foreground">{OC[i.orden_compra] ?? i.orden_compra}</li>
        {i.produccion_iniciada && <li className="text-warning">La producción ya empezó (faltan {i.dias_al_evento} días).</li>}
        {i.delta_precio > 0 && <li className="text-muted-foreground">La diferencia se cobra como cargo del evento al cierre.</li>}
      </ul>
    </div>
  );
}

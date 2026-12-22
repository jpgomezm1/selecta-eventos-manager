import { formatCOP } from "@/lib/formato";

export type Impacto = {
  dias_al_evento: number;
  requiere_aprobacion: boolean;
  invitados_antes: number | null;
  invitados_despues: number | null;
  horario_antes: string;
  horario_despues: string;
  lineas: Array<{ nombre: string; antes: number; despues: number; delta_precio: number; delta_costo: number; manual?: boolean }>;
  /** Menaje por persona que sube o baja con los invitados (platos, copas, cubiertos, sillas…). */
  menaje?: Array<{ nombre: string; antes: number; despues: number; delta_precio: number; faltan?: number }>;
  /** Personal que cambia (B4): el que escala con los invitados o el que corrigió quien pide el cambio. */
  personal?: Array<{ nombre: string; antes: number; despues: number; delta_precio: number; manual: boolean }>;
  /** QA2 #4 · recargo de ley que cambia con el horario nuevo (nocturno, dominical, festivo). */
  recargo?: Array<{ nombre: string; antes: number; despues: number; delta_precio: number }>;
  /** Tramos de logística activos: se recalculan al aplicar. */
  tramos?: number;
  /** true si bodega ya despachó: lo que sube sale como envío adicional. */
  menaje_despachado?: boolean;
  delta_precio: number;
  delta_costo: number;
  orden_compra: string;
  produccion_iniciada: boolean;
  /** Si el evento baja: qué se eligió hacer con la diferencia (lo agrega fn_solicitar_cambio_evento). */
  diferencia?: string;
};

const OC: Record<string, string> = {
  sin_orden: "Todavía no hay solicitud de compra: se arma con las cantidades nuevas al congelar.",
  pendiente: "La solicitud de compra está pendiente: se recalcula sola.",
  en_compra: "Compras ya está comprando: la diferencia le llega como solicitud nueva.",
  atendida: "Las compras ya se hicieron: la diferencia le llega a compras como solicitud nueva.",
  borrador: "La orden de compra está en borrador: se ajusta al regenerarla.",
  aprobada: "La orden de compra estaba aprobada: vuelve a borrador para regenerarla.",
  comprada: "Las compras ya se hicieron: compras debe comprar la diferencia.",
  cancelada: "La orden de compra está cancelada.",
};

/** Impacto de un cambio del evento (F1.2.3), para quien pide y para quien aprueba. */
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
            {l.nombre}
            {l.manual === false && <span className="text-muted-foreground"> (en proporción a los invitados)</span>}: {l.antes} → {l.despues}{" "}
            <span className="text-muted-foreground tabular-nums">
              ({l.delta_precio >= 0 ? "+" : ""}
              {formatCOP(l.delta_precio)})
            </span>
          </li>
        ))}
        {(i.menaje ?? []).map((m) => (
          <li key={`menaje-${m.nombre}`}>
            {m.nombre} <span className="text-muted-foreground">(menaje)</span>: {m.antes} → {m.despues}{" "}
            <span className="text-muted-foreground tabular-nums">
              ({m.delta_precio >= 0 ? "+" : ""}
              {formatCOP(m.delta_precio)})
            </span>
            {(m.faltan ?? 0) > 0 && (
              <span className="text-warning"> · no alcanza: faltan {m.faltan} en bodega</span>
            )}
          </li>
        ))}
        {(i.personal ?? []).map((p) => (
          <li key={`personal-${p.nombre}`}>
            {p.nombre} <span className="text-muted-foreground">(personal{p.manual ? "" : ", en proporción a los invitados"})</span>: {p.antes} →{" "}
            {p.despues}{" "}
            <span className="text-muted-foreground tabular-nums">
              ({p.delta_precio >= 0 ? "+" : ""}
              {formatCOP(p.delta_precio)})
            </span>
          </li>
        ))}
        {(i.recargo ?? []).map((r) => (
          <li key={`recargo-${r.nombre}`}>
            Recargo de ley · {r.nombre}: {formatCOP(r.antes)} → {formatCOP(r.despues)}{" "}
            <span className="text-muted-foreground tabular-nums">
              ({r.delta_precio >= 0 ? "+" : ""}
              {formatCOP(r.delta_precio)})
            </span>
          </li>
        ))}
        {(i.personal ?? []).length > 0 && (
          <li className="text-muted-foreground">Los cupos de personal se ajustan solos y el área de personal recibe el aviso.</li>
        )}
        {(i.tramos ?? 0) > 0 && (i.invitados_antes !== i.invitados_despues || i.horario_antes !== i.horario_despues || (i.menaje ?? []).length > 0) && (
          <li className="text-muted-foreground">Logística: los tramos se recalculan con la carga y el horario nuevos, y logística recibe el aviso.</li>
        )}
        {(i.menaje ?? []).length > 0 && (
          <li className="text-muted-foreground">
            {i.menaje_despachado
              ? "Bodega ya despachó: lo que sube sale como envío adicional y bodega recibe el aviso."
              : "La reserva de menaje se ajusta sola y bodega recibe el aviso."}
          </li>
        )}
        <li className="font-medium tabular-nums">
          Precio: {i.delta_precio >= 0 ? "+" : ""}
          {formatCOP(i.delta_precio)} · costo de alimentos: {i.delta_costo >= 0 ? "+" : ""}
          {formatCOP(i.delta_costo)}
        </li>
        <li className="text-muted-foreground">{OC[i.orden_compra] ?? i.orden_compra}</li>
        {i.produccion_iniciada && <li className="text-warning">La producción ya empezó (faltan {i.dias_al_evento} días).</li>}
        {i.delta_precio > 0 && !i.diferencia && (
          <li className="text-muted-foreground">Si no se elige otra forma, la diferencia se cobra al cierre del evento.</li>
        )}
        {i.delta_precio !== 0 && i.diferencia && <li className="font-medium">Con la diferencia: {i.diferencia}</li>}
      </ul>
    </div>
  );
}

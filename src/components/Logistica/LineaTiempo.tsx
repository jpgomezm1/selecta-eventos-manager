import type { DiaPlan } from "@/lib/optimizador";
import { colorRuta } from "@/lib/coloresRuta";
import { horaColombia, inicioJornadaMs } from "@/lib/semana";

const HORA = 3_600_000;
const ETIQUETA: Record<string, string> = {
  cargue: "Carga",
  entrega_bodega: "Entrega de bodega",
  entrega_cocina: "Entrega de comida",
  recogida: "Recogida",
  urgente: "Envío urgente",
  regreso: "Regreso",
};

/**
 * F3.1.3 · línea de tiempo del día: una fila por camión, de 5 a. m. a 5 a. m. del día siguiente
 * (la jornada incluye la madrugada), con cada carga y cada entrega o recogida en su hora.
 */
export function LineaTiempo({ dia, inicioHora = 5 }: { dia: DiaPlan; inicioHora?: number }) {
  const desde = inicioJornadaMs(dia.fecha, inicioHora);
  const hasta = desde + 24 * HORA;
  const pct = (ms: number) => `${Math.min(100, Math.max(0, ((ms - desde) / (hasta - desde)) * 100))}%`;
  const ancho = (a: number, b: number) => `${Math.max(0.6, ((Math.min(b, hasta) - Math.max(a, desde)) / (hasta - desde)) * 100)}%`;
  const marcas = Array.from({ length: 9 }, (_, i) => desde + i * 3 * HORA);

  return (
    <div className="space-y-2 text-[12px]">
      <div className="relative ml-36 h-4 text-muted-foreground">
        {marcas.map((m) => (
          <span key={m} className="absolute -translate-x-1/2 tabular-nums" style={{ left: pct(m) }}>{horaColombia(m)}</span>
        ))}
      </div>
      {dia.rutas.map((r, i) => {
        const color = colorRuta(i, !!r.vehiculo.apoyo);
        return (
          <div key={r.vehiculo.id} className="flex items-center gap-2">
            <span className="w-[8.5rem] shrink-0 truncate" title={r.vehiculo.nombre}>{r.vehiculo.nombre}</span>
            <div className="relative h-7 flex-1 rounded bg-muted/60">
              {/* Jornada: de la salida de la base al regreso */}
              <div className="absolute top-3 h-1 rounded" style={{ left: pct(r.salidaBase), width: ancho(r.salidaBase, r.regresoBase), backgroundColor: color, opacity: 0.35 }} />
              {r.paradas
                .filter((p) => p.tipo !== "regreso")
                .map((p, k) => (
                  <div
                    key={k}
                    className="absolute top-1 h-5 rounded-sm"
                    style={{ left: pct(p.llegada), width: ancho(p.llegada, p.salida), backgroundColor: color, opacity: p.tipo === "cargue" ? 0.55 : 1 }}
                    title={`${ETIQUETA[p.tipo] ?? p.tipo} · ${p.lugar}${p.evento ? ` · ${p.evento}` : ""} · ${horaColombia(p.llegada)}–${horaColombia(p.salida)}`}
                  />
                ))}
            </div>
          </div>
        );
      })}
      <p className="ml-36 text-muted-foreground">Bloque claro = carga · bloque fuerte = entrega o recogida · línea = jornada. Pasa el cursor para ver el detalle.</p>
    </div>
  );
}

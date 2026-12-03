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
      <div className="relative mx-4 h-4 text-muted-foreground sm:ml-36 sm:mr-0">
        {marcas.map((m, i) => (
          <span key={m} className={`absolute -translate-x-1/2 tabular-nums ${i % 2 ? "hidden sm:inline" : ""}`} style={{ left: pct(m) }}>{horaColombia(m)}</span>
        ))}
      </div>
      {dia.rutas.map((r, i) => {
        const color = colorRuta(i, !!r.vehiculo.apoyo);
        return (
          <div key={r.vehiculo.id} className="flex flex-col gap-1 sm:flex-row sm:items-center sm:gap-2">
            <span className="truncate sm:w-[8.5rem] sm:shrink-0" title={r.vehiculo.nombre}>{r.vehiculo.nombre}</span>
            <div className="relative mx-4 h-7 rounded bg-muted/60 sm:mx-0 sm:flex-1">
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
      <p className="text-muted-foreground sm:ml-36">Bloque claro = carga · bloque fuerte = entrega o recogida · línea = jornada.<span className="hidden sm:inline"> Pasa el cursor para ver el detalle.</span></p>
    </div>
  );
}

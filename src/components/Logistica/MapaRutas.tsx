import { useMemo } from "react";
import type { DiaPlan } from "@/lib/optimizador";
import { horaColombia } from "@/lib/semana";
import { formatFecha } from "@/lib/formato";
import { colorPeligro, colorRuta } from "@/lib/coloresRuta";
import { marcadoresDeParadas, trayectosDeParadas, type TrayectoMapa } from "@/lib/mapaRecorrido";
import { distanciaM } from "@/lib/rutas";
import { MapaRecorrido, type LeyendaMapa, type MarcadorMapa } from "@/components/Mapa/MapaRecorrido";

/**
 * F3.1.3 · plan del día en el mapa: el recorrido de cada camión por calles (desde su base, parada a
 * parada), marcadores numerados en el color del camión y lo que no cabe en rojo.
 */
export function MapaRutas({ dia }: { dia: DiaPlan }) {
  const { trayectos, marcadores, leyenda } = useMemo(() => {
    const trayectos: TrayectoMapa[] = [];
    const marcadores: MarcadorMapa[] = [];
    const leyenda: LeyendaMapa[] = [];
    dia.rutas.forEach((r, i) => {
      const color = colorRuta(i, !!r.vehiculo.apoyo);
      leyenda.push({ color, texto: r.vehiculo.nombre });
      const base = r.vehiculo.base;
      trayectos.push(...trayectosDeParadas([base, ...r.paradas.map((p) => p.punto)], color));
      const primera = r.paradas[0]?.punto;
      if (!primera || distanciaM(base, primera) > 60) {
        marcadores.push({ punto: base, color, etiqueta: "B", titulo: `Base de ${r.vehiculo.nombre} · sale ${horaColombia(r.salidaBase)}` });
      }
      marcadores.push(
        ...marcadoresDeParadas(
          r.paradas.map((p, k) => ({
            lat: p.punto.lat,
            lng: p.punto.lng,
            numero: k + 1,
            titulo: `${horaColombia(p.llegada)} · ${p.lugar}${p.evento ? ` · ${p.evento}` : ""}`,
          })),
          color
        ).map((m) => ({ ...m, titulo: `${r.vehiculo.nombre}\n${m.titulo}` }))
      );
    });
    if (dia.sinAsignar.length > 0) {
      const rojo = colorPeligro();
      leyenda.push({ color: rojo, texto: "No cabe en ningún camión" });
      for (const s of dia.sinAsignar) {
        marcadores.push({ punto: s.trabajo.destino, color: rojo, etiqueta: "!", forma: "alerta", titulo: `No cabe: ${s.trabajo.evento}\n${s.motivo}` });
      }
    }
    return { trayectos, marcadores, leyenda };
  }, [dia]);

  if (marcadores.length === 0) return null;
  return <MapaRecorrido trayectos={trayectos} marcadores={marcadores} leyenda={leyenda} etiqueta={`Mapa de las rutas del ${formatFecha(dia.fecha)}`} />;
}

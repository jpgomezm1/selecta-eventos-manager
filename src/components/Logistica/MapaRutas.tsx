import { useEffect, useMemo } from "react";
import { CircleMarker, MapContainer, Polyline, TileLayer, Tooltip, useMap } from "react-leaflet";
import "leaflet/dist/leaflet.css";
import type { DiaPlan } from "@/lib/optimizador";
import { horaColombia } from "@/lib/semana";
import { colorPeligro, colorRuta } from "@/lib/coloresRuta";

function Encuadre({ puntos }: { puntos: Array<[number, number]> }) {
  const map = useMap();
  useEffect(() => {
    if (puntos.length === 1) map.setView(puntos[0], 12);
    else if (puntos.length > 1) map.fitBounds(puntos, { padding: [24, 24] });
  }, [map, puntos]);
  return null;
}

/** F3.1.3 · plan del día en el mapa: una línea por camión (parada a parada) y lo que no cabe en rojo. */
export function MapaRutas({ dia }: { dia: DiaPlan }) {
  const rojo = useMemo(() => colorPeligro(), []);
  const puntos = useMemo<Array<[number, number]>>(
    () => [
      ...dia.rutas.flatMap((r) => r.paradas.map((p) => [p.punto.lat, p.punto.lng] as [number, number])),
      ...dia.sinAsignar.map((s) => [s.trabajo.destino.lat, s.trabajo.destino.lng] as [number, number]),
    ],
    [dia]
  );
  if (puntos.length === 0) return null;
  return (
    <div className="h-80 overflow-hidden rounded-md border border-border">
      <MapContainer center={puntos[0]} zoom={11} className="h-full w-full" scrollWheelZoom={false}>
        <TileLayer
          attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>'
          url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png"
        />
        <Encuadre puntos={puntos} />
        {dia.rutas.map((r, i) => {
          const color = colorRuta(i, !!r.vehiculo.apoyo);
          return (
            <span key={r.vehiculo.id}>
              <Polyline positions={r.paradas.map((p) => [p.punto.lat, p.punto.lng] as [number, number])} pathOptions={{ color, weight: 4, opacity: 0.8 }} />
              {r.paradas.map((p, k) => (
                <CircleMarker key={k} center={[p.punto.lat, p.punto.lng]} radius={6} pathOptions={{ color, fillColor: color, fillOpacity: 0.9 }}>
                  <Tooltip>
                    {r.vehiculo.nombre} · {horaColombia(p.llegada)} · {p.lugar}
                    {p.evento ? ` · ${p.evento}` : ""}
                  </Tooltip>
                </CircleMarker>
              ))}
            </span>
          );
        })}
        {dia.sinAsignar.map((s) => (
          <CircleMarker key={s.trabajo.id} center={[s.trabajo.destino.lat, s.trabajo.destino.lng]} radius={9} pathOptions={{ color: rojo, fillColor: rojo, fillOpacity: 0.5 }}>
            <Tooltip>No cabe: {s.trabajo.evento} · {s.motivo}</Tooltip>
          </CircleMarker>
        ))}
      </MapContainer>
    </div>
  );
}

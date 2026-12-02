import { useEffect } from "react";
import { APIProvider, Map, useMap } from "@vis.gl/react-google-maps";
import type { DiaPlan } from "@/lib/optimizador";
import { horaColombia } from "@/lib/semana";
import { colorPeligro, colorRuta } from "@/lib/coloresRuta";
import { LLAVE_MAPA_NAVEGADOR } from "@/lib/mapaNavegador";

/** F3.1.3 · plan del día en Google Maps (llave del navegador: ver src/lib/mapaNavegador.ts). */
function Capas({ dia }: { dia: DiaPlan }) {
  const map = useMap();
  useEffect(() => {
    if (!map || typeof google === "undefined") return;
    const objetos: Array<google.maps.Polyline | google.maps.Marker> = [];
    const limites = new google.maps.LatLngBounds();
    const info = new google.maps.InfoWindow();

    const punto = (lat: number, lng: number, color: string, escala: number, texto: string) => {
      const m = new google.maps.Marker({
        map,
        position: { lat, lng },
        title: texto,
        icon: { path: google.maps.SymbolPath.CIRCLE, scale: escala, fillColor: color, fillOpacity: 0.95, strokeColor: "#ffffff", strokeWeight: 2 },
      });
      m.addListener("click", () => {
        info.setContent(texto);
        info.open({ map, anchor: m });
      });
      objetos.push(m);
      limites.extend({ lat, lng });
    };

    dia.rutas.forEach((r, i) => {
      const color = colorRuta(i, !!r.vehiculo.apoyo);
      const camino = r.paradas.map((p) => ({ lat: p.punto.lat, lng: p.punto.lng }));
      objetos.push(
        new google.maps.Polyline({
          map,
          path: camino,
          strokeColor: color,
          strokeOpacity: 0.85,
          strokeWeight: 5,
          icons: [{ icon: { path: google.maps.SymbolPath.FORWARD_CLOSED_ARROW, scale: 2.5, strokeColor: color }, offset: "50%", repeat: "120px" }],
        })
      );
      r.paradas.forEach((p) => punto(p.punto.lat, p.punto.lng, color, 7, `${r.vehiculo.nombre} · ${horaColombia(p.llegada)} · ${p.lugar}${p.evento ? ` · ${p.evento}` : ""}`));
    });
    const rojo = colorPeligro();
    dia.sinAsignar.forEach((s) => punto(s.trabajo.destino.lat, s.trabajo.destino.lng, rojo, 10, `No cabe: ${s.trabajo.evento} · ${s.motivo}`));

    if (!limites.isEmpty()) map.fitBounds(limites, 48);
    return () => {
      info.close();
      objetos.forEach((o) => o.setMap(null));
    };
  }, [map, dia]);
  return null;
}

export function MapaRutasGoogle({ dia }: { dia: DiaPlan }) {
  const inicio = dia.rutas[0]?.paradas[0]?.punto ?? dia.sinAsignar[0]?.trabajo.destino ?? { lat: 6.2, lng: -75.5 };
  return (
    <div className="h-96 overflow-hidden rounded-md border border-border">
      <APIProvider apiKey={LLAVE_MAPA_NAVEGADOR!} language="es" region="CO">
        <Map defaultCenter={inicio} defaultZoom={11} gestureHandling="cooperative" mapTypeControl={false} streetViewControl={false} className="h-full w-full">
          <Capas dia={dia} />
        </Map>
      </APIProvider>
    </div>
  );
}

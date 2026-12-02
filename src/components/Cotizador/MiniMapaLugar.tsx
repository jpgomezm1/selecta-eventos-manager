import { useMemo } from "react";
import { colorLugar } from "@/lib/coloresRuta";
import { MapaRecorrido, type MarcadorMapa } from "@/components/Mapa/MapaRecorrido";

const SIN_TRAYECTOS: never[] = [];

/** Mini-mapa del lugar elegido en el cotizador (confirma que la ubicación de Google es la correcta). */
export function MiniMapaLugar({ lat, lng, nombre }: { lat: number; lng: number; nombre: string }) {
  const marcadores = useMemo<MarcadorMapa[]>(
    () => [{ punto: { lat, lng }, color: colorLugar(), etiqueta: "", forma: "lugar", titulo: nombre || "Lugar del evento" }],
    [lat, lng, nombre]
  );
  return <MapaRecorrido trayectos={SIN_TRAYECTOS} marcadores={marcadores} alto="mini" pedirTrazados={false} etiqueta={`Mapa de ${nombre || "el lugar"}`} />;
}

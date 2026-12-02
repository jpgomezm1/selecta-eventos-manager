import { useMemo, useState } from "react";
import { LocateFixed, Loader2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { colorRuta } from "@/lib/coloresRuta";
import { marcadoresDeParadas, trayectosDeParadas, type TrayectoMapa } from "@/lib/mapaRecorrido";
import { etiquetaParada, paradaActual } from "@/lib/hojaRuta";
import { posicionActual, type RutaHoja } from "@/integrations/supabase/apiHojaRuta";
import { MapaRecorrido, type LeyendaMapa, type MarcadorMapa } from "@/components/Mapa/MapaRecorrido";
import type { Punto } from "@/lib/rutas";
import { hora } from "./formatoParada";

/**
 * F3.2 · mapa compacto de la ruta del día del conductor. La posición solo se pide cuando el
 * conductor toca "Dónde estoy" (nunca al cargar la página).
 */
export function MapaMiRuta({ rutas }: { rutas: RutaHoja[] }) {
  const [posicion, setPosicion] = useState<Punto | null>(null);
  const [buscando, setBuscando] = useState(false);

  const { trayectos, marcadores, leyenda } = useMemo(() => {
    const trayectos: TrayectoMapa[] = [];
    const marcadores: MarcadorMapa[] = [];
    const leyenda: LeyendaMapa[] = [];
    rutas.forEach((r, i) => {
      const color = colorRuta(i, r.es_apoyo);
      if (rutas.length > 1) leyenda.push({ color, texto: r.placa ? `${r.vehiculo} · ${r.placa}` : r.vehiculo });
      const paradas = [...r.paradas].sort((a, b) => a.orden - b.orden);
      trayectos.push(...trayectosDeParadas(paradas, color));
      const actual = paradaActual(paradas);
      const marcas = marcadoresDeParadas(
        paradas.map((p) => ({
          lat: p.lat,
          lng: p.lng,
          numero: p.orden,
          titulo: `${hora(p.llegada_estimada)} · ${etiquetaParada(p.tipo, p.tramo_tipo)} · ${p.evento ?? p.lugar}${p.estado === "hecha" ? " (hecha)" : p.estado === "omitida" ? " (saltada)" : ""}`,
        })),
        color
      );
      // La parada en la que va el conductor se ve más grande.
      for (const m of marcas) {
        const esActual = actual?.lat != null && actual.lng != null && m.punto.lat === actual.lat && m.punto.lng === actual.lng;
        marcadores.push(esActual ? { ...m, forma: "lugar", titulo: `Siguiente: ${m.titulo}` } : m);
      }
    });
    return { trayectos, marcadores, leyenda };
  }, [rutas]);

  const ubicar = async () => {
    setBuscando(true);
    const p = await posicionActual();
    setBuscando(false);
    if (p) setPosicion(p);
    else toast.error("No se pudo saber dónde estás", { description: "Revisa que el celular tenga la ubicación encendida y que hayas dado permiso." });
  };

  if (marcadores.length === 0) return null;
  return (
    <section className="space-y-2" aria-label="Mapa de la ruta">
      <div className="flex items-center justify-between gap-2">
        <p className="text-xs font-medium uppercase tracking-[0.14em] text-muted-foreground">Recorrido</p>
        <Button type="button" size="sm" variant="outline" className="h-8" onClick={ubicar} disabled={buscando}>
          {buscando ? <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" /> : <LocateFixed className="mr-1.5 h-3.5 w-3.5" />}
          {posicion ? "Actualizar mi posición" : "Dónde estoy"}
        </Button>
      </div>
      <MapaRecorrido trayectos={trayectos} marcadores={marcadores} posicion={posicion} leyenda={leyenda} alto="compacto" etiqueta="Mapa de tu recorrido del día" />
    </section>
  );
}

import { useMemo } from "react";
import { useQuery } from "@tanstack/react-query";
import { colorLugar, colorRuta } from "@/lib/coloresRuta";
import { trayectosDeTramos } from "@/lib/mapaRecorrido";
import { puntosMapaEvento, TIPO_TRAMO, type Tramo, type TipoTramo } from "@/integrations/supabase/apiTramos";
import { MapaRecorrido, type LeyendaMapa, type MarcadorMapa } from "@/components/Mapa/MapaRecorrido";

/** Ficha del evento · pestaña Transporte: el lugar y el recorrido de cada tramo por calles. */
export function MapaTramosEvento({ eventoId, tramos, calculando }: { eventoId: string; tramos: Tramo[]; calculando: boolean }) {
  const { data: puntos } = useQuery({
    queryKey: ["puntos-mapa-evento", eventoId, tramos.map((t) => `${t.id}:${t.ruta_firma ?? ""}`).join(",")],
    queryFn: () => puntosMapaEvento(eventoId),
    enabled: tramos.length > 0,
    staleTime: 5 * 60_000,
  });

  const { trayectos, marcadores, leyenda } = useMemo(() => {
    const r = trayectosDeTramos(tramos, puntos ?? new Map(), (i) => colorRuta(i));
    const leyenda: LeyendaMapa[] = [];
    const marcadores: MarcadorMapa[] = [];
    // Mismo orden y colores que trayectosDeTramos (los tramos activos que van en camión).
    const veces = new Map<string, number>();
    tramos
      .filter((t) => t.estado !== "cancelado" && !["montaje", "moto", "mensajeria"].includes(t.tipo))
      .forEach((t, i) => {
        const nombre = TIPO_TRAMO[t.tipo as TipoTramo] ?? t.tipo;
        const n = (veces.get(nombre) ?? 0) + 1;
        veces.set(nombre, n);
        leyenda.push({ color: colorRuta(i), texto: n > 1 ? `${nombre} ${n}` : nombre });
      });
    r.depositos.forEach((d) => marcadores.push({ punto: d.punto, color: d.color, etiqueta: d.nombre.trim().charAt(0).toUpperCase() || "B", titulo: d.nombre }));
    if (r.lugar) marcadores.push({ punto: r.lugar, color: colorLugar(), etiqueta: "", forma: "lugar", titulo: "Lugar del evento" });
    return { trayectos: r.trayectos, marcadores, leyenda };
  }, [tramos, puntos]);

  if (marcadores.length === 0) {
    return (
      <p className="rounded-md border border-dashed border-border px-3 py-4 text-center text-xs text-muted-foreground">
        El mapa aparece cuando el lugar del evento tiene ubicación (búscalo en Google Maps al cotizar).
      </p>
    );
  }
  return (
    <MapaRecorrido
      trayectos={trayectos}
      marcadores={marcadores}
      leyenda={leyenda}
      alto="compacto"
      etiqueta="Mapa del lugar y los tramos del evento"
      pedirTrazados={!calculando}
    />
  );
}

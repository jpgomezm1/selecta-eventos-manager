import { Fragment, useEffect, useMemo, useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import L from "leaflet";
import { CircleMarker, MapContainer, Marker, Polyline, TileLayer, Tooltip, useMap } from "react-leaflet";
import "leaflet/dist/leaflet.css";
import { Hand, Loader2 } from "lucide-react";
import { cn } from "@/lib/utils";
import { trazadosConocidos, trazadosEntre } from "@/integrations/supabase/apiMapas";
import {
  armarLineas,
  claveTrayecto,
  escaparHtml,
  limites,
  trayectosSinTrazado,
  type TrayectoMapa,
} from "@/lib/mapaRecorrido";
import type { Punto } from "@/lib/rutas";

/**
 * Mapa reutilizable (Leaflet + teselas CARTO sobre OpenStreetMap, sin llave de Google en el navegador).
 * Los trazados por calles salen de las polilíneas guardadas o del proxy del servidor (maps-proxy);
 * lo que no tenga trazado se dibuja como línea recta punteada para que siempre se vea algo.
 */
export interface MarcadorMapa {
  punto: Punto;
  color: string;
  /** Texto dentro del círculo ("1", "2 · 7", "!"). Vacío = un punto sin número. */
  etiqueta: string;
  /** Lo que se lee al tocar el marcador (admite saltos de línea). */
  titulo: string;
  /** "lugar" = pin más grande (el lugar del evento); "alerta" = lo que no cabe. */
  forma?: "numero" | "lugar" | "alerta";
}

export interface LeyendaMapa {
  color: string;
  texto: string;
}

const ALTOS = {
  mini: "h-44",
  compacto: "h-56 sm:h-64",
  normal: "h-[320px] sm:h-[420px]",
} as const;

const TESELAS = "https://{s}.basemaps.cartocdn.com/rastertiles/voyager/{z}/{x}/{y}{r}.png";
const ATRIBUCION =
  '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> &copy; <a href="https://carto.com/attributions">CARTO</a>';
const MEDELLIN: [number, number] = [6.2442, -75.5812];

const esTactil = () => typeof window !== "undefined" && !!window.matchMedia?.("(pointer: coarse)").matches;

function icono(m: MarcadorMapa): L.DivIcon {
  const tam = m.forma === "lugar" ? 34 : m.etiqueta.length > 3 ? 40 : 28;
  const html =
    m.forma === "lugar"
      ? `<span class="flex h-full w-full items-center justify-center rounded-full border-[3px] border-background text-sm font-semibold text-primary-foreground shadow-md" style="background:${escaparHtml(m.color)}">${escaparHtml(m.etiqueta || "★")}</span>`
      : `<span class="flex h-full w-full items-center justify-center rounded-full border-2 border-background text-xs font-semibold tabular-nums text-primary-foreground shadow-md${m.forma === "alerta" ? " opacity-90" : ""}" style="background:${escaparHtml(m.color)}">${escaparHtml(m.etiqueta)}</span>`;
  return L.divIcon({ className: "", html, iconSize: [tam, m.forma === "lugar" ? 34 : 28], iconAnchor: [tam / 2, (m.forma === "lugar" ? 34 : 28) / 2] });
}

const ICONO_POSICION = L.divIcon({
  className: "",
  html: '<span class="block h-4 w-4 rounded-full border-[3px] border-background bg-foreground shadow-md ring-4 ring-foreground/20"></span>',
  iconSize: [16, 16],
  iconAnchor: [8, 8],
});

/** Encuadra todo lo dibujado y se recalcula si el contenedor cambia de tamaño (pestañas, giro del celular). */
function Encuadre({ puntos, firma }: { puntos: Punto[]; firma: string }) {
  const map = useMap();
  const puntosRef = useRef(puntos);
  puntosRef.current = puntos;

  useEffect(() => {
    const encuadrar = () => {
      const b = limites(puntosRef.current);
      if (!b) return map.setView(MEDELLIN, 11);
      if (b[0][0] === b[1][0] && b[0][1] === b[1][1]) map.setView(b[0], 15);
      else map.fitBounds(b, { padding: [32, 32], maxZoom: 16 });
    };
    map.invalidateSize();
    encuadrar();

    // Si el mapa nació oculto (alto 0, pestaña cerrada), Leaflet no sabe su tamaño: al aparecer se recalcula.
    const el = map.getContainer();
    let alto = el.clientHeight;
    const ro = typeof ResizeObserver !== "undefined"
      ? new ResizeObserver(() => {
          const nuevo = el.clientHeight;
          map.invalidateSize();
          if (alto === 0 && nuevo > 0) encuadrar();
          alto = nuevo;
        })
      : null;
    ro?.observe(el);
    return () => ro?.disconnect();
  }, [map, firma]);
  return null;
}

/** En el celular, un dedo mueve la página, no el mapa (hasta que se toca "Mover el mapa"). */
function ControlArrastre({ activo }: { activo: boolean }) {
  const map = useMap();
  useEffect(() => {
    if (activo) map.dragging.enable();
    else map.dragging.disable();
  }, [map, activo]);
  return null;
}

export function MapaRecorrido({
  trayectos,
  marcadores,
  posicion,
  leyenda,
  alto = "normal",
  className,
  etiqueta = "Mapa",
  pedirTrazados = true,
}: {
  trayectos: TrayectoMapa[];
  marcadores: MarcadorMapa[];
  posicion?: Punto | null;
  leyenda?: LeyendaMapa[];
  alto?: keyof typeof ALTOS;
  className?: string;
  /** Nombre accesible del mapa. */
  etiqueta?: string;
  /** false = no consultar Google (solo polilíneas guardadas y líneas rectas). */
  pedirTrazados?: boolean;
}) {
  const tactil = useMemo(esTactil, []);
  const [mover, setMover] = useState(!tactil);

  const pendientes = useMemo(() => trayectosSinTrazado(trayectos, trazadosConocidos()), [trayectos]);
  const clavePendientes = pendientes.map((p) => claveTrayecto(p.desde, p.hasta)).join("|");
  const trazados = useQuery({
    queryKey: ["trazados-mapa", clavePendientes],
    queryFn: () => trazadosEntre(pendientes),
    enabled: pedirTrazados && pendientes.length > 0,
    staleTime: Infinity,
    gcTime: 30 * 60_000,
    retry: false,
  });
  const cache = trazados.data ?? trazadosConocidos();
  const lineas = useMemo(() => armarLineas(trayectos, cache), [trayectos, cache]);
  const hayRectas = lineas.some((l) => l.tipo === "recta");
  const iconos = useMemo(() => marcadores.map(icono), [marcadores]);

  const puntos = useMemo(
    () => [...lineas.flatMap((l) => l.puntos), ...marcadores.map((m) => m.punto), ...(posicion ? [posicion] : [])],
    [lineas, marcadores, posicion]
  );
  // Se re-encuadra cuando cambian las paradas o llegan los trazados, no en cada render.
  const firma = useMemo(() => {
    const b = limites(puntos);
    return b ? b.flat().map((n) => n.toFixed(4)).join(",") : "vacio";
  }, [puntos]);

  return (
    <div className={cn("space-y-1.5", className)}>
      <div
        role="region"
        aria-label={etiqueta}
        className={cn("relative isolate overflow-hidden rounded-md border border-border bg-muted", ALTOS[alto])}
      >
        <MapContainer
          center={MEDELLIN}
          zoom={11}
          scrollWheelZoom={false}
          dragging={!tactil}
          zoomSnap={0.5}
          // Sin la animación de aparición: en producción las teselas se quedaban con opacidad 0
          // (el fondo salía gris aunque estuvieran cargadas).
          fadeAnimation={false}
          attributionControl
          className="h-full w-full"
          style={{ height: "100%", width: "100%" }}
        >
          <TileLayer url={TESELAS} attribution={ATRIBUCION} subdomains="abcd" maxZoom={20} />
          <Encuadre puntos={puntos} firma={firma} />
          <ControlArrastre activo={mover} />

          {lineas.map((l, i) =>
            l.tipo === "calle" ? (
              <Fragment key={`c${i}`}>
                {/* Borde claro debajo para que el trazado se lea sobre cualquier calle. */}
                <Polyline positions={l.puntos.map((p) => [p.lat, p.lng] as [number, number])} pathOptions={{ color: "#ffffff", weight: 8, opacity: 0.85 }} interactive={false} />
                <Polyline positions={l.puntos.map((p) => [p.lat, p.lng] as [number, number])} pathOptions={{ color: l.color, weight: 4.5, opacity: 0.95 }} interactive={false} />
              </Fragment>
            ) : (
              <Polyline
                key={`r${i}`}
                positions={l.puntos.map((p) => [p.lat, p.lng] as [number, number])}
                pathOptions={{ color: l.color, weight: 3, opacity: 0.8, dashArray: "6 8" }}
                interactive={false}
              />
            )
          )}

          {marcadores.map((m, i) => (
            <Marker key={`m${i}`} position={[m.punto.lat, m.punto.lng]} icon={iconos[i]} title={m.titulo.split("\n")[0]} zIndexOffset={m.forma === "lugar" ? 500 : 0}>
              <Tooltip direction="top" offset={[0, -12]}>
                <span className="whitespace-pre-line text-xs">{m.titulo}</span>
              </Tooltip>
            </Marker>
          ))}

          {posicion && (
            <>
              <CircleMarker center={[posicion.lat, posicion.lng]} radius={18} pathOptions={{ stroke: false, fillOpacity: 0.12 }} interactive={false} />
              <Marker position={[posicion.lat, posicion.lng]} icon={ICONO_POSICION} zIndexOffset={1000} title="Tu posición">
                <Tooltip direction="top" offset={[0, -8]}>Estás aquí</Tooltip>
              </Marker>
            </>
          )}
        </MapContainer>

        {trazados.isFetching && (
          <span className="pointer-events-none absolute left-1/2 top-2 z-[1000] flex -translate-x-1/2 items-center gap-1.5 rounded-full bg-card/95 px-3 py-1 text-xs text-muted-foreground shadow">
            <Loader2 className="h-3 w-3 animate-spin" /> Trazando rutas…
          </span>
        )}
        {tactil && (
          <button
            type="button"
            onClick={() => setMover((v) => !v)}
            aria-pressed={mover}
            className={cn(
              "absolute right-2 top-2 z-[1000] flex items-center gap-1 rounded-full px-3 py-1.5 text-xs font-medium shadow",
              mover ? "bg-primary text-primary-foreground" : "bg-card/95 text-foreground"
            )}
          >
            <Hand className="h-3.5 w-3.5" /> {mover ? "Listo" : "Mover el mapa"}
          </button>
        )}
      </div>

      {(leyenda?.length || hayRectas) && (
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground">
          {leyenda?.map((l) => (
            <span key={l.texto} className="flex items-center gap-1.5">
              <span className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ background: l.color }} aria-hidden />
              {l.texto}
            </span>
          ))}
          {hayRectas && <span>Las líneas punteadas son aproximadas (sin trazado de calles).</span>}
        </div>
      )}
    </div>
  );
}

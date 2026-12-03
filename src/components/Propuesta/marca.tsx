/**
 * Recursos gráficos del manual de marca 2026 para la propuesta: patrones, ilustraciones y
 * contenedores. Los archivos están en public/marca/{patrones,ilustraciones,contenedores}.
 * Las ilustraciones se usan como máscara, así toman el color del texto (`currentColor`).
 */
import type { CSSProperties, ReactNode } from "react";
import type { ClaveSeccion } from "@/lib/propuestaSecciones";
import { cn } from "@/lib/utils";

export type NombrePatron =
  | "rayas-magenta-petalo" | "rayas-oliva-cielo" | "rayas-magenta-beige"
  | "estrellas-magenta" | "estrellas-cielo" | "estrellas-beige"
  | "bandas-petalo" | "bandas-oliva" | "bandas-cielo"
  | "platos-oliva" | "platos-magenta" | "flores-cielo"
  | "frutas-cielo" | "frutas-oliva" | "frutas-magenta";

export type NombreIlustracion =
  | "aji" | "ajo" | "albahaca" | "alcachofa" | "batidor" | "brindis" | "carpa" | "champana"
  | "copas-champana" | "flores" | "guirnalda" | "limon" | "mesa" | "mesero" | "olivo" | "platos"
  | "puesto-mesa" | "rabano" | "romero" | "silla" | "sonido" | "tomate" | "torta" | "vela";

/** Tamaño de la baldosa en pantalla (px de ancho); las frutas son grandes en el archivo. */
const ANCHO_BALDOSA: Partial<Record<NombrePatron, number>> = {
  "frutas-cielo": 300, "frutas-oliva": 300, "frutas-magenta": 300,
};

export function estiloPatron(nombre: NombrePatron, escala = 1): CSSProperties {
  const ancho = ANCHO_BALDOSA[nombre];
  return {
    backgroundImage: `url(/marca/patrones/${nombre}.svg)`,
    backgroundRepeat: "repeat",
    ...(ancho ? { backgroundSize: `${ancho * escala}px auto` } : escala !== 1 ? { backgroundSize: `${escala * 100}% auto` } : {}),
  };
}

/** Franja decorativa de patrón a todo lo ancho. */
export function BandaPatron({ patron, className }: { patron: NombrePatron; className?: string }) {
  return <div aria-hidden className={cn("h-10 w-full sm:h-14", className)} style={estiloPatron(patron)} />;
}

/** Fondo de patrón con el contenido encima (como las piezas del manual: tarjeta beige sobre patrón). */
export function MarcoPatron({ patron, children, className }: { patron: NombrePatron; children: ReactNode; className?: string }) {
  return (
    <div className={cn("px-4 py-14 sm:py-20", className)} style={estiloPatron(patron)}>
      {children}
    </div>
  );
}

export function Ilustracion({ nombre, className }: { nombre: NombreIlustracion; className?: string }) {
  const url = `url(/marca/ilustraciones/${nombre}.svg)`;
  return (
    <span
      aria-hidden
      className={cn("inline-block h-10 w-10 shrink-0 bg-current", className)}
      style={{
        maskImage: url, WebkitMaskImage: url,
        maskRepeat: "no-repeat", WebkitMaskRepeat: "no-repeat",
        maskPosition: "center", WebkitMaskPosition: "center",
        maskSize: "contain", WebkitMaskSize: "contain",
      }}
    />
  );
}

/** Ilustración que acompaña cada sección de la propuesta. */
export const ILUSTRACION_SECCION: Record<ClaveSeccion, NombreIlustracion> = {
  pasabocas: "olivo",
  bebidas: "copas-champana",
  menu: "platos",
  personal: "mesero",
  logistica: "silla",
  menaje: "puesto-mesa",
  lugar: "carpa",
};

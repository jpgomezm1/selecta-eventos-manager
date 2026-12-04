import { createContext, useEffect, type RefObject } from "react";
import type { CotizacionPublicaExtra } from "@/integrations/supabase/apiShare";
import type { Cotizacion, CotizacionItemsState, CotizacionVersion } from "@/types/cotizador";
import type { DesgloseIva } from "@/lib/impuestos";
import type { PedidoCliente } from "@/lib/pedidosCliente";
import type { Plantilla } from "@/lib/propuestaPlantillas";
import type { ItemPropuesta, SeccionPropuesta, TotalesPropuesta } from "@/lib/propuestaSecciones";

/** Logo sobre fondos claros (magenta) y sobre fondos oscuros o de color (beige). Manual de marca 2026. */
export const LOGO_URL = "/marca/logo-magenta.svg";
export const LOGO_CLARO_URL = "/marca/logo-beige.svg";
/** Logo de Selecta To Go (manual 2026): en cielo sobre oliva y en magenta sobre fondos claros. */
export const LOGO_TOGO_CIELO_URL = "/marca/togo/logo-togo-cielo.svg";
export const LOGO_TOGO_MAGENTA_URL = "/marca/togo/logo-togo-magenta.svg";

/**
 * true dentro de la vista previa del cotizador: la propuesta se ve igual que la
 * del cliente, pero aceptar, pedir cambios y conversar quedan deshabilitados.
 */
export const PreviaPropuesta = createContext(false);

export const AVISO_PREVIA = "No disponible en la vista previa";

export type VersionPropuesta = CotizacionVersion & { items: CotizacionItemsState };

/** Todo lo que una plantilla necesita para dibujar la propuesta. */
export interface VistaPropuesta {
  plantilla: Plantilla;
  token: string;
  cotizacion: Cotizacion & CotizacionPublicaExtra;
  versiones: VersionPropuesta[];
  actual: VersionPropuesta | undefined;
  indiceActual: number;
  cambiarOpcion: (idx: number) => void;
  /** true mientras cambia de opción (para el fundido). */
  transicion: boolean;

  secciones: SeccionPropuesta[];
  totales: TotalesPropuesta;
  iva: DesgloseIva;
  ivaPct: number;
  /** Lo que se muestra como total (con IVA si se suma visible). */
  totalMostrado: number;

  clienteNombre: string | null;
  fechaLarga: string | null;
  horario: string | null;
  horarioMontaje: string | null;
  lugarTexto: string | null;
  comercial: string | null;
  validez: string | null;
  condiciones: string[];
  contacto: { url: string; tipo: "whatsapp" | "correo"; etiqueta: string };
  numero: string;

  pedidos: PedidoCliente[];
  pedidosDe: (item: ItemPropuesta) => PedidoCliente[];
  /** Abre el formulario de pedido: sobre un ítem, o general (agregar algo) con null. */
  pedirCambio: (item: ItemPropuesta | null) => void;

  refs: {
    portada: RefObject<HTMLElement>;
    total: RefObject<HTMLElement>;
    pie: RefObject<HTMLElement>;
  };
}

/** Tipografías por plantilla (las de boda y cóctel se cargan solo en la propuesta). */
/**
 * Tipografías de las plantillas, según el manual de marca 2026: títulos con la letra de títulos
 * de la marca (Elms Sans; Selecta decidió no licenciar Americana para web) y texto en Elms Sans.
 * El cóctel usa el estilo de Selecta To Go: todo en Elms Sans.
 */
const TITULO = "var(--font-serif)";
const TEXTO = "var(--font-sans)";
export const FUENTES: Record<Plantilla, { titulo: string; texto: string }> = {
  boda: { titulo: TITULO, texto: TEXTO },
  corporativo: { titulo: TEXTO, texto: TEXTO },
  social: { titulo: TITULO, texto: TEXTO },
  coctel: { titulo: TEXTO, texto: TEXTO },
  togo: { titulo: TEXTO, texto: TEXTO },
};

/** Las plantillas ya no cargan fuentes externas: todo sale de /fonts (ver index.css). */
export const URL_FUENTES_PROPUESTA = "";

/** Carga una sola vez las tipografías propias de las plantillas (solo en la propuesta y su vista previa). */
export function useFuentesPropuesta() {
  useEffect(() => {
    if (!URL_FUENTES_PROPUESTA || document.querySelector("link[data-fuentes-propuesta]")) return;
    const link = document.createElement("link");
    link.rel = "stylesheet";
    link.href = URL_FUENTES_PROPUESTA;
    link.dataset.fuentesPropuesta = "1";
    document.head.appendChild(link);
  }, []);
}

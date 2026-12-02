import { createContext, useEffect, type RefObject } from "react";
import type { CotizacionPublicaExtra } from "@/integrations/supabase/apiShare";
import type { Cotizacion, CotizacionItemsState, CotizacionVersion } from "@/types/cotizador";
import type { DesgloseIva } from "@/lib/impuestos";
import type { PedidoCliente } from "@/lib/pedidosCliente";
import type { Plantilla } from "@/lib/propuestaPlantillas";
import type { ItemPropuesta, SeccionPropuesta, TotalesPropuesta } from "@/lib/propuestaSecciones";

export const LOGO_URL = "https://storage.googleapis.com/cluvi/Selecta-Eventos/logo_selecta_nuevo.png";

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
export const FUENTES: Record<Plantilla, { titulo: string; texto: string }> = {
  boda: {
    titulo: "'Cormorant Garamond', 'Fraunces', ui-serif, Georgia, serif",
    texto: "'Instrument Sans', ui-sans-serif, system-ui, sans-serif",
  },
  corporativo: {
    titulo: "'Instrument Sans', ui-sans-serif, system-ui, sans-serif",
    texto: "'Instrument Sans', ui-sans-serif, system-ui, sans-serif",
  },
  social: {
    titulo: "'Fraunces', ui-serif, Georgia, serif",
    texto: "'Instrument Sans', ui-sans-serif, system-ui, sans-serif",
  },
  coctel: {
    titulo: "'Bricolage Grotesque', 'Instrument Sans', ui-sans-serif, system-ui, sans-serif",
    texto: "'Instrument Sans', ui-sans-serif, system-ui, sans-serif",
  },
};

export const URL_FUENTES_PROPUESTA =
  "https://fonts.googleapis.com/css2?family=Cormorant+Garamond:ital,wght@0,400;0,500;0,600;1,400;1,500&family=Bricolage+Grotesque:opsz,wght@12..96,400..800&display=swap";

/** Carga una sola vez las tipografías propias de las plantillas (solo en la propuesta y su vista previa). */
export function useFuentesPropuesta() {
  useEffect(() => {
    if (document.querySelector("link[data-fuentes-propuesta]")) return;
    const link = document.createElement("link");
    link.rel = "stylesheet";
    link.href = URL_FUENTES_PROPUESTA;
    link.dataset.fuentesPropuesta = "1";
    document.head.appendChild(link);
  }, []);
}

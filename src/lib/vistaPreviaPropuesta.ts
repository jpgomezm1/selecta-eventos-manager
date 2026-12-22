/**
 * Propuesta pública (/compartido/:token) armada sin llamadas a la base.
 *
 * Dos piezas puras:
 *  - `datosPropuesta`: de los datos de la propuesta (los mismos que trae
 *    fn_cotizacion_publica) a lo que dibujan las plantillas: plantilla,
 *    secciones, totales, IVA, fechas y validez. La usan la página pública y la
 *    vista previa, así las dos muestran lo mismo.
 *  - `propuestaDesdeBorrador`: del borrador del cotizador (en memoria, sin
 *    guardar) a esos mismos datos, para la "Vista previa" mientras se arma.
 */
import type { CotizacionPublicaExtra } from "@/integrations/supabase/apiShare";
import { totalTerceros } from "@/lib/terceros";
import type { Cotizacion, CotizacionItemsState, CotizacionVersion, LugarOption } from "@/types/cotizador";
import { desgloseIva, type DesgloseIva, type ModoIva } from "./impuestos";
import { fechaLocal, formatFechaLarga } from "./formato";
import { esPlantilla, resolverPlantilla, type Plantilla } from "./propuestaPlantillas";
import { armarSecciones, totalesPropuesta, type SeccionPropuesta, type TotalesPropuesta } from "./propuestaSecciones";
import { totalPersonal } from "./cotizacionPersonal";

export type CotizacionPropuesta = Cotizacion & CotizacionPublicaExtra;
export type VersionConItems = CotizacionVersion & { items: CotizacionItemsState };

/** Lo mismo que devuelve `getCotizacionByShareToken`. */
export interface DatosPublicos {
  cotizacion: CotizacionPropuesta;
  versiones: VersionConItems[];
  lugares: LugarOption[];
  condiciones: string[];
}

/* ── De los datos públicos a lo que dibuja la plantilla ─────────────────── */

const hora = (t: string | null | undefined) => (t ? t.slice(0, 5) : null);

/** "18:00 – 23:00", "Desde 18:00" o null. */
export function rangoHoras(a: string | null | undefined, b: string | null | undefined): string | null {
  const i = hora(a);
  const f = hora(b);
  if (i && f) return `${i} – ${f}`;
  if (i) return `Desde ${i}`;
  return null;
}

export interface DatosVista {
  plantilla: Plantilla;
  actual: VersionConItems | undefined;
  secciones: SeccionPropuesta[];
  totales: TotalesPropuesta;
  iva: DesgloseIva;
  ivaPct: number;
  totalMostrado: number;
  clienteNombre: string | null;
  fechaLarga: string | null;
  horario: string | null;
  horarioMontaje: string | null;
  lugarTexto: string | null;
  comercial: string | null;
  validez: string | null;
  condiciones: string[];
  numero: string;
}

export function datosPropuesta(
  data: DatosPublicos,
  opciones: { versiones?: VersionConItems[]; indice?: number; plantillaForzada?: string | null } = {}
): DatosVista {
  const { cotizacion, lugares } = data;
  const versiones = opciones.versiones ?? data.versiones;
  const plantilla = esPlantilla(opciones.plantillaForzada)
    ? opciones.plantillaForzada
    : resolverPlantilla(cotizacion.plantilla_propuesta, cotizacion.tipo_evento);
  const actual = versiones[opciones.indice ?? 0] ?? versiones[0];
  const lugar = lugares.find((l) => l.es_seleccionado);
  // Si el cliente paga el lugar directamente, se muestra pero no se cobra.
  const lugarPagado = !!(cotizacion as { lugar_pagado_por_cliente?: boolean | null }).lugar_pagado_por_cliente;
  const lugarTexto = lugar ? [lugar.nombre, lugar.ciudad].filter(Boolean).join(", ") : cotizacion.ubicacion_evento ?? null;

  const secciones = actual
    ? armarSecciones(
        plantilla,
        actual.items,
        lugar
          ? { id: lugar.id ?? "lugar", nombre: lugar.nombre, ciudad: lugar.ciudad, precio_referencia: lugarPagado ? 0 : Number(lugar.precio_referencia) || 0, gestionaCliente: lugarPagado }
          : null
      )
    : [];
  const totales = totalesPropuesta(secciones, actual?.total_override, cotizacion.numero_invitados);
  const ivaPct = Number(cotizacion.iva_pct ?? 19);
  const iva = desgloseIva(totales.total, cotizacion.modo_iva as ModoIva | undefined, ivaPct);

  const validez = (() => {
    if (cotizacion.vence_at) return formatFechaLarga(cotizacion.vence_at);
    const base = cotizacion.fecha_envio || cotizacion.created_at;
    if (!base) return null;
    const d = new Date(base);
    d.setDate(d.getDate() + 30);
    // QA2 #23 · igual que la base (vence_at): nunca después del evento.
    const evento = cotizacion.fecha_evento_estimada ? fechaLocal(String(cotizacion.fecha_evento_estimada).slice(0, 10)) : null;
    return formatFechaLarga(evento && evento < d ? evento : d);
  })();

  return {
    plantilla,
    actual,
    secciones,
    // QA 21-dic (hallazgo 10): el valor por invitado va con el mismo IVA que el total que ve el cliente.
    totales: {
      ...totales,
      porInvitado:
        iva.mostrarMonto && Number(cotizacion.numero_invitados) > 0
          ? iva.total / Number(cotizacion.numero_invitados)
          : totales.porInvitado,
    },
    iva,
    ivaPct,
    totalMostrado: iva.mostrarMonto ? iva.total : totales.total,
    clienteNombre: cotizacion.cliente?.nombre || cotizacion.cliente_nombre || null,
    fechaLarga: cotizacion.fecha_evento_estimada ? formatFechaLarga(cotizacion.fecha_evento_estimada) : null,
    horario: rangoHoras(cotizacion.hora_inicio, cotizacion.hora_fin),
    horarioMontaje: rangoHoras(cotizacion.hora_montaje_inicio, cotizacion.hora_montaje_fin),
    lugarTexto,
    comercial:
      cotizacion.comercial_encargado && cotizacion.comercial_encargado !== "Sin asignar" ? cotizacion.comercial_encargado : null,
    validez,
    condiciones: data.condiciones ?? [],
    numero: cotizacion.id ? `№ ${String(cotizacion.id).slice(0, 4).toUpperCase()}` : "№ —",
  };
}

/* ── Del borrador del cotizador a los datos públicos ─────────────────────── */

export interface OpcionBorrador {
  id: string;
  nombre_opcion: string;
  items: CotizacionItemsState;
  total_override?: number | null;
}

export interface BorradorPropuesta {
  /** Id de la cotización si ya existe (edición de una opción); null en una nueva. */
  cotizacionId?: string | null;
  nombre: string;
  clienteNombre?: string | null;
  invitados: number;
  fechaEvento?: string | null;
  horaInicio?: string | null;
  horaFin?: string | null;
  horaMontajeInicio?: string | null;
  horaMontajeFin?: string | null;
  comercial?: string | null;
  tipoEvento?: string | null;
  /** La plantilla elegida a mano (cotizaciones.plantilla_propuesta). */
  plantilla?: string | null;
  /** Fotos del banco elegidas (cotizaciones.imagen_portada / imagen_seccion). */
  imagenPortada?: string | null;
  imagenSeccion?: string | null;
  modoIva?: string | null;
  ivaPct?: number | null;
  venceAt?: string | null;
  fechaEnvio?: string | null;
  /** Base de la validez cuando no hay vencimiento ni envío (en una nueva: hoy). */
  creadaEn?: string | null;
  lugares: LugarOption[];
  /** El cliente paga el lugar directamente (cotizaciones.lugar_pagado_por_cliente). */
  lugarPagado?: boolean | null;
  /** Texto del lugar cuando no hay uno elegido en la lista. */
  ubicacion?: string | null;
  opciones: OpcionBorrador[];
  /** Categoría del recetario por plato (el borrador no la guarda; agrupa la carta). */
  categoriasPlato?: Record<string, string | null | undefined>;
}

const vacio = (s: string | null | undefined) => {
  const t = (s ?? "").trim();
  return t ? t : null;
};

/** Suma de los ítems de una opción, sin el lugar (igual que el total de la versión). */
export function totalItems(items: CotizacionItemsState): number {
  return (
    items.platos.reduce((a, p) => a + (Number(p.precio_unitario) || 0) * (Number(p.cantidad) || 0), 0) +
    totalPersonal(items.personal) +
    items.transportes.reduce((a, t) => a + (Number(t.tarifa_unitaria) || 0) * (Number(t.cantidad) || 0), 0) +
    (items.menaje ?? []).reduce((a, m) => a + (Number(m.precio_alquiler) || 0) * (Number(m.cantidad) || 0), 0) +
    totalTerceros(items)
  );
}

/**
 * Arma los datos que vería el cliente con lo que hay en pantalla. No guarda ni
 * consulta nada. Quita lo interno (personas asignadas) y completa la categoría
 * de cada plato para que la carta se agrupe como en la propuesta real.
 */
export function propuestaDesdeBorrador(b: BorradorPropuesta): DatosPublicos {
  const cotizacionId = b.cotizacionId ?? "";
  const versiones: VersionConItems[] = b.opciones.map((o, i) => {
    const items: CotizacionItemsState = {
      platos: o.items.platos.map((p) => {
        const propia = (p as { categoria?: string | null }).categoria;
        return { ...p, categoria: propia ?? b.categoriasPlato?.[p.plato_id] ?? null } as typeof p;
      }),
      personal: o.items.personal.map(({ asignados: _asignados, ...p }) => p),
      transportes: o.items.transportes.map((t) => ({ ...t })),
      menaje: (o.items.menaje ?? []).map((m) => ({ ...m })),
      // El cliente no ve el costo ni el proveedor.
      terceros: (o.items.terceros ?? []).map((t) => ({ ...t, costo_unitario: 0, proveedor_id: null })),
    };
    return {
      id: o.id,
      cotizacion_id: cotizacionId,
      nombre_opcion: o.nombre_opcion,
      version_index: i + 1,
      total: totalItems(items),
      total_override: o.total_override ?? null,
      estado: "Pendiente por Aprobación",
      is_definitiva: false,
      items,
    };
  });

  const lugares = b.lugares.filter((l) => (l.nombre ?? "").trim());
  const elegido = lugares.find((l) => l.es_seleccionado);

  const cotizacion: CotizacionPropuesta = {
    id: cotizacionId,
    nombre_cotizacion: b.nombre.trim() || "Propuesta sin nombre",
    cliente_nombre: vacio(b.clienteNombre),
    numero_invitados: Math.max(0, Number(b.invitados) || 0),
    fecha_evento_estimada: vacio(b.fechaEvento),
    ubicacion_evento: vacio(elegido?.nombre) ?? vacio(b.ubicacion),
    comercial_encargado: vacio(b.comercial) ?? "Sin asignar",
    total_cotizado: versiones[0]?.total ?? 0,
    estado: "Pendiente por Aprobación",
    hora_inicio: vacio(b.horaInicio),
    hora_fin: vacio(b.horaFin),
    hora_montaje_inicio: vacio(b.horaMontajeInicio),
    hora_montaje_fin: vacio(b.horaMontajeFin),
    fecha_envio: vacio(b.fechaEnvio),
    created_at: vacio(b.creadaEn),
    tipo_evento: vacio(b.tipoEvento),
    plantilla_propuesta: vacio(b.plantilla),
    imagen_portada: vacio(b.imagenPortada),
    imagen_seccion: vacio(b.imagenSeccion),
    vence_at: vacio(b.venceAt),
    modo_iva: vacio(b.modoIva),
    iva_pct: b.ivaPct ?? null,
    aceptada_at: null,
    aceptada_version_id: null,
  };
  (cotizacion as { lugar_pagado_por_cliente?: boolean }).lugar_pagado_por_cliente = !!b.lugarPagado;

  return { cotizacion, versiones, lugares, condiciones: [] };
}

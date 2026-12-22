/**
 * Arma las secciones de la propuesta pública según la plantilla.
 *
 * Lógica pura: recibe los ítems de una opción (A/B/…) y el lugar elegido y
 * devuelve secciones con sus ítems, subtotales y, para el menú, los grupos de
 * la carta (pasabocas, entradas, fuertes, guarniciones, bebidas). La plantilla
 * de cóctel separa pasabocas y barra en secciones propias.
 */
import type { CotizacionItemsState } from "@/types/cotizador";
import { formatPrecioLinea } from "./formato";
import type { Plantilla } from "./propuestaPlantillas";
import { nombrePersonal, precioPorPersona, recargoPersonal, subtotalPersonal, textoRecargo } from "./cotizacionPersonal";

/**
 * QA 21-dic (hallazgo 28): el catálogo de personal usa nombres internos en mayúsculas
 * ("PERSONAL DE SERVICIO MESERO POR HORA"). La propuesta muestra un nombre para el cliente.
 */
/** QA 21-dic (hallazgo 28): notas de bodega entre paréntesis ("(una llegó rota)") no van a la propuesta. */
export function sinNotaInterna(nombre: string): string {
  return (nombre ?? "")
    .replace(/\s*\((?=[^)]*\b(buen[oa]s?|rot[oa]s?|lleg[oó]|falta[n]?|dañad[oa]s?|revisar|ojo|no sirve[n]?)\b)[^)]*\)/giu, "")
    .trim();
}

export function rolParaCliente(rol: string | null | undefined): string {
  const r = (rol ?? "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toUpperCase();
  if (r.includes("CAPITAN")) return "Capitán de servicio";
  if (r.includes("MESERO")) return "Mesero";
  if (r.includes("BARMAN")) return "Barman";
  if (r.includes("PARRILLERO")) return "Parrillero";
  if (r.includes("SERVICIO DE ALIMENTOS")) return "Servicio de alimentos";
  if (r.includes("DESMONTAJE")) return "Desmontaje de mobiliario y decoración";
  if (r.includes("MONTAJE")) return "Montaje de mobiliario y decoración";
  if (r.includes("STEWARD")) return "Steward (lavado de menaje)";
  if (r.includes("WEDDING")) return "Wedding day";
  const limpio = (rol ?? "").replace(/\s+POR HORA$/i, "").trim().toLowerCase();
  return limpio ? limpio[0].toUpperCase() + limpio.slice(1) : "";
}

export type TipoItemPropuesta = "plato" | "personal" | "transporte" | "menaje" | "lugar";

export interface ItemPropuesta {
  /** Clave estable para React y para cruzar con los pedidos del cliente. */
  clave: string;
  tipo: TipoItemPropuesta;
  /** Id del ítem en su catálogo (null en un transporte calculado). */
  ref: string | null;
  nombre: string;
  categoria: CategoriaMenu | null;
  cantidad: number;
  /** Precio de una unidad (para el personal, por persona y jornada). */
  unitario: number;
  total: number;
  /** Recorrido #19 · texto en lugar del precio (el lugar que paga el cliente). */
  nota?: string;
}

export type CategoriaMenu = "pasaboca" | "entrada" | "fuerte" | "guarnicion" | "bebida" | "otro";

export type ClaveSeccion = "pasabocas" | "bebidas" | "menu" | "personal" | "logistica" | "menaje" | "lugar";

export interface GrupoMenu {
  categoria: CategoriaMenu;
  titulo: string;
  items: ItemPropuesta[];
}

export interface SeccionPropuesta {
  clave: ClaveSeccion;
  titulo: string;
  items: ItemPropuesta[];
  subtotal: number;
  /** Solo en secciones de comida: la carta agrupada por categoría. */
  grupos?: GrupoMenu[];
}

export interface LugarPropuesta {
  id: string;
  nombre: string;
  ciudad?: string | null;
  precio_referencia: number;
  /** El cliente paga el lugar directamente: se muestra sin precio. */
  gestionaCliente?: boolean;
}

type PlatoConCategoria = CotizacionItemsState["platos"][number] & { categoria?: string | null };

/** "Pasaboca", "Pasabocas", "Bebida", "Fuerte"… del recetario → categoría de la carta. */
export function categoriaMenu(categoria: string | null | undefined): CategoriaMenu {
  const c = (categoria ?? "")
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .trim()
    .toLowerCase();
  if (!c) return "otro";
  if (c.startsWith("pasaboc") || c.startsWith("canape") || c.startsWith("bocad")) return "pasaboca";
  if (c.startsWith("entrada")) return "entrada";
  if (c.startsWith("fuerte") || c.startsWith("plato fuerte") || c.startsWith("principal")) return "fuerte";
  if (c.startsWith("guarnic")) return "guarnicion";
  if (c.startsWith("bebida") || c.startsWith("coctel") || c.startsWith("licor") || c.startsWith("vino")) return "bebida";
  return "otro";
}

const ORDEN_MENU: CategoriaMenu[] = ["pasaboca", "entrada", "fuerte", "guarnicion", "otro", "bebida"];

const TITULO_GRUPO: Record<CategoriaMenu, string> = {
  pasaboca: "Pasabocas",
  entrada: "Entradas",
  fuerte: "Platos fuertes",
  guarnicion: "Guarniciones",
  bebida: "Bebidas",
  otro: "Otros",
};

/** Todos los ítems de la opción en el orden de la propuesta. */
export function itemsDePropuesta(items: CotizacionItemsState, lugar?: LugarPropuesta | null): ItemPropuesta[] {
  const out: ItemPropuesta[] = [];
  (items.platos as PlatoConCategoria[]).forEach((p, i) => {
    const cantidad = Number(p.cantidad) || 0;
    const unitario = Number(p.precio_unitario) || 0;
    out.push({
      clave: `plato:${p.plato_id ?? i}:${i}`,
      tipo: "plato",
      ref: p.plato_id ?? null,
      nombre: p.nombre,
      categoria: categoriaMenu(p.categoria),
      cantidad,
      unitario,
      total: unitario * cantidad,
    });
  });
  items.personal.forEach((p, i) => {
    out.push({
      clave: `personal:${p.personal_costo_id ?? i}:${i}`,
      tipo: "personal",
      ref: p.personal_costo_id ?? null,
      nombre: nombrePersonal({ ...p, rol: rolParaCliente(p.rol) }),
      categoria: null,
      cantidad: Number(p.cantidad) || 0,
      unitario: precioPorPersona(p),
      total: subtotalPersonal(p),
    });
  });
  // Decisión de JP (21-dic): el recargo de ley del personal va en una línea aparte.
  const recargo = recargoPersonal(items.personal);
  if (recargo > 0) {
    out.push({
      clave: "personal:recargo",
      tipo: "personal",
      ref: null,
      nombre: `Recargo de ley (${textoRecargo(items.personal.map((p) => p.recargo_detalle))})`,
      categoria: null,
      cantidad: 1,
      unitario: recargo,
      total: recargo,
    });
  }
  items.transportes.forEach((t, i) => {
    const cantidad = Number(t.cantidad) || 0;
    const unitario = Number(t.tarifa_unitaria) || 0;
    const id = t.transporte_id && !String(t.transporte_id).startsWith("calc:") ? String(t.transporte_id) : null;
    out.push({
      clave: `transporte:${id ?? t.lugar}:${i}`,
      tipo: "transporte",
      ref: id,
      nombre: t.lugar,
      categoria: null,
      cantidad,
      unitario,
      total: unitario * cantidad,
    });
  });
  (items.menaje ?? []).forEach((m, i) => {
    const cantidad = Number(m.cantidad) || 0;
    const unitario = Number(m.precio_alquiler) || 0;
    out.push({
      clave: `menaje:${m.menaje_id ?? i}:${i}`,
      tipo: "menaje",
      ref: m.menaje_id ?? null,
      nombre: sinNotaInterna(m.nombre),
      categoria: null,
      cantidad,
      unitario,
      total: unitario * cantidad,
    });
  });
  (items.terceros ?? []).forEach((t, i) => {
    const cantidad = Number(t.cantidad) || 0;
    const unitario = Number(t.precio_unitario) || 0;
    out.push({
      clave: `tercero:${i}`,
      // Va con el menaje y el mobiliario; sin ref (no es del catálogo).
      tipo: "menaje",
      ref: null,
      nombre: t.descripcion,
      categoria: null,
      cantidad,
      unitario,
      total: unitario * cantidad,
    });
  });
  if (lugar && (lugar.gestionaCliente || lugar.precio_referencia > 0)) {
    const precioLugar = lugar.gestionaCliente ? 0 : lugar.precio_referencia;
    out.push({
      clave: `lugar:${lugar.id}`,
      tipo: "lugar",
      ref: lugar.id,
      nombre: [lugar.nombre, lugar.ciudad].filter(Boolean).join(", "),
      categoria: null,
      cantidad: 1,
      unitario: precioLugar,
      total: precioLugar,
      ...(lugar.gestionaCliente ? { nota: "Lo gestiona el cliente" } : {}),
    });
  }
  return out;
}

/** La carta: grupos por categoría en orden de servicio, sin grupos vacíos. */
export function agruparMenu(items: ItemPropuesta[]): GrupoMenu[] {
  return ORDEN_MENU.map((categoria) => ({
    categoria,
    titulo: TITULO_GRUPO[categoria],
    items: items.filter((it) => (it.categoria ?? "otro") === categoria),
  })).filter((g) => g.items.length > 0);
}

const TITULOS: Record<Plantilla, Record<ClaveSeccion, string>> = {
  boda: {
    pasabocas: "Pasabocas",
    bebidas: "Bebidas",
    menu: "La carta",
    personal: "El servicio",
    logistica: "Logística",
    menaje: "La mesa",
    lugar: "El lugar",
  },
  corporativo: {
    pasabocas: "Pasabocas",
    bebidas: "Bebidas",
    menu: "Alimentos y bebidas",
    personal: "Equipo de servicio",
    logistica: "Logística y transporte",
    menaje: "Equipamiento y menaje",
    lugar: "Sede del evento",
  },
  social: {
    pasabocas: "Para picar",
    bebidas: "Para brindar",
    menu: "El menú",
    personal: "Quiénes te atienden",
    logistica: "Transporte",
    menaje: "Mesa y menaje",
    lugar: "El lugar",
  },
  coctel: {
    pasabocas: "Pasabocas",
    bebidas: "La barra",
    menu: "De la cocina",
    personal: "Servicio",
    logistica: "Logística",
    menaje: "Menaje y barra",
    lugar: "El lugar",
  },
  togo: {
    pasabocas: "Para picar",
    bebidas: "Bebidas",
    menu: "Tu pedido",
    personal: "Servicio",
    logistica: "Entrega",
    menaje: "Mobiliario y alquiler",
    lugar: "Lugar",
  },
};

function seccion(plantilla: Plantilla, clave: ClaveSeccion, items: ItemPropuesta[], conGrupos = false): SeccionPropuesta {
  return {
    clave,
    titulo: TITULOS[plantilla][clave],
    items,
    subtotal: items.reduce((a, it) => a + it.total, 0),
    ...(conGrupos ? { grupos: agruparMenu(items) } : {}),
  };
}

/**
 * Secciones de la propuesta para la plantilla. El orden y los títulos cambian
 * por plantilla; los ítems y montos son los mismos (suman lo mismo en todas).
 */
export function armarSecciones(
  plantilla: Plantilla,
  items: CotizacionItemsState,
  lugar?: LugarPropuesta | null
): SeccionPropuesta[] {
  const todos = itemsDePropuesta(items, lugar);
  const de = (tipo: TipoItemPropuesta) => todos.filter((it) => it.tipo === tipo);
  const platos = de("plato");

  let comida: SeccionPropuesta[];
  if (plantilla === "coctel") {
    comida = [
      seccion(plantilla, "pasabocas", platos.filter((p) => p.categoria === "pasaboca")),
      seccion(plantilla, "bebidas", platos.filter((p) => p.categoria === "bebida")),
      seccion(plantilla, "menu", platos.filter((p) => p.categoria !== "pasaboca" && p.categoria !== "bebida"), true),
    ];
  } else if (plantilla === "togo") {
    // To Go: el pedido es una lista de productos, sin carta por tiempos.
    comida = [seccion(plantilla, "menu", platos)];
  } else {
    comida = [seccion(plantilla, "menu", platos, true)];
  }

  const servicio = [
    seccion(plantilla, "personal", de("personal")),
    seccion(plantilla, "logistica", de("transporte")),
    seccion(plantilla, "menaje", de("menaje")),
    seccion(plantilla, "lugar", de("lugar")),
  ];

  // Corporativo: la logística y el equipo van antes del equipamiento (foco en cumplimiento).
  const orden =
    plantilla === "corporativo"
      ? [...comida, servicio[1], servicio[0], servicio[2], servicio[3]]
      : [...comida, ...servicio];

  return orden.filter((s) => s.items.length > 0);
}

export interface TotalesPropuesta {
  /** Suma de los ítems + el lugar. */
  calculado: number;
  /** Lo que ve el cliente antes de IVA: el override del admin si existe. */
  total: number;
  porInvitado: number;
}

/** Total de la opción: override del admin si lo hay; si no, la suma de las secciones. */
export function totalesPropuesta(
  secciones: SeccionPropuesta[],
  totalOverride: number | null | undefined,
  invitados: number
): TotalesPropuesta {
  const calculado = secciones.reduce((a, s) => a + s.subtotal, 0);
  const total = totalOverride != null ? Number(totalOverride) : calculado;
  return { calculado, total, porInvitado: invitados > 0 ? total / invitados : 0 };
}

/**
 * Normaliza nombres en MAYÚSCULAS ("PERSONAL DE SERVICIO MESERO") a tipo título.
 * No toca los que ya vienen en mayúsculas y minúsculas.
 */
export function nombreLegible(s: string): string {
  if (!s) return s;
  const letras = s.replace(/[^A-Za-zÁÉÍÓÚÑáéíóúñ]/g, "");
  if (letras.length === 0) return s;
  const mayus = letras.split("").filter((ch) => ch === ch.toUpperCase()).length / letras.length;
  if (mayus < 0.7) return s;
  return s.toLowerCase().replace(/(^|[\s\-/])(\p{L})/gu, (_, sep: string, ch: string) => sep + ch.toUpperCase());
}

/** Precio de una línea en la propuesta: la nota si la tiene ("Lo gestiona el cliente"), si no el precio o "Incluido". */
export function precioItem(it: Pick<ItemPropuesta, "total" | "nota">): string {
  return it.nota ?? formatPrecioLinea(it.total);
}

/** Subtotal de una sección: si todas sus líneas llevan nota y no suman, se muestra la nota. */
export function precioSeccion(s: { subtotal: number; items: Pick<ItemPropuesta, "nota">[] }): string {
  if (s.subtotal === 0 && s.items.length > 0 && s.items.every((i) => i.nota)) return s.items[0].nota!;
  return formatPrecioLinea(s.subtotal);
}

/**
 * Rentabilidad de un evento.
 *
 * Ingresos = lo que se le cobra al cliente, que es `cotizaciones.total_cotizado`
 * de la versión congelada del evento. Las tablas evento_requerimiento_* sirven
 * para el desglose por concepto, pero su suma NO es el ingreso: no incluye el
 * precio del lugar y no refleja el `total_override`, así que en un evento con
 * descuento da un número que nadie facturó.
 *
 * Costos = tres fuentes distintas, y la distinción importa porque no todas
 * tienen la misma confianza:
 *   1. Alimentos — derivado del recetario (costo de los ingredientes de cada
 *      plato). Solo vale lo que valga la data de costos de insumos.
 *   2. Personal — `evento_personal.pago_calculado`, lo que efectivamente se le
 *      paga al equipo. Es el más confiable porque se liquida contra él.
 *   3. Manuales — todo lo demás (decoración, flores, AV, fletes), capturado a
 *      mano en `evento_costos`.
 *
 * El margen se marca como "no confiable" cuando el costo de alimentos es 0
 * habiendo platos en el evento: es el caso real hoy (la mayoría de los
 * ingredientes tienen costo $0) y mostrar 90% de margen sin advertirlo sería
 * peor que no mostrar nada.
 */

export type EstadoPagoCosto = "pendiente" | "anticipo" | "pagado" | "credito";

export interface EventoCosto {
  id: string;
  evento_id: string;
  categoria: string;
  descripcion: string | null;
  proveedor: string | null;
  monto: number;
  estado_pago: EstadoPagoCosto;
}

export const CATEGORIAS_COSTO = [
  "Materias primas / Alimentos",
  "Bebidas",
  "Catering externo",
  "Alquiler de menaje",
  "Decoración y flores",
  "Audiovisuales e iluminación",
  "Personal externo",
  "Transporte y fletes",
  "Servicios de terceros",
  "Gastos administrativos",
  "Otros",
] as const;

export const ESTADOS_PAGO: Array<{ value: EstadoPagoCosto; label: string }> = [
  { value: "pendiente", label: "Pendiente" },
  { value: "anticipo", label: "Anticipo pagado" },
  { value: "pagado", label: "Pagado total" },
  { value: "credito", label: "Crédito 30 días" },
];

export interface IngresosEvento {
  platos: number;
  personal: number;
  menaje: number;
  transporte: number;
  /** El lugar no se copia al evento: se lee de la cotización congelada. */
  lugar: number;
  /**
   * Diferencia entre el total cotizado y la suma de las líneas. Es el descuento
   * o el `total_override` que se le aplicó a la cotización. Se muestra en vez de
   * esconderse: si no, las columnas no suman y nadie sabe por qué.
   */
  ajuste: number;
  /** Consumos adicionales cobrados durante el evento (evento_cargos_adicionales), incluidos los cambios. */
  consumos: number;
  /**
   * Parte de `consumos` que viene de cambios del evento (invitados, platos, menaje). Esos cambios ya
   * están dentro de las líneas de requerimiento, así que no son un "descuento" sobre la cotización.
   */
  cambios: number;
  /** Menaje roto o perdido que se le cobra al cliente (neto de exoneraciones), como en el cierre. */
  menajePerdido: number;
  /** Alquiler del menaje cotizado que no salió de bodega (se resta, como en el cierre). */
  menajeNoDespachado: number;
  /** Lo que realmente se le cobra al cliente: cotizado − menaje que no salió + consumos + menaje perdido. */
  total: number;
}

export interface CostosEvento {
  /** Derivado del recetario, corregido con lo que de verdad costaron las compras del evento. */
  alimentos: number;
  /** Solo recetario × costo del catálogo (antes de compras reales). */
  alimentosTeorico: number;
  /** Diferencia por compras reales (real − teórico de lo comprado); 0 si no hay compras. */
  ajusteCompras: number;
  /**
   * Suma de pago_calculado del personal asignado. Recorrido #111: si nadie tiene pago calculado y hay
   * personal cotizado, se estima con lo cotizado (igual que _fn_rentabilidad_evento).
   */
  personal: number;
  personalEstimado: boolean;
  /** F3.1.6 · costo de transporte de las rutas (o estimado de los tramos); 0 si hay costo manual de transporte. */
  transporte: number;
  /** De dónde sale el costo de transporte. */
  transporteFuente: "rutas" | "estimado" | "manual" | "sin_datos";
  /** Suma de las líneas manuales de evento_costos. */
  manuales: number;
  /** QA3 #2 · mermas ligadas al evento (insumos, platos, merma al producir). */
  mermas: number;
  /** QA3 · mano de obra de cocina medida por el cronómetro (nunca estimada). */
  manoObraCocina: number;
  /** QA3 · CIF sobre alimentos + mano de obra de cocina, como en la ficha del plato. */
  cif: number;
  /** false = no hay compras reales del evento: los alimentos son la receta (teórico). */
  alimentosConCompras: boolean;
  /** Reserva sobre la suma de los tres anteriores. */
  imprevistos: number;
  total: number;
}

export interface Rentabilidad {
  ingresos: IngresosEvento;
  costos: CostosEvento;
  utilidad: number;
  /** null si no hay ingresos: un margen sobre 0 no significa nada. */
  margen: number | null;
  /** true si hay platos en el evento pero su costo derivado es 0. */
  costoAlimentosIncompleto: boolean;
  /**
   * true cuando la cotización no tiene `total_cotizado` y hubo que caer a la
   * suma de las líneas. El margen sigue siendo util, pero ignora descuentos.
   */
  ingresoSinCotizacion: boolean;
  /**
   * Costos que todavía no están cargados. Mientras haya alguno, un margen alto
   * no es una buena noticia sino un dato incompleto: el semáforo queda "parcial".
   */
  costosFaltantes: string[];
  semaforo: "verde" | "amarillo" | "rojo" | "parcial" | "sin-datos";
}

/** Tipos de cargo que salen de "Cambiar el evento" (ya reflejados en los requerimientos). */
/** "baja_evento" es negativo: la baja que se descuenta, se pasa a otro evento o se devuelve. */
export const TIPOS_CARGO_CAMBIO = ["cambio_tardio", "cambio_evento", "baja_evento"];

export interface ConsumoAdicional {
  plato_id: string | null;
  tipo?: string | null;
  cantidad: number;
  subtotal: number;
}

/** Umbrales del briefing financiero que ya usa el cliente. */
export const UMBRAL_MARGEN_VERDE = 30;
export const UMBRAL_MARGEN_AMARILLO = 20;

export interface RequerimientoConSubtotal {
  subtotal: number;
}

export interface PlatoRequerido {
  plato_id: string;
  cantidad: number;
}

/**
 * Costo de UNA porción de cada plato a partir de sus ingredientes.
 * Misma fórmula que usa el recetario para mostrar el costo derivado.
 *
 * Las cantidades de `plato_ingredientes` son las de la receta completa, que
 * rinde `porciones_receta` porciones (un chimichurri de 2 L, una lasaña de 20).
 * Se divide igual que las solicitudes de compra (fn_necesidades_evento) y la cocina
 * (apiCocina): sin esa división el costo del lote se cobraba por cada plato y
 * el margen del evento salía multiplicado por las porciones de la receta.
 */
export interface SubrecetaUso {
  plato_id: string;
  subreceta_id: string;
  /** En la unidad de rendimiento de la sub-receta (porciones, gr, ml…). */
  cantidad: number;
  /** Porciones (rendimiento) de la sub-receta. */
  porciones_receta: number | null;
  /** Porciones del plato que la usa. */
  plato_porciones: number | null;
}

export function construirCostoPorPlato(
  platoIngredientes: Array<{
    plato_id: string;
    cantidad: number;
    ingrediente?: { costo_por_unidad?: number } | null;
    porciones_receta?: number | null;
  }>,
  subrecetas: SubrecetaUso[] = []
): Map<string, number> {
  // F2.3.1 · costo por porción en cadena: (ingredientes + Σ sub-receta × su costo por
  // unidad) ÷ porciones del plato. Con protección de ciclos (la base también los impide).
  const porciones = new Map<string, number>();
  const ingredientes = new Map<string, number>();
  for (const pi of platoIngredientes) {
    if (pi.porciones_receta && pi.porciones_receta > 0) porciones.set(pi.plato_id, pi.porciones_receta);
    ingredientes.set(pi.plato_id, (ingredientes.get(pi.plato_id) ?? 0) + pi.cantidad * (pi.ingrediente?.costo_por_unidad ?? 0));
  }
  const usos = new Map<string, SubrecetaUso[]>();
  for (const s of subrecetas) {
    if (s.plato_porciones && s.plato_porciones > 0) porciones.set(s.plato_id, s.plato_porciones);
    if (s.porciones_receta && s.porciones_receta > 0) porciones.set(s.subreceta_id, s.porciones_receta);
    usos.set(s.plato_id, [...(usos.get(s.plato_id) ?? []), s]);
  }
  const memo = new Map<string, number>();
  const costoPorPorcion = (id: string, camino: Set<string>): number => {
    const ya = memo.get(id);
    if (ya !== undefined) return ya;
    if (camino.has(id)) return 0;
    camino.add(id);
    const deSubs = (usos.get(id) ?? []).reduce((t, u) => t + u.cantidad * costoPorPorcion(u.subreceta_id, camino), 0);
    camino.delete(id);
    const total = ((ingredientes.get(id) ?? 0) + deSubs) / (porciones.get(id) ?? 1);
    memo.set(id, total);
    return total;
  };
  const mapa = new Map<string, number>();
  for (const id of new Set([...ingredientes.keys(), ...usos.keys()])) mapa.set(id, costoPorPorcion(id, new Set()));
  return mapa;
}

function sumarSubtotales(items: RequerimientoConSubtotal[]): number {
  return items.reduce((s, i) => s + (Number(i.subtotal) || 0), 0);
}

export function calcularRentabilidad(input: {
  platos: Array<PlatoRequerido & RequerimientoConSubtotal>;
  personal: RequerimientoConSubtotal[];
  menaje: RequerimientoConSubtotal[];
  transporte: RequerimientoConSubtotal[];
  costoPorPlato: Map<string, number>;
  pagosPersonal: Array<{ pago_calculado?: number | null }>;
  costosManuales: EventoCosto[];
  imprevistoPct: number;
  /** `cotizaciones.total_cotizado` de la versión congelada del evento. */
  totalCotizado: number;
  /** Precio del lugar seleccionado, que no vive en las tablas de requerimiento. */
  precioLugar: number;
  /** Consumos adicionales del evento: suman al ingreso y, si son platos, a su costo. */
  consumosAdicionales?: ConsumoAdicional[];
  /** Cantidad de personas asignadas al evento sin pago liquidado. */
  personalSinLiquidar?: number;
  /** Del reporte de facturación: menaje cotizado que no se despachó. */
  menajeNoDespachado?: number;
  /** Del reporte de facturación: menaje roto o perdido que se cobra (neto de exoneraciones). */
  menajePerdido?: number;
  /** F2.2.8 · costo de alimentos con las compras reales del evento (fn_costo_alimentos_evento). */
  costoAlimentosCompras?: { teorico: number; real: number; insumosConCompra: number; insumos: number } | null;
  /** F3.1.6 · costo de transporte de las rutas aprobadas (repartido) o estimado de los tramos. */
  costoTransporte?: { costo: number; fuente: "rutas" | "estimado" | "sin_datos" } | null;
  /** QA3 · lo que pasó en cocina (`_fn_cocina_evento`): mermas y mano de obra medida. */
  cocina?: { mermas: number; manoObra: number } | null;
  /** Parámetro `cif_pct`. */
  cifPct?: number;
}): Rentabilidad {
  const consumosAdicionales = input.consumosAdicionales ?? [];
  const lineas = {
    platos: sumarSubtotales(input.platos),
    personal: sumarSubtotales(input.personal),
    menaje: sumarSubtotales(input.menaje),
    transporte: sumarSubtotales(input.transporte),
    lugar: Number(input.precioLugar) || 0,
  };
  const sumaLineas =
    lineas.platos + lineas.personal + lineas.menaje + lineas.transporte + lineas.lugar;

  // El ingreso del evento es lo que se le COBRÓ al cliente, y eso vive en
  // `cotizaciones.total_cotizado`: respeta el total_override (descuentos) y el
  // precio del lugar. Sumar los subtotales de evento_requerimiento_* da otro
  // numero, y era el que mostraba este panel — con un descuento, el margen
  // salia inflado y no cuadraba con el reporte de facturacion.
  const usaCotizado = Number(input.totalCotizado) > 0;
  const totalCotizado = usaCotizado ? Number(input.totalCotizado) : sumaLineas;
  const consumos = sumarSubtotales(consumosAdicionales);
  const cambios = sumarSubtotales(consumosAdicionales.filter((c) => TIPOS_CARGO_CAMBIO.includes(c.tipo ?? "")));
  const menajeNoDespachado = Number(input.menajeNoDespachado) || 0;
  const menajePerdido = Number(input.menajePerdido) || 0;

  const ingresos: IngresosEvento = {
    ...lineas,
    // Las líneas ya traen los cambios del evento; el ajuste es solo el descuento real de la cotización.
    ajuste: totalCotizado - (sumaLineas - cambios),
    consumos,
    cambios,
    menajePerdido,
    menajeNoDespachado,
    // Mismo total que el cierre (fn_reporte_facturacion_evento.total_a_facturar).
    total: totalCotizado - menajeNoDespachado + consumos + menajePerdido,
  };

  const costoPlatos = (items: Array<{ plato_id: string | null; cantidad: number }>) =>
    items.reduce((s, p) => {
      const unitario = p.plato_id ? input.costoPorPlato.get(p.plato_id) ?? 0 : 0;
      return s + unitario * (Number(p.cantidad) || 0);
    }, 0);
  const alimentosTeorico = costoPlatos(input.platos) + costoPlatos(consumosAdicionales);
  // Lo comprado para el evento cuenta a su precio real; el resto, al costo del catálogo.
  const cc = input.costoAlimentosCompras;
  const ajusteCompras = cc && cc.insumosConCompra > 0 ? (Number(cc.real) || 0) - (Number(cc.teorico) || 0) : 0;
  const alimentos = alimentosTeorico + ajusteCompras;

  const personalPagado = input.pagosPersonal.reduce(
    (s, p) => s + (Number(p.pago_calculado) || 0),
    0
  );
  const personalEstimado = personalPagado === 0 && lineas.personal > 0;
  const personal = personalEstimado ? lineas.personal : personalPagado;

  const manuales = input.costosManuales.reduce((s, c) => s + (Number(c.monto) || 0), 0);

  // Transporte: si alguien cargó un costo manual de transporte, ese manda (no se cuenta dos veces).
  const transporteManual = input.costosManuales.some((c) => c.categoria === "Transporte y fletes" && Number(c.monto) > 0);
  const ct = input.costoTransporte;
  const transporte = transporteManual ? 0 : Math.max(0, Number(ct?.costo) || 0);
  const transporteFuente: CostosEvento["transporteFuente"] = transporteManual ? "manual" : ct && transporte > 0 ? ct.fuente : "sin_datos";

  const mermas = Number(input.cocina?.mermas) || 0;
  const manoObraCocina = Number(input.cocina?.manoObra) || 0;
  const cif = (alimentos + manoObraCocina) * (Math.max(Number(input.cifPct) || 0, 0) / 100);

  const subtotal = alimentos + manoObraCocina + cif + mermas + personal + transporte + manuales;
  const pct = Math.min(Math.max(input.imprevistoPct || 0, 0), 100);
  const imprevistos = subtotal * (pct / 100);

  const costos: CostosEvento = {
    alimentos,
    alimentosTeorico,
    ajusteCompras,
    personal,
    personalEstimado,
    transporte,
    transporteFuente,
    manuales,
    mermas,
    manoObraCocina,
    cif,
    alimentosConCompras: !!cc && cc.insumosConCompra > 0,
    imprevistos,
    total: subtotal + imprevistos,
  };

  const utilidad = ingresos.total - costos.total;
  const margen = ingresos.total > 0 ? (utilidad / ingresos.total) * 100 : null;

  const costoAlimentosIncompleto = input.platos.length > 0 && alimentosTeorico === 0;
  const ingresoSinCotizacion = !usaCotizado && sumaLineas > 0;

  // Costos que faltan por cargar. Los costos solo pueden subir cuando lleguen,
  // así que un margen rojo ya es rojo; uno verde o amarillo todavía no se sabe.
  const costosFaltantes: string[] = [];
  if (costoAlimentosIncompleto) costosFaltantes.push("Alimentos (los ingredientes no tienen costo)");
  if (personalEstimado && !(input.personalSinLiquidar ?? 0))
    costosFaltantes.push("Personal (nadie asignado todavía)");
  else if ((input.personalSinLiquidar ?? 0) > 0)
    costosFaltantes.push(`Personal (${input.personalSinLiquidar} sin pago calculado)`);
  const tieneManual = (categoria: string) =>
    input.costosManuales.some((c) => c.categoria === categoria && Number(c.monto) > 0);
  if (lineas.transporte > 0 && !tieneManual("Transporte y fletes") && transporte === 0)
    costosFaltantes.push("Transporte (cobrado, sin costo cargado)");
  if (lineas.menaje > 0 && !tieneManual("Alquiler de menaje"))
    costosFaltantes.push("Menaje (cobrado, sin costo de lavado, alquiler o reposición)");

  let semaforo: Rentabilidad["semaforo"];
  if (margen === null || costos.total === 0) {
    semaforo = "sin-datos";
  } else if (margen < UMBRAL_MARGEN_AMARILLO) {
    semaforo = "rojo";
  } else if (costosFaltantes.length > 0) {
    semaforo = "parcial";
  } else if (margen >= UMBRAL_MARGEN_VERDE) {
    semaforo = "verde";
  } else {
    semaforo = "amarillo";
  }

  return {
    ingresos,
    costos,
    utilidad,
    margen,
    costoAlimentosIncompleto,
    ingresoSinCotizacion,
    costosFaltantes,
    semaforo,
  };
}

/**
 * Lectura de un evento para gerencia: qué salió bien y qué salió mal, a partir de la rentabilidad
 * (`_fn_rentabilidad_evento`) y las señales operativas (`_fn_senales_evento`). Reglas puras, probadas
 * en `senalesEvento.test.ts`; los umbrales son los mismos que usa el tablero (margen bajo < 20 %).
 */
import { formatCOP } from "@/lib/formato";

export interface RentabilidadGerencia {
  ventas: number;
  costo: number;
  margen: number;
  margen_pct: number | null;
  alimentos_teorico: number;
  ajuste_compras: number;
  costos_faltantes: number;
  cotizado: number;
  no_despachado: number;
  consumos: number;
  menaje_cobrado: number;
  personal: number;
  personal_sin_liquidar: number;
  transporte: number;
  manuales: number;
  imprevisto: number;
  imprevisto_pct: number;
  /** Recorrido #111 · el personal va con lo cotizado porque nadie tiene pago calculado. */
  personal_estimado?: boolean;
  /** QA3 · cocina del evento: mermas, mano de obra medida y costos indirectos (CIF). */
  mermas?: number;
  mano_obra_cocina?: number;
  cif?: number;
  cif_pct?: number;
}

export interface SenalesEvento {
  alimentos_teorico: number;
  alimentos_real: number;
  insumos: number;
  insumos_con_compra: number;
  urgencias: number;
  urgencias_monto: number;
  envios_urgentes: number;
  envios_error_despacho: number;
  horas_extra_cobradas: number;
  horas_extra_pagadas: number;
  ausentes: number;
  menaje_perdido_valor: number;
  menaje_cobrado: number;
  cambios_tardios: number;
  entregas: number;
  entregas_tarde: number;
  mermas: number;
  facturado: number;
  cobrado: number;
  saldo: number;
  /** Lo vendido que falta cobrar: cuotas vigentes sin pagar o saldo de facturas, el mayor. */
  por_cobrar: number;
  mora_max: number;
}

export type Tono = "bien" | "mal" | "ojo";
export interface Senal {
  tono: Tono;
  texto: string;
}

export const MARGEN_BAJO = 20;
export const MARGEN_BUENO = 30;
/** Diferencia de alimentos (real vs. receta) que ya es noticia. */
export const DESVIO_ALIMENTOS = 0.05;

const n = (v: unknown) => Number(v) || 0;

/** 88,2 % (coma decimal, como el resto de la app). */
export const pctTexto = (v: number | null | undefined) =>
  v == null ? "—" : `${Number(v).toLocaleString("es-CO", { maximumFractionDigits: 1 })} %`;

/** Desvío de alimentos: (real − receta) / receta, solo si hubo compras cargadas al evento. */
export function desvioAlimentos(s: Pick<SenalesEvento, "alimentos_teorico" | "alimentos_real" | "insumos_con_compra">): number | null {
  if (n(s.insumos_con_compra) === 0 || n(s.alimentos_teorico) <= 0) return null;
  return (n(s.alimentos_real) - n(s.alimentos_teorico)) / n(s.alimentos_teorico);
}

export function leerSenales(r: RentabilidadGerencia, s: SenalesEvento): Senal[] {
  const out: Senal[] = [];
  const pct = r.margen_pct == null ? null : n(r.margen_pct);

  if (r.personal_estimado) {
    out.push({ tono: "ojo", texto: `El personal va estimado con lo cotizado (${formatCOP(r.personal)}) hasta que se liquide.` });
  }
  if (n(r.costos_faltantes) > 0) {
    out.push({ tono: "ojo", texto: `${n(r.costos_faltantes) === 1 ? "Falta 1 costo" : `Faltan ${n(r.costos_faltantes)} costos`} por registrar: el margen real es menor al que se ve.` });
  }
  if (pct != null) {
    if (pct < MARGEN_BAJO) out.push({ tono: "mal", texto: `Margen de ${pctTexto(pct)}, por debajo del ${MARGEN_BAJO} %.` });
    // Con costos por registrar el margen está inflado: no se celebra.
    else if (pct >= MARGEN_BUENO && n(r.costos_faltantes) === 0) out.push({ tono: "bien", texto: `Margen de ${pctTexto(pct)}.` });
  }

  const d = desvioAlimentos(s);
  if (d != null) {
    const dif = n(s.alimentos_real) - n(s.alimentos_teorico);
    if (d > DESVIO_ALIMENTOS) out.push({ tono: "mal", texto: `Los alimentos costaron ${formatCOP(dif)} más que la receta (+${Math.round(d * 100)} %).` });
    else if (d < -DESVIO_ALIMENTOS) out.push({ tono: "bien", texto: `Los alimentos costaron ${formatCOP(-dif)} menos que la receta (${Math.round(d * 100)} %).` });
    else out.push({ tono: "bien", texto: "Los alimentos costaron lo que decía la receta." });
  }

  if (n(s.urgencias) > 0) {
    out.push({ tono: "mal", texto: `${n(s.urgencias)} ${n(s.urgencias) === 1 ? "compra" : "compras"} de urgencia por ${formatCOP(s.urgencias_monto)}.` });
  }
  // Recorrido #112 · solo el error de despacho "salió mal"; lo que pidió o cambió el cliente es para tener en cuenta.
  if (n(s.envios_urgentes) > 0) {
    const err = n(s.envios_error_despacho);
    const otros = n(s.envios_urgentes) - err;
    if (err > 0) out.push({ tono: "mal", texto: `${err} ${err === 1 ? "envío urgente" : "envíos urgentes"} al evento por error de despacho.` });
    if (otros > 0) out.push({ tono: "ojo", texto: `${otros} ${otros === 1 ? "envío urgente" : "envíos urgentes"} al evento por pedido o cambio del cliente.` });
  }
  if (n(s.entregas) > 0) {
    if (n(s.entregas_tarde) > 0) out.push({ tono: "mal", texto: `${n(s.entregas_tarde)} de ${n(s.entregas)} entregas llegaron tarde.` });
    else out.push({ tono: "bien", texto: n(s.entregas) === 1 ? "La entrega llegó a tiempo." : `Las ${n(s.entregas)} entregas llegaron a tiempo.` });
  }
  if (n(s.ausentes) > 0) out.push({ tono: "mal", texto: `${n(s.ausentes)} ${n(s.ausentes) === 1 ? "persona no llegó" : "personas no llegaron"} al turno.` });

  const extraPag = n(s.horas_extra_pagadas);
  const extraCob = n(s.horas_extra_cobradas);
  if (extraPag > 0 && extraCob < extraPag) {
    out.push({ tono: "mal", texto: `Se pagaron ${formatCOP(extraPag)} en horas extra y se le cobraron ${formatCOP(extraCob)} al cliente.` });
  } else if (extraPag > 0) {
    out.push({ tono: "bien", texto: "Las horas extra se le cobraron al cliente." });
  }

  const perdido = n(s.menaje_perdido_valor);
  if (perdido > 0) {
    const cobrado = n(s.menaje_cobrado);
    if (cobrado >= perdido) out.push({ tono: "bien", texto: `El menaje roto o perdido (${formatCOP(perdido)}) se le cobró al cliente.` });
    else out.push({ tono: "mal", texto: `Menaje roto o perdido por ${formatCOP(perdido)}; se recuperaron ${formatCOP(cobrado)}.` });
  }
  if (n(s.mermas) > 0) out.push({ tono: "mal", texto: `Mermas de cocina por ${formatCOP(s.mermas)}.` });
  if (n(s.cambios_tardios) > 0) {
    out.push({ tono: "ojo", texto: `${n(s.cambios_tardios)} ${n(s.cambios_tardios) === 1 ? "cambio pedido" : "cambios pedidos"} después de congelar el evento.` });
  }

  if (n(s.facturado) > 0) {
    if (n(s.saldo) <= 0.5) out.push({ tono: "bien", texto: "Facturado y cobrado completo." });
    else if (n(s.mora_max) > 0) out.push({ tono: "mal", texto: `Debe ${formatCOP(s.saldo)} con ${n(s.mora_max)} días de mora.` });
    else out.push({ tono: "ojo", texto: `Falta cobrar ${formatCOP(s.saldo)} (aún no vence).` });
  }
  return out;
}

/** Cuántas buenas y malas, para la lista de eventos. */
export function conteoSenales(senales: Senal[]) {
  return { bien: senales.filter((x) => x.tono === "bien").length, mal: senales.filter((x) => x.tono === "mal").length, ojo: senales.filter((x) => x.tono === "ojo").length };
}

/** Partes del costo, en el orden en que se muestran (las mismas de la rentabilidad). */
/** QA4 #24 · lo de cocina va dentro de alimentos (mismo color) y se detalla debajo. */
export function partesCosto(r: RentabilidadGerencia) {
  const sub = [
    { label: "Mermas", monto: n(r.mermas) },
    { label: "Mano de obra de cocina (medida)", monto: n(r.mano_obra_cocina) },
    { label: `Indirectos de cocina${r.cif_pct ? ` (${r.cif_pct} %)` : ""}`, monto: n(r.cif) },
  ].filter((x) => x.monto !== 0);
  const comida = n(r.alimentos_teorico) + n(r.ajuste_compras);
  return [
    { clave: "alimentos", label: sub.length ? "Alimentos y cocina" : "Alimentos", monto: comida + sub.reduce((a, x) => a + x.monto, 0), sub: sub.length ? [{ label: "Insumos", monto: comida }, ...sub] : [] },
    { clave: "personal", label: "Personal", monto: n(r.personal), sub: [] },
    { clave: "transporte", label: "Transporte", monto: n(r.transporte), sub: [] },
    { clave: "otros", label: "Otros costos e imprevisto", monto: n(r.manuales) + n(r.imprevisto), sub: [] },
  ];
}

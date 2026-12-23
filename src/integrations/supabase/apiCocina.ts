import type { SupabaseClient } from "@supabase/supabase-js";
import { rpc } from "./rpc";
import { supabase } from "@/integrations/supabase/client";

export interface PlatoProduccion {
  /** ID en evento_requerimiento_platos (único por (evento, plato)) */
  req_id: string;
  plato_id: string;
  nombre: string;
  cantidad: number;
  tiempo_preparacion: string | null;
  temperatura_coccion: string | null;
  porciones_receta: number | null;
  notas: string | null;
}

export interface EventoProduccion {
  id: string;
  nombre_evento: string;
  ubicacion: string;
  fecha_evento: string; // "YYYY-MM-DD"
  descripcion: string | null;
  /** QA4 #7 · un tentativo sale en la lista pero no entra al plan de producción. */
  estado: string;
  platos: PlatoProduccion[];
}

export interface IngredienteEscalado {
  ingrediente_id: string;
  nombre: string;
  unidad: string;
  cantidad_total: number;
  /** F2.3.8 · marca o proveedor de referencia del recetario oficial. */
  proveedor_referencia: string | null;
}

export interface RecetaEscalada {
  plato_id: string;
  nombre: string;
  cantidad_pedida: number;
  porciones_receta: number | null;
  tiempo_preparacion: string | null;
  temperatura_coccion: string | null;
  rendimiento: string | null;
  notas: string | null;
  /** F2.3.8 · procedimiento del recetario oficial. */
  procedimiento: string | null;
  ingredientes: IngredienteEscalado[];
  /** F2.3.1 · sub-recetas a preparar para este plato, ya escaladas. */
  subrecetas: Array<{ subreceta_id: string; nombre: string; cantidad_total: number; unidad: string }>;
}

/**
 * Devuelve los eventos en el rango [fechaInicio, fechaFin] (ambas inclusive)
 * con el snapshot de platos a preparar para cada uno. Sin filtro de estado:
 * un evento existe en `eventos` solo después de aceptar la versión definitiva,
 * así que todo lo que cae en el rango es producción confirmada.
 *
 * Para vista de "día" pasar misma fecha en ambos parámetros.
 */
export async function getProduccionPorRango(
  fechaInicio: string,
  fechaFin: string
): Promise<EventoProduccion[]> {
  const { data: eventos, error: eErr } = await supabase
    .from("eventos")
    .select("id, nombre_evento, ubicacion, fecha_evento, descripcion, estado")
    .neq("estado", "cancelado") // F0.5.8
    .gte("fecha_evento", fechaInicio)
    .lte("fecha_evento", fechaFin)
    .order("fecha_evento", { ascending: true });

  if (eErr) throw eErr;
  if (!eventos || eventos.length === 0) return [];

  const eventoIds = eventos.map((e) => e.id);

  const { data: reqPlatos, error: pErr } = await supabase
    .from("evento_requerimiento_platos")
    .select(
      "id, evento_id, plato_id, cantidad, nombre, platos_catalogo(nombre, tiempo_preparacion, temperatura_coccion, porciones_receta, notas)"
    )
    .in("evento_id", eventoIds);

  if (pErr) throw pErr;

  type ReqRow = {
    id: string;
    evento_id: string;
    plato_id: string;
    cantidad: number;
    nombre: string | null;
    platos_catalogo?: {
      nombre: string;
      tiempo_preparacion: string | null;
      temperatura_coccion: string | null;
      porciones_receta: number | null;
      notas: string | null;
    } | null;
  };

  const platosByEvento = new Map<string, PlatoProduccion[]>();
  for (const row of (reqPlatos ?? []) as ReqRow[]) {
    const arr = platosByEvento.get(row.evento_id) ?? [];
    arr.push({
      req_id: row.id,
      plato_id: row.plato_id,
      nombre: row.nombre ?? row.platos_catalogo?.nombre ?? "Plato sin nombre",
      cantidad: Number(row.cantidad),
      tiempo_preparacion: row.platos_catalogo?.tiempo_preparacion ?? null,
      temperatura_coccion: row.platos_catalogo?.temperatura_coccion ?? null,
      porciones_receta: row.platos_catalogo?.porciones_receta ?? null,
      notas: row.platos_catalogo?.notas ?? null,
    });
    platosByEvento.set(row.evento_id, arr);
  }

  return eventos.map((e) => ({
    id: e.id,
    nombre_evento: e.nombre_evento,
    ubicacion: e.ubicacion,
    fecha_evento: e.fecha_evento,
    descripcion: e.descripcion,
    estado: e.estado as string,
    platos: (platosByEvento.get(e.id) ?? []).sort((a, b) =>
      a.nombre.localeCompare(b.nombre, "es")
    ),
  }));
}

/**
 * Devuelve la receta de un plato escalada a la cantidad pedida (cantidad de porciones a producir).
 * Misma lógica de escalado que fn_necesidades_evento (solicitudes de compra, F2.2.2):
 *   cantidadPorPorcion = ingrediente.cantidad / porciones_receta
 *   total = cantidadPorPorcion * cantidad_pedida
 * Si porciones_receta es null/0, asume 1.
 */
export async function getRecetaEscalada(
  platoId: string,
  cantidadPedida: number,
  /** Cuánto sale de una receta completa, si no son sus porciones (una preparación en g o ml). */
  base?: number | null
): Promise<RecetaEscalada> {
  const [{ data: plato, error: plErr }, { data: ingredientes, error: ingErr }] = await Promise.all([
    supabase
      .from("platos_catalogo")
      .select("*")
      .eq("id", platoId)
      .single(),
    supabase
      .from("plato_ingredientes")
      .select("*, ingredientes_catalogo(id, nombre, unidad)")
      .eq("plato_id", platoId),
  ]);

  if (plErr) throw plErr;
  if (ingErr) throw ingErr;
  if (!plato) throw new Error("Plato no encontrado");

  const porciones = base && base > 0 ? base : plato.porciones_receta && plato.porciones_receta > 0 ? plato.porciones_receta : 1;
  const factor = cantidadPedida / porciones;

  type IngRow = {
    ingrediente_id: string;
    cantidad: number;
    proveedor_referencia?: string | null;
    ingredientes_catalogo?: { id: string; nombre: string; unidad: string } | null;
  };

  const escalados: IngredienteEscalado[] = ((ingredientes ?? []) as IngRow[])
    .map((row) => {
      const ing = row.ingredientes_catalogo;
      if (!ing) return null;
      return {
        ingrediente_id: ing.id,
        nombre: ing.nombre,
        unidad: ing.unidad,
        cantidad_total: Math.round(Number(row.cantidad) * factor * 100) / 100,
        proveedor_referencia: row.proveedor_referencia ?? null,
      };
    })
    .filter((x): x is IngredienteEscalado => x !== null)
    .sort((a, b) => a.nombre.localeCompare(b.nombre, "es"));

  const subs = ((await rpc<Array<{ plato_id: string; subreceta_id: string; cantidad: number; nombre: string; rendimiento_unidad: string | null }>>("fn_listar_plato_subrecetas")) ?? [])
    .filter((s) => s.plato_id === platoId)
    .map((s) => ({
      subreceta_id: s.subreceta_id,
      nombre: s.nombre,
      cantidad_total: Math.round(Number(s.cantidad) * factor * 100) / 100,
      unidad: s.rendimiento_unidad ?? "porciones",
    }))
    .sort((a, b) => a.nombre.localeCompare(b.nombre, "es"));

  return {
    subrecetas: subs,
    plato_id: plato.id,
    nombre: plato.nombre,
    cantidad_pedida: cantidadPedida,
    porciones_receta: plato.porciones_receta,
    tiempo_preparacion: plato.tiempo_preparacion,
    temperatura_coccion: plato.temperatura_coccion,
    rendimiento: plato.rendimiento,
    notas: plato.notas,
    procedimiento: (plato as { procedimiento?: string | null }).procedimiento ?? null,
    ingredientes: escalados,
  };
}

/** F2.3.3 · plan de producción por día de producción (recetas y sub-recetas). */
export interface LineaPlan {
  fecha_produccion: string;
  tipo: "plato" | "subreceta" | "ambos";
  receta_id: string;
  nombre: string;
  cantidad: number;
  unidad: string;
  nivel: number;
  /**
   * Para qué se produce: un evento, una prueba de menú (origen "prueba") o la nevera (origen "stock", sin evento).
   * `fecha_auto` es el día que pone la regla; `movido` = el director de producción lo cambió de día.
   */
  eventos: {
    evento_id: string | null;
    evento: string;
    fecha: string;
    origen?: "evento" | "prueba" | "stock";
    origen_id?: string;
    fecha_auto?: string;
    movido?: boolean;
  }[];
  /** F2.3.4 · ya registrado ese día. */
  producido: number;
  /** Cuánto sale de una receta completa en esta unidad (porciones, o g/ml si es una preparación). */
  base: number;
  /** Si es una preparación que se guarda: cuánto hay en nevera. */
  en_nevera: number | null;
  /** Cronómetro corriendo. */
  iniciado_at: string | null;
  personas: number | null;
  /** Recorrido R6 · cantidad que está en una tanda empezada y sin tachar. */
  en_curso: number;
  produccion_id: string | null;
  tanda_id: string | null;
}

/** Los eventos de verdad de una línea (sin pruebas de menú ni nevera), para ligar la producción. */
export const idsEvento = (l: Pick<LineaPlan, "eventos">) => l.eventos.map((e) => e.evento_id).filter((id): id is string => !!id);

/** Cronograma (pedido de JP, 22-dic): el director de producción mueve un renglón a otro día. */
export const moverProduccion = (l: Pick<LineaPlan, "receta_id" | "unidad" | "fecha_produccion" | "eventos">, fechaNueva: string) =>
  rpc("fn_mover_produccion", {
    p_receta: l.receta_id,
    p_unidad: l.unidad,
    p_fecha_actual: l.fecha_produccion,
    p_origenes: l.eventos.map((e) => ({ origen: e.origen ?? "evento", origen_id: e.origen_id ?? e.evento_id })),
    p_fecha_nueva: fechaNueva,
  });

/** Producción para nevera: una preparación o plato en un día, sin evento. */
export const agregarProduccionManual = (recetaId: string, cantidad: number, fecha: string, notas?: string) =>
  rpc<string>("fn_agregar_produccion_manual", { p_receta: recetaId, p_cantidad: cantidad, p_fecha: fecha, p_notas: notas ?? null });

export const quitarProduccionManual = (id: string) => rpc("fn_quitar_produccion_manual", { p_id: id });

export const planProduccion = (desde: string, hasta: string) =>
  rpc<LineaPlan[]>("fn_plan_produccion", { p_desde: desde, p_hasta: hasta }).then((d) =>
    (d ?? []).map((l) => ({
      ...l,
      cantidad: Number(l.cantidad),
      producido: Number(l.producido ?? 0),
      base: Number(l.base ?? 1) || 1,
      en_nevera: l.en_nevera == null ? null : Number(l.en_nevera),
      en_curso: Number(l.en_curso ?? 0),
      eventos: l.eventos ?? [],
    }))
  );

/**
 * Recorrido R6 · tandas: varios platos que se preparan juntos. El inventario sale al empezar con lo de la receta;
 * al terminar se tacha cada plato con lo que rindió.
 */
export interface PlatoTanda {
  produccion_id: string;
  receta_id: string;
  nombre: string;
  cantidad: number;
  producida: number;
  unidad: string;
  terminada: boolean;
  fecha: string;
  repeticiones: number;
  sin_stock: boolean;
}
export interface TandaEnCurso {
  id: string;
  personas: number;
  iniciada_at: string;
  platos: PlatoTanda[];
}
export const tandasEnCurso = () =>
  rpc<TandaEnCurso[]>("fn_tandas_en_curso").then((d) =>
    (d ?? []).map((t) => ({
      ...t,
      platos: (t.platos ?? []).map((p) => ({ ...p, cantidad: Number(p.cantidad), producida: Number(p.producida), repeticiones: Number(p.repeticiones) })),
    }))
  );
export interface ItemTanda {
  receta_id: string;
  fecha: string;
  unidad: string;
  cantidad: number;
  eventos: string[];
  insumos: { ingrediente_id: string; cantidad: number }[];
}
export const empezarTanda = (items: ItemTanda[], personas: number) => rpc<string>("fn_empezar_tanda", { p_items: items, p_personas: personas });
/** QA3 #7 · `pesado` = alguien pesó o contó lo que salió; solo eso enseña el rinde. */
export interface ResultadoTerminar {
  preparacion: string | null;
  unidad: string;
  rinde_antes: number | null;
  rinde_nuevo: number | null;
  /** El rinde cambió más de 20 %: no se aplicó solo, producción decide con `aplicarRinde`. */
  pendiente: boolean;
}
export const terminarProduccion = (id: string, producida: number, merma: number, notas: string, pesado: boolean) =>
  rpc<ResultadoTerminar>("fn_terminar_produccion", { p_id: id, p_producida: producida, p_merma: merma, p_notas: notas, p_pesado: pesado });
export const aplicarRinde = (produccionId: string) => rpc<number>("fn_aplicar_rinde", { p_produccion: produccionId });
export const repetirProduccion = (id: string, fraccion: number, motivo: string, notas: string) =>
  rpc<string>("fn_repetir_produccion", { p_id: id, p_fraccion: fraccion, p_motivo: motivo, p_notas: notas });
export const deshacerProduccion = (id: string) => rpc<null>("fn_eliminar_produccion", { p_id: id });

/** Cronómetro de una tanda: los minutos salen medidos, nunca supuestos. */
export const iniciarProduccion = (l: Pick<LineaPlan, "receta_id" | "fecha_produccion" | "unidad">, personas: number) =>
  rpc<string>("fn_iniciar_produccion", { p_receta: l.receta_id, p_fecha: l.fecha_produccion, p_unidad: l.unidad, p_personas: personas });

export const cancelarCronometro = (l: Pick<LineaPlan, "receta_id" | "fecha_produccion" | "unidad">) =>
  rpc<null>("fn_cancelar_cronometro", { p_receta: l.receta_id, p_fecha: l.fecha_produccion, p_unidad: l.unidad });

/** Minutos desde que arrancó el cronómetro. */
export const minutosDesde = (iso: string, ahora = Date.now()) => Math.max(1, Math.round((ahora - new Date(iso).getTime()) / 60000));

/** F2.3.4 · registrar una tanda de producción. */
export const registrarProduccion = (a: {
  recetaId: string;
  fecha: string;
  planeada: number;
  producida: number;
  unidad: string;
  merma: number;
  minutos: number | null;
  personas?: number | null;
  insumos: { ingrediente_id: string; cantidad_teorica: number; cantidad_usada: number }[];
  eventos: string[];
  notas: string;
}) =>
  rpc<string>("fn_registrar_produccion", {
    p_receta_id: a.recetaId,
    p_fecha: a.fecha,
    p_cantidad_planeada: a.planeada,
    p_cantidad_producida: a.producida,
    p_unidad: a.unidad,
    p_merma: a.merma,
    p_minutos: a.minutos,
    p_insumos: a.insumos,
    p_eventos: a.eventos,
    p_notas: a.notas,
    p_personas: a.personas ?? null,
  });

/** F2.3.5 · rendimiento y merma aprendidos de las producciones. */
export interface RendimientoReceta {
  producciones: number;
  rendimiento_pct: number | null;
  merma_pct: number | null;
  minutos_prom: number | null;
  ultima: string | null;
  porciones_aprendidas: boolean;
  consumo_sin_stock: number;
  /** Tandas con cronómetro y minutos de mano de obra (minutos × personas) por porción. */
  tandas_cronometradas: number;
  minutos_mo_por_unidad: number | null;
  /** QA4 #13 · el rinde y la merma salen solo de estas (las de "Lo pesé"). */
  pesadas: number;
}

export const rendimientoReceta = (recetaId: string) =>
  rpc<RendimientoReceta[]>("fn_rendimiento_receta", { p_receta_id: recetaId }).then((d) => {
    const r = d?.[0];
    if (!r) return null;
    const n = (v: unknown) => (v == null ? null : Number(v));
    return {
      ...r,
      producciones: Number(r.producciones),
      rendimiento_pct: n(r.rendimiento_pct),
      merma_pct: n(r.merma_pct),
      minutos_prom: n(r.minutos_prom),
      consumo_sin_stock: Number(r.consumo_sin_stock ?? 0),
      tandas_cronometradas: Number(r.tandas_cronometradas ?? 0),
      minutos_mo_por_unidad: n(r.minutos_mo_por_unidad),
      pesadas: Number(r.pesadas ?? 0),
    } as RendimientoReceta;
  });

/* ── Mermas y consumo interno (almuerzos del equipo) ─────────────────────── */

export const MOTIVOS_MERMA = [
  ["vencido", "Vencido"],
  ["danado", "Dañado"],
  ["quemado", "Se quemó"],
  ["se_cayo", "Se cayó"],
  ["sobrante_evento", "Sobró del evento"],
  ["otro", "Otro"],
] as const;
export type MotivoMerma = (typeof MOTIVOS_MERMA)[number][0];
export const motivoMermaTxt = (m: string) => (m === "produccion" ? "Merma al producir" : MOTIVOS_MERMA.find(([k]) => k === m)?.[1] ?? m);

/** Algo de cocina: un insumo (o preparación) o un plato del recetario. */
export interface ItemCocina {
  tipo: "insumo" | "plato";
  id: string;
  nombre: string;
  unidad: string;
  /** Si el insumo es una preparación de cocina: el plato-receta que la produce. */
  receta_id?: string | null;
}

export async function buscarItemsCocina(): Promise<ItemCocina[]> {
  const [ins, pla] = await Promise.all([
    (supabase as unknown as SupabaseClient).from("ingredientes_catalogo").select("id, nombre, unidad, receta_id").order("nombre"),
    supabase.from("platos_catalogo").select("id, nombre").order("nombre"),
  ]);
  if (ins.error) throw ins.error;
  if (pla.error) throw pla.error;
  const insumos = (ins.data ?? []) as Array<{ id: string; nombre: string; unidad: string; receta_id: string | null }>;
  // QA4 #16 · una preparación (salsa, aderezo) sale una sola vez: como insumo con stock, no también como plato.
  const preparaciones = new Set(insumos.map((i) => i.receta_id).filter(Boolean));
  return [
    ...(pla.data ?? []).filter((p) => !preparaciones.has(p.id)).map((p) => ({ tipo: "plato" as const, id: p.id, nombre: p.nombre, unidad: "porciones" })),
    ...insumos.map((i) => ({ tipo: "insumo" as const, id: i.id, nombre: i.nombre, unidad: i.unidad, receta_id: i.receta_id })),
  ];
}

/** QA2 #31 · eventos de tres días atrás a tres adelante, para ligar una merma. */
export async function eventosCercanosMerma(): Promise<Array<{ id: string; nombre: string; fecha: string }>> {
  const hoy = new Date();
  const iso = (d: Date) => new Date(d.getTime() - 5 * 3600_000).toISOString().slice(0, 10);
  const { data, error } = await supabase
    .from("eventos")
    .select("id, nombre_evento, fecha_evento")
    .neq("estado", "cancelado")
    .gte("fecha_evento", iso(new Date(hoy.getTime() - 3 * 86400_000)))
    .lte("fecha_evento", iso(new Date(hoy.getTime() + 3 * 86400_000)))
    .order("fecha_evento", { ascending: true });
  if (error) throw error;
  return (data ?? []).map((e) => ({ id: e.id as string, nombre: e.nombre_evento as string, fecha: e.fecha_evento as string }));
}

export const registrarMerma = (a: { item: ItemCocina; cantidad: number; motivo: MotivoMerma; notas?: string; eventoId?: string | null }) =>
  rpc<string>("fn_registrar_merma", {
    p_ingrediente: a.item.tipo === "insumo" ? a.item.id : null,
    p_receta: a.item.tipo === "plato" ? a.item.id : null,
    p_cantidad: a.cantidad,
    p_motivo: a.motivo,
    p_notas: a.notas ?? null,
    p_evento: a.eventoId ?? null,
  });

export const registrarConsumoInterno = (a: { personalId: string | null; persona: string; item: ItemCocina; cantidad: number; notas?: string }) =>
  rpc<string>("fn_registrar_consumo_interno", {
    p_personal: a.personalId,
    p_persona: a.persona,
    p_receta: a.item.tipo === "plato" ? a.item.id : null,
    p_ingrediente: a.item.tipo === "insumo" ? a.item.id : null,
    p_cantidad: a.cantidad,
    p_notas: a.notas ?? null,
  });

export interface RegistroCocina {
  tipo: "merma" | "consumo";
  id: string;
  fecha: string;
  created_at: string;
  que: string;
  cantidad: number;
  unidad: string;
  costo: number;
  detalle: string | null;
  persona: string | null;
  estado: "por_descontar" | "descontado" | null;
  sin_stock: boolean;
  /** QA3 #21 #22 */
  evento: string | null;
  notas: string | null;
  quien: string | null;
  puede_borrar: boolean;
}

export const registrosCocina = (desde: string, hasta: string) =>
  rpc<RegistroCocina[]>("fn_registros_cocina", { p_desde: desde, p_hasta: hasta }).then((d) =>
    (d ?? []).map((r) => ({ ...r, cantidad: Number(r.cantidad), costo: Number(r.costo) }))
  );

export const eliminarRegistroCocina = (tipo: RegistroCocina["tipo"], id: string) =>
  rpc<null>("fn_eliminar_registro_cocina", { p_tipo: tipo, p_id: id });

export interface ConsumoPersona {
  persona: string;
  personal_id: string | null;
  consumos: number;
  costo: number;
  por_descontar: number;
}

export const consumosPorPersona = (desde: string, hasta: string) =>
  rpc<ConsumoPersona[]>("fn_consumos_por_persona", { p_desde: desde, p_hasta: hasta }).then((d) =>
    (d ?? []).map((r) => ({ ...r, consumos: Number(r.consumos), costo: Number(r.costo), por_descontar: Number(r.por_descontar) }))
  );

export const marcarConsumosDescontados = (persona: string, desde: string, hasta: string) =>
  rpc<number>("fn_marcar_consumos_descontados", { p_persona: persona, p_desde: desde, p_hasta: hasta });

/** QA3 #9 · cocina no lee la tabla personal: solo id y nombre, primero quien trabaja hoy. */
export const personalParaConsumo = () =>
  rpc<{ id: string; nombre: string; hoy: boolean }[]>("fn_personal_para_consumo").then((d) => d ?? []);

/** QA3 #20 · lo producido en un rango. */
export interface Producido {
  id: string;
  receta_id: string;
  nombre: string;
  cantidad: number;
  unidad: string;
  merma: number | null;
  pesado: boolean;
  terminada_at: string;
  quien: string | null;
  eventos: string | null;
}
export const producido = (desde: string, hasta: string) =>
  rpc<Producido[]>("fn_producido", { p_desde: desde, p_hasta: hasta }).then((d) =>
    (d ?? []).map((r) => ({ ...r, cantidad: Number(r.cantidad), merma: r.merma == null ? null : Number(r.merma) }))
  );

/** Tanda olvidada · mediana de minutos de las tandas pasadas de cada receta. */
export const minutosTipicos = (recetas: string[]) =>
  rpc<{ receta_id: string; minutos: number }[]>("fn_minutos_tipicos", { p_recetas: recetas }).then(
    (d) => new Map((d ?? []).map((r) => [r.receta_id, Number(r.minutos)]))
  );

/** QA3 #13 · dónde se hace cada plato de un evento: en la 10A, se termina en el evento o sale de bodega. */
export type LugarPlato = "cocina" | "evento" | "bodega";
export interface LugarPlatoEvento {
  plato_id: string;
  nombre: string;
  categoria: string | null;
  cantidad: number;
  lugar: LugarPlato;
  sugerido: LugarPlato;
  confirmado: boolean;
}
export const lugaresEvento = (eventoId: string) => rpc<LugarPlatoEvento[]>("fn_lugares_evento", { p_evento: eventoId });
export const marcarLugarPlato = (eventoId: string, platoId: string, lugar: LugarPlato) =>
  rpc("fn_marcar_lugar_plato", { p_evento: eventoId, p_plato: platoId, p_lugar: lugar });

/** QA3 #12 · lo que sale de la 10A para un evento. */
export type GrupoDespacho = "plato" | "preparacion" | "crudo" | "bodega";
export interface LineaDespacho {
  grupo: GrupoDespacho;
  item_id: string;
  nombre: string;
  cantidad: number;
  unidad: string;
  despachado: number;
  ultimo_at: string | null;
  quien: string | null;
  stock: number | null;
}
export const despachoEvento = (eventoId: string) =>
  rpc<LineaDespacho[]>("fn_despacho_evento", { p_evento: eventoId }).then((d) =>
    (d ?? []).map((x) => ({ ...x, cantidad: Number(x.cantidad), despachado: Number(x.despachado), stock: x.stock == null ? null : Number(x.stock) }))
  );
export const despachar = (eventoId: string, items: { grupo: GrupoDespacho; item_id: string; cantidad: number }[]) =>
  rpc<number>("fn_despachar", { p_evento: eventoId, p_items: items });
export const deshacerDespacho = (eventoId: string, grupo: GrupoDespacho, itemId: string) =>
  rpc("fn_deshacer_despacho", { p_evento: eventoId, p_grupo: grupo, p_item: itemId });

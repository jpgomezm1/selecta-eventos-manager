import { rpc } from "@/integrations/supabase/rpc";

/** Prueba de menú (2026-12-03). Contrato en supabase/migrations/20261203000300_prueba_de_menu.sql. */
export interface PlatoPrueba {
  id: string;
  plato_id: string;
  nombre: string;
  porciones: number;
  notas_sabor: string | null;
  notas_presentacion: string | null;
  ajuste: string | null;
}

export interface PruebaMenu {
  id: string;
  cotizacion_id: string;
  cotizacion: string;
  version_id: string;
  opcion: string | null;
  opcion_definitiva: boolean;
  evento_id: string | null;
  fecha: string;
  hora: string | null;
  lugar: string | null;
  personas: number;
  estado: "programada" | "realizada" | "cancelada";
  notas: string | null;
  avisos: string[];
  realizada_en: string | null;
  platos: PlatoPrueba[];
  compra: {
    id: string;
    estado: "pendiente" | "en_compra" | "atendida";
    fecha_requerida: string;
    items: { insumo: string; cantidad: number; unidad: string }[];
  } | null;
}

export const pruebasDeCotizacion = (cotizacionId: string) =>
  rpc<PruebaMenu[]>("fn_pruebas_menu", { p_cotizacion_id: cotizacionId });

export const pruebasEnRango = (desde: string, hasta: string) =>
  rpc<PruebaMenu[]>("fn_pruebas_menu", { p_desde: desde, p_hasta: hasta });

export interface DatosPrueba {
  fecha: string;
  hora: string | null;
  personas: number;
  lugar: string;
}

export const programarPrueba = (cotizacionId: string, versionId: string, d: DatosPrueba) =>
  rpc<string>("fn_programar_prueba_menu", {
    p_cotizacion_id: cotizacionId,
    p_version_id: versionId,
    p_fecha: d.fecha,
    p_hora: d.hora || null,
    p_personas: d.personas,
    p_lugar: d.lugar,
  });

export const actualizarPrueba = (id: string, d: DatosPrueba) =>
  rpc("fn_actualizar_prueba_menu", { p_id: id, p_fecha: d.fecha, p_hora: d.hora || null, p_personas: d.personas, p_lugar: d.lugar });

export const cancelarPrueba = (id: string) => rpc("fn_cancelar_prueba_menu", { p_id: id });

export const guardarApuntesPrueba = (
  id: string,
  notas: string,
  platos: Pick<PlatoPrueba, "id" | "notas_sabor" | "notas_presentacion" | "ajuste">[],
  realizada: boolean
) => rpc("fn_guardar_apuntes_prueba_menu", { p_id: id, p_notas: notas, p_platos: platos, p_realizada: realizada });

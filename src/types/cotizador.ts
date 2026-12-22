export interface IngredienteCatalogo {
    id: string;
    nombre: string;
    unidad: string;
    costo_por_unidad: number;
    proveedor: string | null;
    stock_actual?: number;
    created_at?: string | null;
  }

  export interface InventarioMovimiento {
    id: string;
    created_at: string;
    tipo: 'compra' | 'uso' | 'ajuste' | 'devolucion';
    fecha: string;
    estado: 'borrador' | 'confirmado' | 'cancelado';
    evento_id: string | null;
    proveedor: string | null;
    notas: string | null;
    factura_url?: string | null;
  }

  export interface InventarioMovItem {
    id: string;
    movimiento_id: string;
    ingrediente_id: string;
    cantidad: number;
    costo_unitario: number;
    ingrediente?: IngredienteCatalogo;
  }

  export interface PlatoIngrediente {
    id: string;
    plato_id: string;
    ingrediente_id: string;
    cantidad: number;
    ingrediente?: IngredienteCatalogo; // joined
    /** Porciones que rinde la receta del plato (joined). null = la receta es por 1 porción. */
    porciones_receta?: number | null;
  }

  export interface PlatoCatalogo {
    id: string;
    nombre: string;
    precio: number;
    categoria: string | null;
    tipo_menu: "Menu General" | "Armalo a tu Gusto";
    created_at?: string | null;
    porciones_receta?: number | null;
    tiempo_preparacion?: string | null;
    temperatura_coccion?: string | null;
    rendimiento?: string | null;
    notas?: string | null;
    margen_ganancia?: number | null;
    /**
     * true = el plato no lleva insumos y nunca los va a llevar (un vino, una
     * gaseosa). Distingue "ya lo respondieron" de "falta cargarlo": sin esto,
     * ambos casos son cero filas en plato_ingredientes. Lo marca el cliente
     * desde `/carga/:token`.
     */
    sin_insumos?: boolean;
    /** F2.3.1 · receta que se usa dentro de otros platos (salsa, fondo); no se vende sola. */
    es_subreceta?: boolean;
    /** Unidad del rendimiento (porciones_receta): "gr", "ml"… null = porciones. */
    rendimiento_unidad?: string | null;
    /** F2.3.2 · minutos de mano de obra por receta y empaque por porción. */
    minutos_mo_directa?: number | null;
    minutos_mo_indirecta?: number | null;
    costo_empaque?: number | null;
    /** F2.3.7 · se termina en el lugar del evento (lleva equipo de cocina de bodega). */
    termina_en_sitio?: boolean;
    /** F2.3.8 · procedimiento paso a paso (recetario oficial) y receta del Excel de origen. */
    procedimiento?: string | null;
    /** F2.3.9 · producto de reventa (vino, gaseosa): receta de un insumo, la botella. */
    es_reventa?: boolean;
    recetario_oficial?: string | null;
    /** Porciones estimadas (2026-12-05) que cocina debe confirmar; se apaga al escribirlas a mano. */
    porciones_estimadas?: boolean;
    /** Plato a pedido de comercial: receta armada con IA, falta que cocina la confirme. */
    receta_por_confirmar?: boolean;
    ingredientes?: PlatoIngrediente[];
  }
  
  export interface IngredienteProveedor {
    id: string;
    ingrediente_id: string;
    proveedor: string;
    presentacion_cantidad: number;
    presentacion_unidad: string;
    precio_presentacion: number;
    costo_por_unidad_base: number;
    es_principal: boolean;
    created_at?: string | null;
  }

  export interface TransporteTarifa {
    id: string;
    lugar: string;
    tarifa: number;
    tipo_evento: "Eventos Grandes" | "Eventos Pequeños" | "Selecta To Go" | "Eventos Noche";
    created_at?: string | null;
  }
  
  export type ModalidadCobroCotizador =
    | "por_hora"
    | "jornada_9h"
    | "jornada_10h"
    | "jornada_hasta_10h"
    | "jornada_nocturna"
    | "por_evento";

  export interface PersonalCosto {
    id: string;
    rol:
      | "Coordinador"
      | "Mesero"
      | "Chef"
      | "Bartender"
      | "Decorador"
      | "Técnico de Sonido"
      | "Fotógrafo"
      | "Otro";
    tarifa: number;
    modalidad_cobro: ModalidadCobroCotizador;
    created_at?: string | null;
  }
  
  export interface LugarCatalogo {
    id: string;
    nombre: string;
    direccion: string | null;
    ciudad: string | null;
    capacidad_estimada: number | null;
    precio_referencia: number;
    notas: string | null;
    activo: boolean;
    created_at?: string | null;
    /** Ubicación de Google guardada en el catálogo (si la tiene). */
    lat?: number | null;
    lng?: number | null;
    place_id?: string | null;
    direccion_normalizada?: string | null;
  }

  export type EstadoCotizacion = "Pendiente por Aprobación" | "Enviada" | "Cotización Aprobada" | "Rechazada";

  export interface LugarOption {
    id?: string;
    nombre: string;
    direccion?: string | null;
    ciudad?: string | null;
    capacidad_estimada?: number | null;
    precio_referencia?: number | null;
    notas?: string | null;
    es_seleccionado: boolean;
    orden?: number;
    /** F0.6 · coordenadas de Google (si se eligió en el autocompletar) */
    lat?: number | null;
    lng?: number | null;
    place_id?: string | null;
    direccion_normalizada?: string | null;
  }

  export interface Cotizacion {
    id: string;
    nombre_cotizacion: string;
    cliente_nombre: string | null;
    cliente_id?: string | null;
    numero_invitados: number;
    fecha_evento_estimada: string | null; // ISO
    ubicacion_evento?: string | null;
    comercial_encargado: string;
    total_cotizado: number;
    estado: EstadoCotizacion;
    contacto_telefono?: string | null;
    contacto_correo?: string | null;
    hora_inicio?: string | null;
    hora_fin?: string | null;
    hora_montaje_inicio?: string | null;
    hora_montaje_fin?: string | null;
    created_at?: string | null;
    updated_at?: string | null;
    motivo_rechazo?: string | null;
    notas_rechazo?: string | null;
    fecha_envio?: string | null;
    fecha_cierre?: string | null;
    cliente?: { nombre: string; empresa: string | null; telefono: string | null; correo: string | null; tipo?: string; cedula?: string | null } | null;
    contacto_id?: string | null;
    contacto?: { nombre: string; cargo: string | null; telefono: string | null; correo: string | null } | null;
    lugares?: LugarOption[];
  }

  /** Nueva: versión/opción */
  export interface CotizacionVersion {
    id: string;
    cotizacion_id: string;
    nombre_opcion: string; // "Opción A"
    version_index: number; // 1,2,3...
    /** Total calculado a partir de los items (suma natural). */
    total: number;
    /** Total manual asignado por admin. NULL = usar `total`. */
    total_override?: number | null;
    estado: EstadoCotizacion;
    is_definitiva: boolean;
    created_at?: string | null;
    updated_at?: string | null;
  }
  
  /** Items en estado local (UI) - por versión */
  export interface CotizacionPlatoLocal {
    plato_id: string;
    nombre: string;
    precio_unitario: number;
    cantidad: number;
  }
  
  export interface CotizacionTransporteLocal {
    /** Id de la tabla plana, o "calc:<tipo>" para un tramo calculado (F2.4.7). */
    transporte_id: string;
    lugar: string;
    tarifa_unitaria: number;
    cantidad: number;
    /** F2.4.7 · tramo calculado: tipo, cálculo (km, horas, peajes, margen, firma de las entradas), tarifa del sistema y motivo si se cambió. */
    tipo_tramo?: string | null;
    calculo?: Record<string, unknown> | null;
    tarifa_calculada?: number | null;
    motivo_ajuste?: string | null;
  }
  
  export interface PersonalAsignacion {
    personal_id: string;
    nombre_completo: string;
  }

  export interface CotizacionPersonalLocal {
    personal_costo_id: string;
    rol: string;
    tarifa_estimada_por_persona: number;
    cantidad: number;
    asignados?: PersonalAsignacion[];
    /** Modalidad del cargo en el catálogo; "por_hora" se cobra por horas. */
    modalidad_cobro?: string;
    /** Horas cobradas por persona (solo cargos por hora). null = tarifa fija. */
    horas?: number | null;
    /** true si las horas se editaron a mano y no deben seguir el horario. */
    horas_manual?: boolean;
    /** Recargo de ley de la línea (noche, domingo, festivo), por todas las personas. Lo calcula la base. */
    recargo?: number;
    recargo_detalle?: { tipo: string; horas: number; pct: number; valor: number }[];
  }
  
  export interface CotizacionMenajeLocal {
    menaje_id: string;
    nombre: string;
    precio_alquiler: number;
    cantidad: number;
  }

  /** Servicio de un tercero (carpa, planta, sonido…): costo, precio y proveedor. */
  export interface CotizacionTerceroLocal {
    descripcion: string;
    proveedor_id: string | null;
    cantidad: number;
    /** Lo que cobra el proveedor por unidad. No llega a la propuesta del cliente. */
    costo_unitario: number;
    precio_unitario: number;
  }

  export interface CotizacionItemsState {
    platos: CotizacionPlatoLocal[];
    transportes: CotizacionTransporteLocal[];
    personal: CotizacionPersonalLocal[];
    menaje: CotizacionMenajeLocal[];
    /** Servicios de terceros. Opcional: las opciones viejas no los traen. */
    terceros?: CotizacionTerceroLocal[];
    /** El menaje va incluido en el precio (sus líneas en $0) en vez de cobrarse aparte. */
    menaje_incluido?: boolean;
  }
  
  export type Alcance = "solo_alimentos" | "alimentos_personal" | "completo" | "con_lugar";

  export interface CotizacionInsert {
    nombre_cotizacion: string;
    /** F1.1.1 / F1.1.2 */
    tipo_evento?: string | null;
    alcance?: Alcance | null;
    lugar_pagado_por_cliente?: boolean;
    empresa_emisora_id?: string | null;
    modo_iva?: string | null;
    cliente_nombre: string | null;
    cliente_id?: string | null;
    contacto_id?: string | null;
    numero_invitados: number;
    fecha_evento_estimada: Date | null;
    ubicacion_evento?: string | null;
    comercial_encargado: string;
    total_cotizado: number;
    estado: EstadoCotizacion;
    contacto_telefono?: string | null;
    contacto_correo?: string | null;
    hora_inicio?: string | null;
    hora_fin?: string | null;
    hora_montaje_inicio?: string | null;
    hora_montaje_fin?: string | null;
  }
  
  /** Nueva: crear cotización con N versiones */
  export interface CotizacionVersionInsert {
    nombre_opcion: string;
    version_index: number;
    total: number;
    total_override?: number | null;
    estado: EstadoCotizacion;
    is_definitiva?: boolean;
    items: CotizacionItemsState;
  }
  
  export interface CotizacionWithVersionsDraft {
    cotizacion: CotizacionInsert;
    versiones: CotizacionVersionInsert[]; // al menos 1
    lugares?: LugarOption[];
  }
  
  /** Para UI del editor con opciones */
  export interface CotizacionEditorState {
    meta: {
      nombre_cotizacion: string;
      cliente_nombre: string | null;
      numero_invitados: number;
      fecha_evento_estimada: string | null;
      ubicacion_evento?: string | null;
      comercial_encargado: string;
    };
    versiones: Array<{
      id?: string; // vacío si aún no existe en DB
      nombre_opcion: string;
      version_index: number;
      items: CotizacionItemsState;
      totales: { platos: number; personal: number; transportes: number; total: number };
      is_definitiva?: boolean;
    }>;
  }

  export interface Evento {
    id: string;
    nombre_evento: string;
    ubicacion: string;
    fecha_evento: string; // ISO
    descripcion: string | null;
    estado_liquidacion: "pendiente" | "liquidado";
    cotizacion_version_id: string | null;
    comercial_encargado?: string | null; // Heredado de la cotización
    created_at?: string | null;
    updated_at?: string | null;
  }
  
  export interface EventoRequerimiento {
    platos: Array<{ plato_id: string; nombre: string; precio_unitario: number; cantidad: number; subtotal: number }>;
    transportes: Array<{ transporte_id: string; lugar: string; tarifa_unitaria: number; cantidad: number; subtotal: number }>;
    personal: Array<{ personal_costo_id: string; rol: string; tarifa_estimada_por_persona: number; cantidad: number; horas?: number | null; subtotal: number }>;
    menaje: Array<{ menaje_id: string; nombre: string; precio_alquiler: number; cantidad: number; subtotal: number }>;
    lugar: { nombre: string; direccion: string | null; ciudad: string | null; precio: number } | null;
    totalCotizacion: number;
  }

  /** Orden de compra */
  export interface OrdenCompra {
    id: string;
    evento_id: string;
    estado: 'borrador' | 'aprobada' | 'comprada' | 'cancelada';
    total_estimado: number;
    notas: string | null;
    created_at?: string;
    updated_at?: string;
  }

  export interface OrdenCompraItem {
    id: string;
    orden_id: string;
    ingrediente_id: string | null;
    nombre: string;
    unidad: string;
    cantidad_necesaria: number;
    cantidad_inventario: number;
    cantidad_comprar: number;
    costo_unitario: number;
    subtotal: number;
  }

  export const MOTIVOS_RECHAZO = [
    "Precio",
    "Competencia",
    "Cambio de fecha",
    "Cliente desistió",
    "Otro",
  ] as const;

  
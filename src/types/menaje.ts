export type TipoBodega = "menaje" | "mobiliario" | "decoracion" | "manteleria" | "equipo_cocina" | "equipo_electrico";

export const TIPOS_BODEGA: Array<{ value: TipoBodega; label: string }> = [
  { value: "menaje", label: "Menaje" },
  { value: "mobiliario", label: "Mobiliario" },
  { value: "decoracion", label: "Decoración" },
  { value: "manteleria", label: "Mantelería" },
  { value: "equipo_cocina", label: "Equipo de cocina" },
  { value: "equipo_electrico", label: "Equipo eléctrico" },
];

export type MenajeCatalogo = {
    id: string;
    created_at?: string;
    nombre: string;
    categoria: string;
    unidad: string;
    stock_total: number;
    /** Lo que se le cobra al cliente por usarlo en un evento. */
    precio_alquiler: number;
    /**
     * Lo que cuesta reponerlo. Es lo que se factura cuando algo se rompe o no
     * vuelve — distinto del alquiler, y sin esto el reporte de facturación
     * valoriza las pérdidas en cero.
     */
    costo_reposicion: number;
    activo: boolean;
    /** F1.3.1 · ficha de bodega */
    tipo_bodega?: TipoBodega;
    embalaje_nombre?: string | null;
    unidades_por_embalaje?: number | null;
    volumen_embalaje_m3?: number | null;
    /** Recorrido #15 · ficha puesta con un supuesto por categoría; se apaga al escribir la real. */
    embalaje_estimado?: boolean;
    peso_embalaje_kg?: number | null;
    ubicacion_bodega?: string | null;
    /** null = parámetro lavado_horas */
    dias_lavado?: number | null;
    /** Largo · ancho · alto, como lo midió bodega (texto libre). */
    medidas?: string | null;
    /** Piezas prestadas o fuera de bodega: no cuentan como disponibles. */
    fuera_bodega?: number;
    fuera_bodega_nota?: string | null;
    /** El inventario no trae un número confiable: hay que contarlo. */
    por_contar?: boolean;
  };
  
  export type MenajeDisponible = {
    id: string;
    nombre: string;
    categoria: string;
    unidad: string;
    stock_total: number;
    reservado: number;
    disponible: number;
  };
  
  export type MenajeReserva = {
    id: string;
    evento_id: string | null;
    fecha_inicio: string;
    fecha_fin: string;
    estado: "borrador" | "confirmado" | "devuelto" | "cancelado";
    notas?: string | null;
    /** B5: lo cotizado que no alcanzó a reservarse al confirmar el evento. */
    faltantes?: Array<{ menaje_id: string; nombre: string; requerido: number; reservado: number }> | null;
    created_at?: string;
    updated_at?: string;
  };
  
  export type MenajeReservaItem = {
    id: string;
    reserva_id: string;
    menaje_id: string;
    cantidad: number;
  };
  
  export type MenajeReservaFull = MenajeReserva & {
    items: Array<MenajeReservaItem & { menaje?: MenajeCatalogo }>;
  };
  
  export type MenajeMovimiento = {
    id: string;
    evento_id: string | null;
    reserva_id: string | null;
    tipo: "salida" | "ingreso";
    fecha: string; // YYYY-MM-DD
    estado: "borrador" | "confirmado" | "cancelado";
    notas?: string | null;
    created_at?: string;
    updated_at?: string;
  };
  
  export type MenajeMovimientoItem = {
    id: string;
    movimiento_id: string;
    menaje_id: string;
    cantidad: number;
    merma: number;
    nota?: string | null;
    menaje?: MenajeCatalogo;
  };
  
  export type MenajeReservaCal = {
    reserva_id: string;
    evento_id: string;
    nombre_evento: string;
    fecha_inicio: string;
    fecha_fin: string;
    estado: string;
    items: Array<{ menaje_id: string; cantidad: number }>;
  };

  export type OrdenMenajeItem = {
    menaje_id: string;
    nombre: string;
    unidad: string;
    cantidad_requerida: number;
    disponible: number;
    cantidad_reservar: number;
    precio_alquiler: number;
  };

  export type SalidaConEvento = {
    movimiento_id: string;
    evento_id: string;
    nombre_evento: string;
    fecha: string;
    reserva_id: string | null;
    items: Array<{ menaje_id: string; cantidad: number; nombre: string; unidad: string }>;
  };
  
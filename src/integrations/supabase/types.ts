export type Json =
  | string
  | number
  | boolean
  | null
  | { [key: string]: Json | undefined }
  | Json[]

export type Database = {
  // Allows to automatically instantiate createClient with right options
  // instead of createClient<Database, { PostgrestVersion: 'XX' }>(URL, KEY)
  __InternalSupabase: {
    PostgrestVersion: "12.2.3 (519615d)"
  }
  public: {
    Tables: {
      cliente_contactos: {
        Row: {
          cargo: string | null
          cliente_id: string
          correo: string | null
          created_at: string | null
          es_principal: boolean | null
          id: string
          nombre: string
          telefono: string | null
        }
        Insert: {
          cargo?: string | null
          cliente_id: string
          correo?: string | null
          created_at?: string | null
          es_principal?: boolean | null
          id?: string
          nombre: string
          telefono?: string | null
        }
        Update: {
          cargo?: string | null
          cliente_id?: string
          correo?: string | null
          created_at?: string | null
          es_principal?: boolean | null
          id?: string
          nombre?: string
          telefono?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "cliente_contactos_cliente_id_fkey"
            columns: ["cliente_id"]
            isOneToOne: false
            referencedRelation: "clientes"
            referencedColumns: ["id"]
          },
        ]
      }
      clientes: {
        Row: {
          lista_precio_id: string | null
          modo_iva: string | null
          control_despacho: string
          cupo_credito: number | null
          dias_limite_anticipo: number | null
          dias_limite_saldo: number | null
          modalidad_pago: string
          pct_anticipo: number | null
          plazo_credito: number | null
          cedula: string | null
          correo: string | null
          created_at: string | null
          empresa: string | null
          empresa_emisora_id: string | null
          id: string
          nit: string | null
          nombre: string
          notas: string | null
          telefono: string | null
          tipo: string
          updated_at: string | null
        }
        Insert: {
          lista_precio_id?: string | null
          modo_iva?: string | null
          control_despacho?: string
          cupo_credito?: number | null
          dias_limite_anticipo?: number | null
          dias_limite_saldo?: number | null
          modalidad_pago?: string
          pct_anticipo?: number | null
          plazo_credito?: number | null
          cedula?: string | null
          correo?: string | null
          created_at?: string | null
          empresa?: string | null
          empresa_emisora_id?: string | null
          id?: string
          nit?: string | null
          nombre: string
          notas?: string | null
          telefono?: string | null
          tipo?: string
          updated_at?: string | null
        }
        Update: {
          lista_precio_id?: string | null
          modo_iva?: string | null
          control_despacho?: string
          cupo_credito?: number | null
          dias_limite_anticipo?: number | null
          dias_limite_saldo?: number | null
          modalidad_pago?: string
          pct_anticipo?: number | null
          plazo_credito?: number | null
          cedula?: string | null
          correo?: string | null
          created_at?: string | null
          empresa?: string | null
          empresa_emisora_id?: string | null
          id?: string
          nit?: string | null
          nombre?: string
          notas?: string | null
          telefono?: string | null
          tipo?: string
          updated_at?: string | null
        }
        Relationships: []
      }
      cotizacion_audit_log: {
        Row: {
          changed_at: string
          changed_by: string | null
          cotizacion_id: string | null
          cotizacion_version_id: string | null
          field: string
          id: string
          new_value: Json | null
          old_value: Json | null
          table_name: string
        }
        Insert: {
          changed_at?: string
          changed_by?: string | null
          cotizacion_id?: string | null
          cotizacion_version_id?: string | null
          field: string
          id?: string
          new_value?: Json | null
          old_value?: Json | null
          table_name: string
        }
        Update: {
          changed_at?: string
          changed_by?: string | null
          cotizacion_id?: string | null
          cotizacion_version_id?: string | null
          field?: string
          id?: string
          new_value?: Json | null
          old_value?: Json | null
          table_name?: string
        }
        Relationships: [
          {
            foreignKeyName: "cotizacion_audit_log_cotizacion_id_fkey"
            columns: ["cotizacion_id"]
            isOneToOne: false
            referencedRelation: "cotizaciones"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "cotizacion_audit_log_cotizacion_version_id_fkey"
            columns: ["cotizacion_version_id"]
            isOneToOne: false
            referencedRelation: "cotizacion_versiones"
            referencedColumns: ["id"]
          },
        ]
      }
      cotizacion_lugares: {
        Row: {
          acceso_camion: string | null
          direccion_normalizada: string | null
          horario_cargue: Json | null
          lat: number | null
          lng: number | null
          notas_logistica: string | null
          place_id: string | null
          tiene_cocina: boolean | null
          capacidad_estimada: number | null
          ciudad: string | null
          cotizacion_id: string
          direccion: string | null
          es_seleccionado: boolean
          id: string
          nombre: string
          notas: string | null
          orden: number
          precio_referencia: number | null
        }
        Insert: {
          acceso_camion?: string | null
          direccion_normalizada?: string | null
          horario_cargue?: Json | null
          lat?: number | null
          lng?: number | null
          notas_logistica?: string | null
          place_id?: string | null
          tiene_cocina?: boolean | null
          capacidad_estimada?: number | null
          ciudad?: string | null
          cotizacion_id: string
          direccion?: string | null
          es_seleccionado?: boolean
          id?: string
          nombre: string
          notas?: string | null
          orden?: number
          precio_referencia?: number | null
        }
        Update: {
          acceso_camion?: string | null
          direccion_normalizada?: string | null
          horario_cargue?: Json | null
          lat?: number | null
          lng?: number | null
          notas_logistica?: string | null
          place_id?: string | null
          tiene_cocina?: boolean | null
          capacidad_estimada?: number | null
          ciudad?: string | null
          cotizacion_id?: string
          direccion?: string | null
          es_seleccionado?: boolean
          id?: string
          nombre?: string
          notas?: string | null
          orden?: number
          precio_referencia?: number | null
        }
        Relationships: [
          {
            foreignKeyName: "cotizacion_lugares_cotizacion_id_fkey"
            columns: ["cotizacion_id"]
            isOneToOne: false
            referencedRelation: "cotizaciones"
            referencedColumns: ["id"]
          },
        ]
      }
      cotizacion_menaje_items: {
        Row: {
          cantidad: number
          cotizacion_id: string
          cotizacion_version_id: string
          id: string
          menaje_id: string
          precio_alquiler: number
          subtotal: number
        }
        Insert: {
          cantidad?: number
          cotizacion_id: string
          cotizacion_version_id: string
          id?: string
          menaje_id: string
          precio_alquiler?: number
          subtotal?: number
        }
        Update: {
          cantidad?: number
          cotizacion_id?: string
          cotizacion_version_id?: string
          id?: string
          menaje_id?: string
          precio_alquiler?: number
          subtotal?: number
        }
        Relationships: [
          {
            foreignKeyName: "cotizacion_menaje_items_cotizacion_id_fkey"
            columns: ["cotizacion_id"]
            isOneToOne: false
            referencedRelation: "cotizaciones"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "cotizacion_menaje_items_cotizacion_version_id_fkey"
            columns: ["cotizacion_version_id"]
            isOneToOne: false
            referencedRelation: "cotizacion_versiones"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "cotizacion_menaje_items_menaje_id_fkey"
            columns: ["menaje_id"]
            isOneToOne: false
            referencedRelation: "menaje_catalogo"
            referencedColumns: ["id"]
          },
        ]
      }
      cotizacion_personal_asignaciones: {
        Row: {
          cotizacion_version_id: string
          created_at: string
          id: string
          personal_costo_id: string
          personal_id: string
        }
        Insert: {
          cotizacion_version_id: string
          created_at?: string
          id?: string
          personal_costo_id: string
          personal_id: string
        }
        Update: {
          cotizacion_version_id?: string
          created_at?: string
          id?: string
          personal_costo_id?: string
          personal_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "cotizacion_personal_asignaciones_personal_id_fkey"
            columns: ["personal_id"]
            isOneToOne: false
            referencedRelation: "personal"
            referencedColumns: ["id"]
          },
        ]
      }
      cotizacion_personal_items: {
        Row: {
          cantidad: number
          horas: number | null
          cotizacion_id: string
          cotizacion_version_id: string | null
          id: string
          personal_costo_id: string
          subtotal: number
          tarifa_estimada_por_persona: number
        }
        Insert: {
          cantidad: number
          horas?: number | null
          cotizacion_id: string
          cotizacion_version_id?: string | null
          id?: string
          personal_costo_id: string
          subtotal: number
          tarifa_estimada_por_persona: number
        }
        Update: {
          cantidad?: number
          horas?: number | null
          cotizacion_id?: string
          cotizacion_version_id?: string | null
          id?: string
          personal_costo_id?: string
          subtotal?: number
          tarifa_estimada_por_persona?: number
        }
        Relationships: [
          {
            foreignKeyName: "cotizacion_personal_items_cotizacion_id_fkey"
            columns: ["cotizacion_id"]
            isOneToOne: false
            referencedRelation: "cotizaciones"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "cotizacion_personal_items_cotizacion_version_id_fkey"
            columns: ["cotizacion_version_id"]
            isOneToOne: false
            referencedRelation: "cotizacion_versiones"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "cotizacion_personal_items_personal_costo_id_fkey"
            columns: ["personal_costo_id"]
            isOneToOne: false
            referencedRelation: "personal_costos_catalogo"
            referencedColumns: ["id"]
          },
        ]
      }
      cotizacion_platos: {
        Row: {
          cantidad: number
          cotizacion_id: string
          cotizacion_version_id: string | null
          id: string
          plato_id: string
          precio_unitario: number
          subtotal: number
        }
        Insert: {
          cantidad: number
          cotizacion_id: string
          cotizacion_version_id?: string | null
          id?: string
          plato_id: string
          precio_unitario: number
          subtotal: number
        }
        Update: {
          cantidad?: number
          cotizacion_id?: string
          cotizacion_version_id?: string | null
          id?: string
          plato_id?: string
          precio_unitario?: number
          subtotal?: number
        }
        Relationships: [
          {
            foreignKeyName: "cotizacion_platos_cotizacion_id_fkey"
            columns: ["cotizacion_id"]
            isOneToOne: false
            referencedRelation: "cotizaciones"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "cotizacion_platos_cotizacion_version_id_fkey"
            columns: ["cotizacion_version_id"]
            isOneToOne: false
            referencedRelation: "cotizacion_versiones"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "cotizacion_platos_plato_id_fkey"
            columns: ["plato_id"]
            isOneToOne: false
            referencedRelation: "platos_catalogo"
            referencedColumns: ["id"]
          },
        ]
      }
      cotizacion_share_tokens: {
        Row: {
          cotizacion_id: string
          created_at: string | null
          created_by: string | null
          expires_at: string
          id: string
          is_active: boolean | null
          token: string
        }
        Insert: {
          cotizacion_id: string
          created_at?: string | null
          created_by?: string | null
          expires_at?: string
          id?: string
          is_active?: boolean | null
          token?: string
        }
        Update: {
          cotizacion_id?: string
          created_at?: string | null
          created_by?: string | null
          expires_at?: string
          id?: string
          is_active?: boolean | null
          token?: string
        }
        Relationships: [
          {
            foreignKeyName: "cotizacion_share_tokens_cotizacion_id_fkey"
            columns: ["cotizacion_id"]
            isOneToOne: false
            referencedRelation: "cotizaciones"
            referencedColumns: ["id"]
          },
        ]
      }
      cotizacion_transporte_items: {
        Row: {
          cantidad: number
          cotizacion_id: string
          cotizacion_version_id: string | null
          id: string
          subtotal: number
          tarifa_unitaria: number
          transporte_id: string
        }
        Insert: {
          cantidad: number
          cotizacion_id: string
          cotizacion_version_id?: string | null
          id?: string
          subtotal: number
          tarifa_unitaria: number
          transporte_id: string
        }
        Update: {
          cantidad?: number
          cotizacion_id?: string
          cotizacion_version_id?: string | null
          id?: string
          subtotal?: number
          tarifa_unitaria?: number
          transporte_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "cotizacion_transporte_items_cotizacion_id_fkey"
            columns: ["cotizacion_id"]
            isOneToOne: false
            referencedRelation: "cotizaciones"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "cotizacion_transporte_items_cotizacion_version_id_fkey"
            columns: ["cotizacion_version_id"]
            isOneToOne: false
            referencedRelation: "cotizacion_versiones"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "cotizacion_transporte_items_transporte_id_fkey"
            columns: ["transporte_id"]
            isOneToOne: false
            referencedRelation: "transporte_tarifas"
            referencedColumns: ["id"]
          },
        ]
      }
      cotizacion_versiones: {
        Row: {
          cotizacion_id: string
          created_at: string
          estado: string
          id: string
          is_definitiva: boolean
          nombre_opcion: string
          total: number
          total_override: number | null
          updated_at: string
          version_index: number
        }
        Insert: {
          cotizacion_id: string
          created_at?: string
          estado?: string
          id?: string
          is_definitiva?: boolean
          nombre_opcion: string
          total?: number
          total_override?: number | null
          updated_at?: string
          version_index: number
        }
        Update: {
          cotizacion_id?: string
          created_at?: string
          estado?: string
          id?: string
          is_definitiva?: boolean
          nombre_opcion?: string
          total?: number
          total_override?: number | null
          updated_at?: string
          version_index?: number
        }
        Relationships: [
          {
            foreignKeyName: "cotizacion_versiones_cotizacion_id_fkey"
            columns: ["cotizacion_id"]
            isOneToOne: false
            referencedRelation: "cotizaciones"
            referencedColumns: ["id"]
          },
        ]
      }
      cotizaciones: {
        Row: {
          alcance: string | null
          empresa_emisora_id: string | null
          lugar_pagado_por_cliente: boolean
          modo_iva: string | null
          tipo_evento: string | null
          vence_at: string | null
          comercial_id: string | null
          cliente_id: string | null
          cliente_nombre: string | null
          comercial_encargado: string
          contacto_correo: string | null
          contacto_id: string | null
          contacto_telefono: string | null
          created_at: string | null
          estado: string
          fecha_cierre: string | null
          fecha_envio: string | null
          fecha_evento_estimada: string | null
          hora_fin: string | null
          hora_inicio: string | null
          hora_montaje_fin: string | null
          hora_montaje_inicio: string | null
          id: string
          motivo_rechazo: string | null
          nombre_cotizacion: string
          notas_rechazo: string | null
          numero_invitados: number
          total_cotizado: number
          ubicacion_evento: string | null
          updated_at: string | null
        }
        Insert: {
          alcance?: string | null
          empresa_emisora_id?: string | null
          lugar_pagado_por_cliente?: boolean
          modo_iva?: string | null
          tipo_evento?: string | null
          vence_at?: string | null
          comercial_id?: string | null
          cliente_id?: string | null
          cliente_nombre?: string | null
          comercial_encargado?: string
          contacto_correo?: string | null
          contacto_id?: string | null
          contacto_telefono?: string | null
          created_at?: string | null
          estado?: string
          fecha_cierre?: string | null
          fecha_envio?: string | null
          fecha_evento_estimada?: string | null
          hora_fin?: string | null
          hora_inicio?: string | null
          hora_montaje_fin?: string | null
          hora_montaje_inicio?: string | null
          id?: string
          motivo_rechazo?: string | null
          nombre_cotizacion: string
          notas_rechazo?: string | null
          numero_invitados: number
          total_cotizado?: number
          ubicacion_evento?: string | null
          updated_at?: string | null
        }
        Update: {
          alcance?: string | null
          empresa_emisora_id?: string | null
          lugar_pagado_por_cliente?: boolean
          modo_iva?: string | null
          tipo_evento?: string | null
          vence_at?: string | null
          comercial_id?: string | null
          cliente_id?: string | null
          cliente_nombre?: string | null
          comercial_encargado?: string
          contacto_correo?: string | null
          contacto_id?: string | null
          contacto_telefono?: string | null
          created_at?: string | null
          estado?: string
          fecha_cierre?: string | null
          fecha_envio?: string | null
          fecha_evento_estimada?: string | null
          hora_fin?: string | null
          hora_inicio?: string | null
          hora_montaje_fin?: string | null
          hora_montaje_inicio?: string | null
          id?: string
          motivo_rechazo?: string | null
          nombre_cotizacion?: string
          notas_rechazo?: string | null
          numero_invitados?: number
          total_cotizado?: number
          ubicacion_evento?: string | null
          updated_at?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "cotizaciones_cliente_id_fkey"
            columns: ["cliente_id"]
            isOneToOne: false
            referencedRelation: "clientes"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "cotizaciones_contacto_id_fkey"
            columns: ["contacto_id"]
            isOneToOne: false
            referencedRelation: "cliente_contactos"
            referencedColumns: ["id"]
          },
        ]
      }
      empresas_emisoras: {
        Row: {
          activo: boolean
          created_at: string
          id: string
          nit: string | null
          nombre: string
        }
        Insert: {
          activo?: boolean
          created_at?: string
          id?: string
          nit?: string | null
          nombre: string
        }
        Update: {
          activo?: boolean
          created_at?: string
          id?: string
          nit?: string | null
          nombre?: string
        }
        Relationships: []
      }
      factura_abonos: {
        Row: {
          tipo: string
          certificado_path: string | null
          cuota_id: string | null
          created_at: string
          factura_id: string | null
          fecha: string
          id: string
          metodo: string | null
          monto: number
          notas: string | null
          referencia: string | null
          registrado_por: string | null
          soporte_url: string | null
        }
        Insert: {
          tipo?: string
          certificado_path?: string | null
          cuota_id?: string | null
          created_at?: string
          factura_id?: string | null
          fecha?: string
          id?: string
          metodo?: string | null
          monto: number
          notas?: string | null
          referencia?: string | null
          registrado_por?: string | null
          soporte_url?: string | null
        }
        Update: {
          tipo?: string
          certificado_path?: string | null
          cuota_id?: string | null
          created_at?: string
          factura_id?: string
          fecha?: string
          id?: string
          metodo?: string | null
          monto?: number
          notas?: string | null
          referencia?: string | null
          registrado_por?: string | null
          soporte_url?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "factura_abonos_factura_id_fkey"
            columns: ["factura_id"]
            isOneToOne: false
            referencedRelation: "facturas_venta"
            referencedColumns: ["id"]
          },
        ]
      }
      facturas_venta: {
        Row: {
          anulada: boolean
          cliente_id: string
          created_at: string
          dias_credito: number
          empresa_emisora_id: string
          evento_id: string | null
          fecha_emision: string
          id: string
          notas: string | null
          numero: string
          updated_at: string
          valor_total: number
        }
        Insert: {
          anulada?: boolean
          cliente_id: string
          created_at?: string
          dias_credito?: number
          empresa_emisora_id: string
          evento_id?: string | null
          fecha_emision: string
          id?: string
          notas?: string | null
          numero: string
          updated_at?: string
          valor_total: number
        }
        Update: {
          anulada?: boolean
          cliente_id?: string
          created_at?: string
          dias_credito?: number
          empresa_emisora_id?: string
          evento_id?: string | null
          fecha_emision?: string
          id?: string
          notas?: string | null
          numero?: string
          updated_at?: string
          valor_total?: number
        }
        Relationships: [
          {
            foreignKeyName: "facturas_venta_cliente_id_fkey"
            columns: ["cliente_id"]
            isOneToOne: false
            referencedRelation: "clientes"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "facturas_venta_empresa_emisora_id_fkey"
            columns: ["empresa_emisora_id"]
            isOneToOne: false
            referencedRelation: "empresas_emisoras"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "facturas_venta_evento_id_fkey"
            columns: ["evento_id"]
            isOneToOne: false
            referencedRelation: "eventos"
            referencedColumns: ["id"]
          },
        ]
      }
      edge_function_calls: {
        Row: {
          called_at: string
          function_name: string
          id: string
          user_id: string
        }
        Insert: {
          called_at?: string
          function_name: string
          id?: string
          user_id: string
        }
        Update: {
          called_at?: string
          function_name?: string
          id?: string
          user_id?: string
        }
        Relationships: []
      }
      evento_cargos_adicionales: {
        Row: {
          cantidad: number
          concepto: string
          evento_id: string
          id: string
          notas: string | null
          ocurrido_at: string
          plato_id: string | null
          precio_unitario: number
          registrado_at: string
          registrado_por: string | null
          subtotal: number
        }
        Insert: {
          cantidad: number
          concepto: string
          evento_id: string
          id?: string
          notas?: string | null
          ocurrido_at?: string
          plato_id?: string | null
          precio_unitario: number
          registrado_at?: string
          registrado_por?: string | null
        }
        Update: {
          cantidad?: number
          concepto?: string
          evento_id?: string
          id?: string
          notas?: string | null
          ocurrido_at?: string
          plato_id?: string | null
          precio_unitario?: number
          registrado_at?: string
          registrado_por?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "evento_cargos_adicionales_evento_id_fkey"
            columns: ["evento_id"]
            isOneToOne: false
            referencedRelation: "eventos"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "evento_cargos_adicionales_plato_id_fkey"
            columns: ["plato_id"]
            isOneToOne: false
            referencedRelation: "platos_catalogo"
            referencedColumns: ["id"]
          },
        ]
      }
      evento_costos: {
        Row: {
          categoria: string
          created_at: string | null
          descripcion: string | null
          estado_pago: string
          evento_id: string
          id: string
          monto: number
          proveedor: string | null
          updated_at: string | null
        }
        Insert: {
          categoria: string
          created_at?: string | null
          descripcion?: string | null
          estado_pago?: string
          evento_id: string
          id?: string
          monto?: number
          proveedor?: string | null
          updated_at?: string | null
        }
        Update: {
          categoria?: string
          created_at?: string | null
          descripcion?: string | null
          estado_pago?: string
          evento_id?: string
          id?: string
          monto?: number
          proveedor?: string | null
          updated_at?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "evento_costos_evento_id_fkey"
            columns: ["evento_id"]
            isOneToOne: false
            referencedRelation: "eventos"
            referencedColumns: ["id"]
          },
        ]
      }
      evento_orden_compra: {
        Row: {
          created_at: string | null
          estado: string
          evento_id: string
          id: string
          notas: string | null
          total_estimado: number | null
          updated_at: string | null
        }
        Insert: {
          created_at?: string | null
          estado?: string
          evento_id: string
          id?: string
          notas?: string | null
          total_estimado?: number | null
          updated_at?: string | null
        }
        Update: {
          created_at?: string | null
          estado?: string
          evento_id?: string
          id?: string
          notas?: string | null
          total_estimado?: number | null
          updated_at?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "evento_orden_compra_evento_id_fkey"
            columns: ["evento_id"]
            isOneToOne: false
            referencedRelation: "eventos"
            referencedColumns: ["id"]
          },
        ]
      }
      evento_orden_compra_items: {
        Row: {
          cantidad_comprar: number
          cantidad_inventario: number
          cantidad_necesaria: number
          costo_unitario: number
          id: string
          ingrediente_id: string | null
          nombre: string
          orden_id: string
          subtotal: number
          unidad: string
        }
        Insert: {
          cantidad_comprar?: number
          cantidad_inventario?: number
          cantidad_necesaria?: number
          costo_unitario?: number
          id?: string
          ingrediente_id?: string | null
          nombre: string
          orden_id: string
          subtotal?: number
          unidad: string
        }
        Update: {
          cantidad_comprar?: number
          cantidad_inventario?: number
          cantidad_necesaria?: number
          costo_unitario?: number
          id?: string
          ingrediente_id?: string | null
          nombre?: string
          orden_id?: string
          subtotal?: number
          unidad?: string
        }
        Relationships: [
          {
            foreignKeyName: "evento_orden_compra_items_ingrediente_id_fkey"
            columns: ["ingrediente_id"]
            isOneToOne: false
            referencedRelation: "ingredientes_catalogo"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "evento_orden_compra_items_orden_id_fkey"
            columns: ["orden_id"]
            isOneToOne: false
            referencedRelation: "evento_orden_compra"
            referencedColumns: ["id"]
          },
        ]
      }
      evento_personal: {
        Row: {
          created_at: string | null
          estado_pago: string | null
          evento_id: string | null
          fecha_pago: string | null
          hora_fin: string | null
          hora_inicio: string | null
          horas_trabajadas: number | null
          id: string
          metodo_pago: string | null
          notas_pago: string | null
          pago_calculado: number | null
          personal_id: string | null
        }
        Insert: {
          created_at?: string | null
          estado_pago?: string | null
          evento_id?: string | null
          fecha_pago?: string | null
          hora_fin?: string | null
          hora_inicio?: string | null
          horas_trabajadas?: number | null
          id?: string
          metodo_pago?: string | null
          notas_pago?: string | null
          pago_calculado?: number | null
          personal_id?: string | null
        }
        Update: {
          created_at?: string | null
          estado_pago?: string | null
          evento_id?: string | null
          fecha_pago?: string | null
          hora_fin?: string | null
          hora_inicio?: string | null
          horas_trabajadas?: number | null
          id?: string
          metodo_pago?: string | null
          notas_pago?: string | null
          pago_calculado?: number | null
          personal_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "evento_personal_evento_id_fkey"
            columns: ["evento_id"]
            isOneToOne: false
            referencedRelation: "eventos"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "evento_personal_personal_id_fkey"
            columns: ["personal_id"]
            isOneToOne: false
            referencedRelation: "personal"
            referencedColumns: ["id"]
          },
        ]
      }
      evento_requerimiento_menaje: {
        Row: {
          cantidad: number
          evento_id: string
          id: string
          menaje_id: string | null
          nombre: string
          precio_alquiler: number
          subtotal: number
        }
        Insert: {
          cantidad?: number
          evento_id: string
          id?: string
          menaje_id?: string | null
          nombre?: string
          precio_alquiler?: number
          subtotal?: number
        }
        Update: {
          cantidad?: number
          evento_id?: string
          id?: string
          menaje_id?: string | null
          nombre?: string
          precio_alquiler?: number
          subtotal?: number
        }
        Relationships: [
          {
            foreignKeyName: "evento_requerimiento_menaje_evento_id_fkey"
            columns: ["evento_id"]
            isOneToOne: false
            referencedRelation: "eventos"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "evento_requerimiento_menaje_menaje_id_fkey"
            columns: ["menaje_id"]
            isOneToOne: false
            referencedRelation: "menaje_catalogo"
            referencedColumns: ["id"]
          },
        ]
      }
      evento_requerimiento_personal: {
        Row: {
          cantidad: number
          horas: number | null
          created_at: string | null
          evento_id: string
          id: string
          personal_costo_id: string
          rol: string | null
          subtotal: number
          tarifa_estimada_por_persona: number
        }
        Insert: {
          cantidad: number
          horas?: number | null
          created_at?: string | null
          evento_id: string
          id?: string
          personal_costo_id: string
          rol?: string | null
          subtotal: number
          tarifa_estimada_por_persona: number
        }
        Update: {
          cantidad?: number
          horas?: number | null
          created_at?: string | null
          evento_id?: string
          id?: string
          personal_costo_id?: string
          rol?: string | null
          subtotal?: number
          tarifa_estimada_por_persona?: number
        }
        Relationships: [
          {
            foreignKeyName: "evento_requerimiento_personal_evento_id_fkey"
            columns: ["evento_id"]
            isOneToOne: false
            referencedRelation: "eventos"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "evento_requerimiento_personal_personal_costo_id_fkey"
            columns: ["personal_costo_id"]
            isOneToOne: false
            referencedRelation: "personal_costos_catalogo"
            referencedColumns: ["id"]
          },
        ]
      }
      evento_requerimiento_platos: {
        Row: {
          cantidad: number
          created_at: string | null
          evento_id: string
          id: string
          nombre: string | null
          plato_id: string
          precio_unitario: number
          subtotal: number
        }
        Insert: {
          cantidad: number
          created_at?: string | null
          evento_id: string
          id?: string
          nombre?: string | null
          plato_id: string
          precio_unitario: number
          subtotal: number
        }
        Update: {
          cantidad?: number
          created_at?: string | null
          evento_id?: string
          id?: string
          nombre?: string | null
          plato_id?: string
          precio_unitario?: number
          subtotal?: number
        }
        Relationships: [
          {
            foreignKeyName: "evento_requerimiento_platos_evento_id_fkey"
            columns: ["evento_id"]
            isOneToOne: false
            referencedRelation: "eventos"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "evento_requerimiento_platos_plato_id_fkey"
            columns: ["plato_id"]
            isOneToOne: false
            referencedRelation: "platos_catalogo"
            referencedColumns: ["id"]
          },
        ]
      }
      evento_requerimiento_transporte: {
        Row: {
          cantidad: number
          created_at: string | null
          evento_id: string
          id: string
          lugar: string | null
          subtotal: number
          tarifa_unitaria: number
          transporte_id: string
        }
        Insert: {
          cantidad: number
          created_at?: string | null
          evento_id: string
          id?: string
          lugar?: string | null
          subtotal: number
          tarifa_unitaria: number
          transporte_id: string
        }
        Update: {
          cantidad?: number
          created_at?: string | null
          evento_id?: string
          id?: string
          lugar?: string | null
          subtotal?: number
          tarifa_unitaria?: number
          transporte_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "evento_requerimiento_transporte_evento_id_fkey"
            columns: ["evento_id"]
            isOneToOne: false
            referencedRelation: "eventos"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "evento_requerimiento_transporte_transporte_id_fkey"
            columns: ["transporte_id"]
            isOneToOne: false
            referencedRelation: "transporte_tarifas"
            referencedColumns: ["id"]
          },
        ]
      }
      eventos: {
        Row: {
          numero_invitados: number | null
          alcance: string | null
          empresa_emisora_id: string | null
          estado: string
          hora_fin: string | null
          hora_inicio: string | null
          hora_montaje_inicio: string | null
          lugar_pagado_por_cliente: boolean
          tipo_evento: string | null
          encargado_id: string | null
          cotizacion_version_id: string | null
          created_at: string | null
          descripcion: string | null
          estado_liquidacion: string | null
          fecha_evento: string
          fecha_liquidacion: string | null
          id: string
          imprevisto_pct: number
          nombre_evento: string
          ubicacion: string
          updated_at: string | null
        }
        Insert: {
          numero_invitados?: number | null
          alcance?: string | null
          empresa_emisora_id?: string | null
          estado?: string
          hora_fin?: string | null
          hora_inicio?: string | null
          hora_montaje_inicio?: string | null
          lugar_pagado_por_cliente?: boolean
          tipo_evento?: string | null
          encargado_id?: string | null
          cotizacion_version_id?: string | null
          created_at?: string | null
          descripcion?: string | null
          estado_liquidacion?: string | null
          fecha_evento: string
          fecha_liquidacion?: string | null
          id?: string
          imprevisto_pct?: number
          nombre_evento: string
          ubicacion: string
          updated_at?: string | null
        }
        Update: {
          numero_invitados?: number | null
          alcance?: string | null
          empresa_emisora_id?: string | null
          estado?: string
          hora_fin?: string | null
          hora_inicio?: string | null
          hora_montaje_inicio?: string | null
          lugar_pagado_por_cliente?: boolean
          tipo_evento?: string | null
          encargado_id?: string | null
          cotizacion_version_id?: string | null
          created_at?: string | null
          descripcion?: string | null
          estado_liquidacion?: string | null
          fecha_evento?: string
          fecha_liquidacion?: string | null
          id?: string
          imprevisto_pct?: number
          nombre_evento?: string
          ubicacion?: string
          updated_at?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "eventos_cotizacion_version_id_fkey"
            columns: ["cotizacion_version_id"]
            isOneToOne: false
            referencedRelation: "cotizacion_versiones"
            referencedColumns: ["id"]
          },
        ]
      }
      ingrediente_proveedores: {
        Row: {
          costo_por_unidad_base: number
          created_at: string | null
          es_principal: boolean | null
          id: string
          ingrediente_id: string
          precio_presentacion: number
          presentacion_cantidad: number
          presentacion_unidad: string
          proveedor: string
        }
        Insert: {
          costo_por_unidad_base: number
          created_at?: string | null
          es_principal?: boolean | null
          id?: string
          ingrediente_id: string
          precio_presentacion: number
          presentacion_cantidad: number
          presentacion_unidad: string
          proveedor: string
        }
        Update: {
          costo_por_unidad_base?: number
          created_at?: string | null
          es_principal?: boolean | null
          id?: string
          ingrediente_id?: string
          precio_presentacion?: number
          presentacion_cantidad?: number
          presentacion_unidad?: string
          proveedor?: string
        }
        Relationships: [
          {
            foreignKeyName: "ingrediente_proveedores_ingrediente_id_fkey"
            columns: ["ingrediente_id"]
            isOneToOne: false
            referencedRelation: "ingredientes_catalogo"
            referencedColumns: ["id"]
          },
        ]
      }
      ingredientes_catalogo: {
        Row: {
          costo_por_unidad: number
          created_at: string | null
          id: string
          nombre: string
          proveedor: string | null
          stock_actual: number
          unidad: string
        }
        Insert: {
          costo_por_unidad?: number
          created_at?: string | null
          id?: string
          nombre: string
          proveedor?: string | null
          stock_actual?: number
          unidad: string
        }
        Update: {
          costo_por_unidad?: number
          created_at?: string | null
          id?: string
          nombre?: string
          proveedor?: string | null
          stock_actual?: number
          unidad?: string
        }
        Relationships: []
      }
      inventario_mov_items: {
        Row: {
          cantidad: number
          costo_unitario: number | null
          id: string
          ingrediente_id: string
          movimiento_id: string
        }
        Insert: {
          cantidad: number
          costo_unitario?: number | null
          id?: string
          ingrediente_id: string
          movimiento_id: string
        }
        Update: {
          cantidad?: number
          costo_unitario?: number | null
          id?: string
          ingrediente_id?: string
          movimiento_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "inventario_mov_items_ingrediente_id_fkey"
            columns: ["ingrediente_id"]
            isOneToOne: false
            referencedRelation: "ingredientes_catalogo"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "inventario_mov_items_movimiento_id_fkey"
            columns: ["movimiento_id"]
            isOneToOne: false
            referencedRelation: "inventario_movimientos"
            referencedColumns: ["id"]
          },
        ]
      }
      inventario_movimientos: {
        Row: {
          created_at: string
          estado: string
          evento_id: string | null
          factura_url: string | null
          fecha: string
          id: string
          notas: string | null
          proveedor: string | null
          tipo: string
        }
        Insert: {
          created_at?: string
          estado?: string
          evento_id?: string | null
          factura_url?: string | null
          fecha?: string
          id?: string
          notas?: string | null
          proveedor?: string | null
          tipo: string
        }
        Update: {
          created_at?: string
          estado?: string
          evento_id?: string | null
          factura_url?: string | null
          fecha?: string
          id?: string
          notas?: string | null
          proveedor?: string | null
          tipo?: string
        }
        Relationships: [
          {
            foreignKeyName: "inventario_movimientos_evento_id_fkey"
            columns: ["evento_id"]
            isOneToOne: false
            referencedRelation: "eventos"
            referencedColumns: ["id"]
          },
        ]
      }
      lugares_catalogo: {
        Row: {
          acceso_camion: string | null
          direccion_normalizada: string | null
          horario_cargue: Json | null
          lat: number | null
          lng: number | null
          notas_logistica: string | null
          place_id: string | null
          tiene_cocina: boolean | null
          activo: boolean | null
          capacidad_estimada: number | null
          ciudad: string | null
          created_at: string | null
          direccion: string | null
          id: string
          nombre: string
          notas: string | null
          precio_referencia: number | null
        }
        Insert: {
          acceso_camion?: string | null
          direccion_normalizada?: string | null
          horario_cargue?: Json | null
          lat?: number | null
          lng?: number | null
          notas_logistica?: string | null
          place_id?: string | null
          tiene_cocina?: boolean | null
          activo?: boolean | null
          capacidad_estimada?: number | null
          ciudad?: string | null
          created_at?: string | null
          direccion?: string | null
          id?: string
          nombre: string
          notas?: string | null
          precio_referencia?: number | null
        }
        Update: {
          acceso_camion?: string | null
          direccion_normalizada?: string | null
          horario_cargue?: Json | null
          lat?: number | null
          lng?: number | null
          notas_logistica?: string | null
          place_id?: string | null
          tiene_cocina?: boolean | null
          activo?: boolean | null
          capacidad_estimada?: number | null
          ciudad?: string | null
          created_at?: string | null
          direccion?: string | null
          id?: string
          nombre?: string
          notas?: string | null
          precio_referencia?: number | null
        }
        Relationships: []
      }
      menaje_catalogo: {
        Row: {
          tipo_bodega: string
          embalaje_nombre: string | null
          unidades_por_embalaje: number | null
          volumen_embalaje_m3: number | null
          peso_embalaje_kg: number | null
          ubicacion_bodega: string | null
          dias_lavado: number | null
          medidas: string | null
          fuera_bodega: number
          fuera_bodega_nota: string | null
          por_contar: boolean
          activo: boolean
          categoria: string
          costo_reposicion: number
          created_at: string | null
          id: string
          nombre: string
          precio_alquiler: number
          stock_total: number
          unidad: string
        }
        Insert: {
          tipo_bodega?: string
          embalaje_nombre?: string | null
          unidades_por_embalaje?: number | null
          volumen_embalaje_m3?: number | null
          peso_embalaje_kg?: number | null
          ubicacion_bodega?: string | null
          dias_lavado?: number | null
          medidas?: string | null
          fuera_bodega?: number
          fuera_bodega_nota?: string | null
          por_contar?: boolean
          activo?: boolean
          categoria: string
          costo_reposicion?: number
          created_at?: string | null
          id?: string
          nombre: string
          precio_alquiler?: number
          stock_total: number
          unidad: string
        }
        Update: {
          tipo_bodega?: string
          embalaje_nombre?: string | null
          unidades_por_embalaje?: number | null
          volumen_embalaje_m3?: number | null
          peso_embalaje_kg?: number | null
          ubicacion_bodega?: string | null
          dias_lavado?: number | null
          medidas?: string | null
          fuera_bodega?: number
          fuera_bodega_nota?: string | null
          por_contar?: boolean
          activo?: boolean
          categoria?: string
          costo_reposicion?: number
          created_at?: string | null
          id?: string
          nombre?: string
          precio_alquiler?: number
          stock_total?: number
          unidad?: string
        }
        Relationships: []
      }
      menaje_mov_items: {
        Row: {
          cantidad: number
          causa: string | null
          faltante: number
          id: string
          menaje_id: string
          merma: number
          movimiento_id: string
          nota: string | null
        }
        Insert: {
          cantidad: number
          causa?: string | null
          faltante?: number
          id?: string
          menaje_id: string
          merma?: number
          movimiento_id: string
          nota?: string | null
        }
        Update: {
          cantidad?: number
          causa?: string | null
          faltante?: number
          id?: string
          menaje_id?: string
          merma?: number
          movimiento_id?: string
          nota?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "menaje_mov_items_menaje_id_fkey"
            columns: ["menaje_id"]
            isOneToOne: false
            referencedRelation: "menaje_catalogo"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "menaje_mov_items_movimiento_id_fkey"
            columns: ["movimiento_id"]
            isOneToOne: false
            referencedRelation: "menaje_movimientos"
            referencedColumns: ["id"]
          },
        ]
      }
      menaje_movimientos: {
        Row: {
          created_at: string | null
          estado: string
          evento_id: string | null
          fecha: string
          id: string
          notas: string | null
          reserva_id: string | null
          tipo: string
          updated_at: string | null
        }
        Insert: {
          created_at?: string | null
          estado?: string
          evento_id?: string | null
          fecha: string
          id?: string
          notas?: string | null
          reserva_id?: string | null
          tipo: string
          updated_at?: string | null
        }
        Update: {
          created_at?: string | null
          estado?: string
          evento_id?: string | null
          fecha?: string
          id?: string
          notas?: string | null
          reserva_id?: string | null
          tipo?: string
          updated_at?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "menaje_movimientos_evento_id_fkey"
            columns: ["evento_id"]
            isOneToOne: false
            referencedRelation: "eventos"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "menaje_movimientos_reserva_id_fkey"
            columns: ["reserva_id"]
            isOneToOne: false
            referencedRelation: "menaje_reservas"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "menaje_movimientos_reserva_id_fkey"
            columns: ["reserva_id"]
            isOneToOne: false
            referencedRelation: "v_menaje_reservas_cal"
            referencedColumns: ["reserva_id"]
          },
        ]
      }
      menaje_reserva_items: {
        Row: {
          cantidad: number
          id: string
          menaje_id: string
          reserva_id: string
        }
        Insert: {
          cantidad: number
          id?: string
          menaje_id: string
          reserva_id: string
        }
        Update: {
          cantidad?: number
          id?: string
          menaje_id?: string
          reserva_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "menaje_reserva_items_menaje_id_fkey"
            columns: ["menaje_id"]
            isOneToOne: false
            referencedRelation: "menaje_catalogo"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "menaje_reserva_items_reserva_id_fkey"
            columns: ["reserva_id"]
            isOneToOne: false
            referencedRelation: "menaje_reservas"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "menaje_reserva_items_reserva_id_fkey"
            columns: ["reserva_id"]
            isOneToOne: false
            referencedRelation: "v_menaje_reservas_cal"
            referencedColumns: ["reserva_id"]
          },
        ]
      }
      menaje_reservas: {
        Row: {
          created_at: string | null
          estado: string
          evento_id: string
          fecha_fin: string
          fecha_inicio: string
          id: string
          notas: string | null
          updated_at: string | null
        }
        Insert: {
          created_at?: string | null
          estado?: string
          evento_id: string
          fecha_fin: string
          fecha_inicio: string
          id?: string
          notas?: string | null
          updated_at?: string | null
        }
        Update: {
          created_at?: string | null
          estado?: string
          evento_id?: string
          fecha_fin?: string
          fecha_inicio?: string
          id?: string
          notas?: string | null
          updated_at?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "menaje_reservas_evento_id_fkey"
            columns: ["evento_id"]
            isOneToOne: false
            referencedRelation: "eventos"
            referencedColumns: ["id"]
          },
        ]
      }
      personal: {
        Row: {
          created_at: string | null
          id: string
          modalidad_cobro: string
          nombre_completo: string
          numero_cedula: string
          rol: string
          tarifa: number
          tarifa_hora_extra: number | null
          updated_at: string | null
        }
        Insert: {
          created_at?: string | null
          id?: string
          modalidad_cobro?: string
          nombre_completo: string
          numero_cedula: string
          rol: string
          tarifa: number
          tarifa_hora_extra?: number | null
          updated_at?: string | null
        }
        Update: {
          created_at?: string | null
          id?: string
          modalidad_cobro?: string
          nombre_completo?: string
          numero_cedula?: string
          rol?: string
          tarifa?: number
          tarifa_hora_extra?: number | null
          updated_at?: string | null
        }
        Relationships: []
      }
      personal_costos_catalogo: {
        Row: {
          created_at: string | null
          id: string
          modalidad_cobro: string
          rol: string
          tarifa: number
        }
        Insert: {
          created_at?: string | null
          id?: string
          modalidad_cobro?: string
          rol: string
          tarifa: number
        }
        Update: {
          created_at?: string | null
          id?: string
          modalidad_cobro?: string
          rol?: string
          tarifa?: number
        }
        Relationships: []
      }
      plato_ingredientes: {
        Row: {
          cantidad: number
          created_at: string | null
          id: string
          ingrediente_id: string
          plato_id: string
        }
        Insert: {
          cantidad: number
          created_at?: string | null
          id?: string
          ingrediente_id: string
          plato_id: string
        }
        Update: {
          cantidad?: number
          created_at?: string | null
          id?: string
          ingrediente_id?: string
          plato_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "plato_ingredientes_ingrediente_id_fkey"
            columns: ["ingrediente_id"]
            isOneToOne: false
            referencedRelation: "ingredientes_catalogo"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "plato_ingredientes_plato_id_fkey"
            columns: ["plato_id"]
            isOneToOne: false
            referencedRelation: "platos_catalogo"
            referencedColumns: ["id"]
          },
        ]
      }
      platos_catalogo: {
        Row: {
          categoria: string | null
          codigo: string | null
          created_at: string | null
          id: string
          margen_ganancia: number | null
          nombre: string
          notas: string | null
          porciones_receta: number | null
          precio: number
          rendimiento: string | null
          sin_insumos: boolean
          temperatura_coccion: string | null
          tiempo_preparacion: string | null
          tipo_menu: string
        }
        Insert: {
          categoria?: string | null
          codigo?: string | null
          created_at?: string | null
          id?: string
          margen_ganancia?: number | null
          nombre: string
          notas?: string | null
          porciones_receta?: number | null
          precio: number
          rendimiento?: string | null
          sin_insumos?: boolean
          temperatura_coccion?: string | null
          tiempo_preparacion?: string | null
          tipo_menu: string
        }
        Update: {
          categoria?: string | null
          codigo?: string | null
          created_at?: string | null
          id?: string
          margen_ganancia?: number | null
          nombre?: string
          notas?: string | null
          porciones_receta?: number | null
          precio?: number
          rendimiento?: string | null
          sin_insumos?: boolean
          temperatura_coccion?: string | null
          tiempo_preparacion?: string | null
          tipo_menu?: string
        }
        Relationships: []
      }
      registro_pago_eventos: {
        Row: {
          created_at: string
          evento_id: string
          horas_trabajadas: number
          id: string
          monto_evento: number
          registro_pago_id: string
        }
        Insert: {
          created_at?: string
          evento_id: string
          horas_trabajadas: number
          id?: string
          monto_evento: number
          registro_pago_id: string
        }
        Update: {
          created_at?: string
          evento_id?: string
          horas_trabajadas?: number
          id?: string
          monto_evento?: number
          registro_pago_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "registro_pago_eventos_evento_id_fkey"
            columns: ["evento_id"]
            isOneToOne: false
            referencedRelation: "eventos"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "registro_pago_eventos_registro_pago_id_fkey"
            columns: ["registro_pago_id"]
            isOneToOne: false
            referencedRelation: "registro_pagos"
            referencedColumns: ["id"]
          },
        ]
      }
      registro_pagos: {
        Row: {
          created_at: string
          empleado_id: string
          fecha_pago: string
          id: string
          metodo_pago: string
          monto_total: number
          notas: string | null
          numero_comprobante: string
          tipo_liquidacion: string
          usuario_liquidador: string | null
        }
        Insert: {
          created_at?: string
          empleado_id: string
          fecha_pago: string
          id?: string
          metodo_pago: string
          monto_total: number
          notas?: string | null
          numero_comprobante: string
          tipo_liquidacion: string
          usuario_liquidador?: string | null
        }
        Update: {
          created_at?: string
          empleado_id?: string
          fecha_pago?: string
          id?: string
          metodo_pago?: string
          monto_total?: number
          notas?: string | null
          numero_comprobante?: string
          tipo_liquidacion?: string
          usuario_liquidador?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "registro_pagos_empleado_id_fkey"
            columns: ["empleado_id"]
            isOneToOne: false
            referencedRelation: "personal"
            referencedColumns: ["id"]
          },
        ]
      }
      soportes_pago: {
        Row: {
          abono_id: string | null
          archivo_nombre: string | null
          archivo_url: string | null
          asunto: string | null
          attachment_id: string | null
          banco_detectado: string | null
          conciliado_at: string | null
          conciliado_por: string | null
          created_at: string
          cuerpo: string | null
          estado: string
          etiquetas: string[]
          factura_id: string | null
          fecha_detectada: string | null
          id: string
          inbox_id: string | null
          message_id: string | null
          monto_detectado: number | null
          notas: string | null
          recibido_at: string
          referencia_detectada: string | null
          remitente: string | null
          thread_id: string | null
        }
        Insert: {
          abono_id?: string | null
          archivo_nombre?: string | null
          archivo_url?: string | null
          asunto?: string | null
          attachment_id?: string | null
          banco_detectado?: string | null
          conciliado_at?: string | null
          conciliado_por?: string | null
          created_at?: string
          cuerpo?: string | null
          estado?: string
          etiquetas?: string[]
          factura_id?: string | null
          fecha_detectada?: string | null
          id?: string
          inbox_id?: string | null
          message_id?: string | null
          monto_detectado?: number | null
          notas?: string | null
          recibido_at?: string
          referencia_detectada?: string | null
          remitente?: string | null
          thread_id?: string | null
        }
        Update: {
          abono_id?: string | null
          archivo_nombre?: string | null
          archivo_url?: string | null
          asunto?: string | null
          attachment_id?: string | null
          banco_detectado?: string | null
          conciliado_at?: string | null
          conciliado_por?: string | null
          created_at?: string
          cuerpo?: string | null
          estado?: string
          etiquetas?: string[]
          factura_id?: string | null
          fecha_detectada?: string | null
          id?: string
          inbox_id?: string | null
          message_id?: string | null
          monto_detectado?: number | null
          notas?: string | null
          recibido_at?: string
          referencia_detectada?: string | null
          remitente?: string | null
          thread_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "soportes_pago_abono_id_fkey"
            columns: ["abono_id"]
            isOneToOne: false
            referencedRelation: "factura_abonos"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "soportes_pago_factura_id_fkey"
            columns: ["factura_id"]
            isOneToOne: false
            referencedRelation: "facturas_venta"
            referencedColumns: ["id"]
          },
        ]
      }
      transporte_ordenes: {
        Row: {
          contacto_nombre: string | null
          contacto_telefono: string | null
          created_at: string | null
          descripcion_carga: string | null
          destino_direccion: string | null
          estado: string
          evento_id: string
          hora_recepcion_fin: string | null
          hora_recepcion_inicio: string | null
          hora_recogida_fin: string | null
          hora_recogida_inicio: string | null
          id: string
          notas: string | null
          pickup_direccion: string | null
          pickup_nombre: string | null
          updated_at: string | null
          vehiculo: string | null
        }
        Insert: {
          contacto_nombre?: string | null
          contacto_telefono?: string | null
          created_at?: string | null
          descripcion_carga?: string | null
          destino_direccion?: string | null
          estado?: string
          evento_id: string
          hora_recepcion_fin?: string | null
          hora_recepcion_inicio?: string | null
          hora_recogida_fin?: string | null
          hora_recogida_inicio?: string | null
          id?: string
          notas?: string | null
          pickup_direccion?: string | null
          pickup_nombre?: string | null
          updated_at?: string | null
          vehiculo?: string | null
        }
        Update: {
          contacto_nombre?: string | null
          contacto_telefono?: string | null
          created_at?: string | null
          descripcion_carga?: string | null
          destino_direccion?: string | null
          estado?: string
          evento_id?: string
          hora_recepcion_fin?: string | null
          hora_recepcion_inicio?: string | null
          hora_recogida_fin?: string | null
          hora_recogida_inicio?: string | null
          id?: string
          notas?: string | null
          pickup_direccion?: string | null
          pickup_nombre?: string | null
          updated_at?: string | null
          vehiculo?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "transporte_ordenes_evento_id_fkey"
            columns: ["evento_id"]
            isOneToOne: false
            referencedRelation: "eventos"
            referencedColumns: ["id"]
          },
        ]
      }
      transporte_tarifas: {
        Row: {
          created_at: string | null
          id: string
          lugar: string
          tarifa: number
          tipo_evento: string
        }
        Insert: {
          created_at?: string | null
          id?: string
          lugar: string
          tarifa: number
          tipo_evento: string
        }
        Update: {
          created_at?: string | null
          id?: string
          lugar?: string
          tarifa?: number
          tipo_evento?: string
        }
        Relationships: []
      }
      perfiles: {
        Row: {
          nombre: string
          telefono: string | null
          updated_at: string
          user_id: string
        }
        Insert: {
          nombre: string
          telefono?: string | null
          updated_at?: string
          user_id: string
        }
        Update: {
          nombre?: string
          telefono?: string | null
          updated_at?: string
          user_id?: string
        }
        Relationships: []
      }
      user_permisos: {
        Row: {
          created_at: string
          permiso: string
          user_id: string
        }
        Insert: {
          created_at?: string
          permiso: string
          user_id: string
        }
        Update: {
          created_at?: string
          permiso?: string
          user_id?: string
        }
        Relationships: []
      }
      parametros: {
        Row: {
          id: string
          clave: string
          valor: Json
          alcance: string
          alcance_id: string | null
          area: string
          descripcion: string
          unidad: string | null
          valor_por_defecto: Json
          vigente_desde: string
          actualizado_por: string | null
          updated_at: string
        }
        Insert: {
          id?: string
          clave: string
          valor: Json
          alcance?: string
          alcance_id?: string | null
          area: string
          descripcion: string
          unidad?: string | null
          valor_por_defecto: Json
          vigente_desde?: string
          actualizado_por?: string | null
          updated_at?: string
        }
        Update: {
          id?: string
          clave?: string
          valor?: Json
          alcance?: string
          alcance_id?: string | null
          area?: string
          descripcion?: string
          unidad?: string | null
          valor_por_defecto?: Json
          vigente_desde?: string
          actualizado_por?: string | null
          updated_at?: string
        }
        Relationships: []
      }
      parametros_historial: {
        Row: {
          id: number
          parametro_id: string
          valor_anterior: Json | null
          valor_nuevo: Json
          cambiado_por: string | null
          cambiado_at: string
        }
        Insert: {
          id?: number
          parametro_id: string
          valor_anterior?: Json | null
          valor_nuevo: Json
          cambiado_por?: string | null
          cambiado_at?: string
        }
        Update: {
          id?: number
          parametro_id?: string
          valor_anterior?: Json | null
          valor_nuevo?: Json
          cambiado_por?: string | null
          cambiado_at?: string
        }
        Relationships: []
      }
      notificaciones: {
        Row: {
          id: string
          user_id: string
          titulo: string
          cuerpo: string | null
          enlace: string | null
          leida_at: string | null
          created_at: string
        }
        Insert: {
          id?: string
          user_id: string
          titulo: string
          cuerpo?: string | null
          enlace?: string | null
          leida_at?: string | null
          created_at?: string
        }
        Update: {
          id?: string
          user_id?: string
          titulo?: string
          cuerpo?: string | null
          enlace?: string | null
          leida_at?: string | null
          created_at?: string
        }
        Relationships: []
      }
      aprobaciones: {
        Row: {
          id: string
          tipo: string
          entidad: string
          entidad_id: string
          payload: Json
          motivo: string
          impacto: Json
          estado: string
          solicitado_por: string | null
          solicitado_at: string
          resuelto_por: string | null
          resuelto_at: string | null
          comentario: string | null
        }
        Insert: {
          id?: string
          tipo: string
          entidad: string
          entidad_id: string
          payload?: Json
          motivo: string
          impacto?: Json
          estado?: string
          solicitado_por?: string | null
          solicitado_at?: string
          resuelto_por?: string | null
          resuelto_at?: string | null
          comentario?: string | null
        }
        Update: {
          id?: string
          tipo?: string
          entidad?: string
          entidad_id?: string
          payload?: Json
          motivo?: string
          impacto?: Json
          estado?: string
          solicitado_por?: string | null
          solicitado_at?: string
          resuelto_por?: string | null
          resuelto_at?: string | null
          comentario?: string | null
        }
        Relationships: []
      }
      evento_cuotas: {
        Row: {
          id: string
          evento_id: string
          tipo: string
          monto: number
          fecha_limite: string
          estado: string
          factura_id: string | null
          created_at: string
        }
        Insert: {
          id?: string
          evento_id: string
          tipo: string
          monto: number
          fecha_limite: string
          estado?: string
          factura_id?: string | null
          created_at?: string
        }
        Update: {
          id?: string
          evento_id?: string
          tipo?: string
          monto?: number
          fecha_limite?: string
          estado?: string
          factura_id?: string | null
          created_at?: string
        }
        Relationships: []
      }
      depositos: {
        Row: {
          id: string
          nombre: string
          tipo: string
          direccion: string | null
          lat: number | null
          lng: number | null
          horario: Json | null
          es_base_camiones: boolean
          notas: string | null
          created_at: string
        }
        Insert: {
          id?: string
          nombre: string
          tipo: string
          direccion?: string | null
          lat?: number | null
          lng?: number | null
          horario?: Json | null
          es_base_camiones?: boolean
          notas?: string | null
          created_at?: string
        }
        Update: {
          id?: string
          nombre?: string
          tipo?: string
          direccion?: string | null
          lat?: number | null
          lng?: number | null
          horario?: Json | null
          es_base_camiones?: boolean
          notas?: string | null
          created_at?: string
        }
        Relationships: []
      }
      alertas_vistas: {
        Row: {
          user_id: string
          alerta_id: string
          vista_at: string
        }
        Insert: {
          user_id?: string
          alerta_id: string
          vista_at?: string
        }
        Update: {
          user_id?: string
          alerta_id?: string
          vista_at?: string
        }
        Relationships: []
      }
      listas_precio: {
        Row: {
          id: string
          nombre: string
          pct_descuento: number
          vigente_desde: string
          vigente_hasta: string | null
          activa: boolean
          notas: string | null
          creado_por: string | null
          created_at: string
        }
        Insert: {
          id?: string
          nombre: string
          pct_descuento?: number
          vigente_desde?: string
          vigente_hasta?: string | null
          activa?: boolean
          notas?: string | null
          creado_por?: string | null
          created_at?: string
        }
        Update: {
          id?: string
          nombre?: string
          pct_descuento?: number
          vigente_desde?: string
          vigente_hasta?: string | null
          activa?: boolean
          notas?: string | null
          creado_por?: string | null
          created_at?: string
        }
        Relationships: []
      }
      lista_precio_items: {
        Row: {
          lista_id: string
          item_tipo: string
          item_id: string
          precio: number
        }
        Insert: {
          lista_id: string
          item_tipo: string
          item_id: string
          precio: number
        }
        Update: {
          lista_id?: string
          item_tipo?: string
          item_id?: string
          precio?: number
        }
        Relationships: []
      }
      evento_versiones: {
        Row: {
          id: string
          evento_id: string
          numero: number
          snapshot: Json
          cambio: Json
          impacto: Json
          motivo: string | null
          autor: string | null
          created_at: string
        }
        Insert: {
          id?: string
          evento_id: string
          numero: number
          snapshot: Json
          cambio: Json
          impacto?: Json
          motivo?: string | null
          autor?: string | null
          created_at?: string
        }
        Update: {
          id?: string
          evento_id?: string
          numero?: number
          snapshot?: Json
          cambio?: Json
          impacto?: Json
          motivo?: string | null
          autor?: string | null
          created_at?: string
        }
        Relationships: []
      }
      bodega_remisiones: {
        Row: {
          id: string
          numero: string
          solicitud_id: string
          evento_id: string
          movimiento_id: string | null
          entrega_user: string | null
          entrega_nombre: string
          recibe_nombre: string
          recibe_documento: string
          placa: string | null
          firma_entrega: string
          firma_recibe: string
          foto_path: string | null
          observaciones: string | null
          created_at: string
        }
        Insert: {
          id?: string
          numero?: string
          solicitud_id: string
          evento_id: string
          movimiento_id?: string | null
          entrega_user?: string | null
          entrega_nombre: string
          recibe_nombre: string
          recibe_documento: string
          placa?: string | null
          firma_entrega: string
          firma_recibe: string
          foto_path?: string | null
          observaciones?: string | null
          created_at?: string
        }
        Update: {
          id?: string
          numero?: string
          solicitud_id?: string
          evento_id?: string
          movimiento_id?: string | null
          entrega_user?: string | null
          entrega_nombre?: string
          recibe_nombre?: string
          recibe_documento?: string
          placa?: string | null
          firma_entrega?: string
          firma_recibe?: string
          foto_path?: string | null
          observaciones?: string | null
          created_at?: string
        }
        Relationships: []
      }
      bodega_remision_items: {
        Row: {
          id: string
          remision_id: string
          menaje_id: string
          cantidad_pedida: number
          cantidad: number
          nota: string | null
        }
        Insert: {
          id?: string
          remision_id: string
          menaje_id: string
          cantidad_pedida: number
          cantidad: number
          nota?: string | null
        }
        Update: {
          id?: string
          remision_id?: string
          menaje_id?: string
          cantidad_pedida?: number
          cantidad?: number
          nota?: string | null
        }
        Relationships: []
      }
      bodega_solicitudes: {
        Row: {
          id: string
          evento_id: string
          estado: string
          fecha_salida: string
          alistado_por: string | null
          lista_at: string | null
          con_faltantes: boolean
          notas: string | null
          created_at: string
          updated_at: string
        }
        Insert: {
          id?: string
          evento_id: string
          estado?: string
          fecha_salida: string
          alistado_por?: string | null
          lista_at?: string | null
          con_faltantes?: boolean
          notas?: string | null
          created_at?: string
          updated_at?: string
        }
        Update: {
          id?: string
          evento_id?: string
          estado?: string
          fecha_salida?: string
          alistado_por?: string | null
          lista_at?: string | null
          con_faltantes?: boolean
          notas?: string | null
          created_at?: string
          updated_at?: string
        }
        Relationships: []
      }
      evento_cargos_log: {
        Row: {
          id: string
          cargo_id: string
          evento_id: string
          accion: string
          antes: Json | null
          despues: Json | null
          usuario: string | null
          at: string
        }
        Insert: {
          id?: string
          cargo_id: string
          evento_id: string
          accion: string
          antes?: Json | null
          despues?: Json | null
          usuario?: string | null
          at?: string
        }
        Update: {
          id?: string
          cargo_id?: string
          evento_id?: string
          accion?: string
          antes?: Json | null
          despues?: Json | null
          usuario?: string | null
          at?: string
        }
        Relationships: []
      }
      evento_compras_emergencia: {
        Row: {
          id: string
          evento_id: string
          descripcion: string
          proveedor: string | null
          monto: number
          causa: string
          pagado_por: string
          pago_empresa: boolean
          reembolso_estado: string
          foto_path: string | null
          costo_id: string | null
          cargo_id: string | null
          registrado_por: string | null
          reembolsado_por: string | null
          reembolsado_at: string | null
          created_at: string
        }
        Insert: {
          id?: string
          evento_id: string
          descripcion: string
          proveedor?: string | null
          monto: number
          causa: string
          pagado_por: string
          pago_empresa?: boolean
          reembolso_estado?: string
          foto_path?: string | null
          costo_id?: string | null
          cargo_id?: string | null
          registrado_por?: string | null
          reembolsado_por?: string | null
          reembolsado_at?: string | null
          created_at?: string
        }
        Update: {
          id?: string
          evento_id?: string
          descripcion?: string
          proveedor?: string | null
          monto?: number
          causa?: string
          pagado_por?: string
          pago_empresa?: boolean
          reembolso_estado?: string
          foto_path?: string | null
          costo_id?: string | null
          cargo_id?: string | null
          registrado_por?: string | null
          reembolsado_por?: string | null
          reembolsado_at?: string | null
          created_at?: string
        }
        Relationships: []
      }
      evento_incidentes: {
        Row: {
          id: string
          evento_id: string
          descripcion: string
          causa: string
          responsable: string | null
          gravedad: string
          foto_path: string | null
          registrado_por: string | null
          created_at: string
        }
        Insert: {
          id?: string
          evento_id: string
          descripcion: string
          causa: string
          responsable?: string | null
          gravedad?: string
          foto_path?: string | null
          registrado_por?: string | null
          created_at?: string
        }
        Update: {
          id?: string
          evento_id?: string
          descripcion?: string
          causa?: string
          responsable?: string | null
          gravedad?: string
          foto_path?: string | null
          registrado_por?: string | null
          created_at?: string
        }
        Relationships: []
      }
      evento_actas: {
        Row: {
          id: string
          evento_id: string
          resumen: Json
          observaciones: string | null
          cliente_nombre: string
          cliente_documento: string | null
          firma_cliente: string
          encargado_nombre: string
          firmado_por: string | null
          created_at: string
        }
        Insert: {
          id?: string
          evento_id: string
          resumen: Json
          observaciones?: string | null
          cliente_nombre: string
          cliente_documento?: string | null
          firma_cliente: string
          encargado_nombre: string
          firmado_por?: string | null
          created_at?: string
        }
        Update: {
          id?: string
          evento_id?: string
          resumen?: Json
          observaciones?: string | null
          cliente_nombre?: string
          cliente_documento?: string | null
          firma_cliente?: string
          encargado_nombre?: string
          firmado_por?: string | null
          created_at?: string
        }
        Relationships: []
      }
      facturas_correo: {
        Row: {
          id: string
          message_id: string
          remitente: string | null
          asunto: string | null
          recibido_at: string
          archivo_nombre: string | null
          xml_path: string | null
          datos: Json
          estado: string
          motivo: string | null
          factura_id: string | null
          evento_sugerido_id: string | null
          evento_confirmado: boolean
          resuelto_por: string | null
          created_at: string
        }
        Insert: {
          id?: string
          message_id: string
          remitente?: string | null
          asunto?: string | null
          recibido_at?: string
          archivo_nombre?: string | null
          xml_path?: string | null
          datos?: Json
          estado?: string
          motivo?: string | null
          factura_id?: string | null
          evento_sugerido_id?: string | null
          evento_confirmado?: boolean
          resuelto_por?: string | null
          created_at?: string
        }
        Update: {
          id?: string
          message_id?: string
          remitente?: string | null
          asunto?: string | null
          recibido_at?: string
          archivo_nombre?: string | null
          xml_path?: string | null
          datos?: Json
          estado?: string
          motivo?: string | null
          factura_id?: string | null
          evento_sugerido_id?: string | null
          evento_confirmado?: boolean
          resuelto_por?: string | null
          created_at?: string
        }
        Relationships: []
      }
      cobranza_correos: {
        Row: {
          id: string
          factura_id: string
          paso: number
          para: string | null
          cc: string[]
          asunto: string
          cuerpo: string
          estado: string
          error: string | null
          message_id: string | null
          thread_id: string | null
          aprobado_por: string | null
          enviado_at: string | null
          created_at: string
        }
        Insert: {
          id?: string
          factura_id: string
          paso: number
          para?: string | null
          cc?: string[]
          asunto: string
          cuerpo: string
          estado?: string
          error?: string | null
          message_id?: string | null
          thread_id?: string | null
          aprobado_por?: string | null
          enviado_at?: string | null
          created_at?: string
        }
        Update: {
          id?: string
          factura_id?: string
          paso?: number
          para?: string | null
          cc?: string[]
          asunto?: string
          cuerpo?: string
          estado?: string
          error?: string | null
          message_id?: string | null
          thread_id?: string | null
          aprobado_por?: string | null
          enviado_at?: string | null
          created_at?: string
        }
        Relationships: []
      }
      cobranza_pausas: {
        Row: {
          id: string
          cliente_id: string | null
          factura_id: string | null
          hasta: string | null
          motivo: string
          origen: string
          activa: boolean
          creada_por: string | null
          created_at: string
        }
        Insert: {
          id?: string
          cliente_id?: string | null
          factura_id?: string | null
          hasta?: string | null
          motivo: string
          origen: string
          activa?: boolean
          creada_por?: string | null
          created_at?: string
        }
        Update: {
          id?: string
          cliente_id?: string | null
          factura_id?: string | null
          hasta?: string | null
          motivo?: string
          origen?: string
          activa?: boolean
          creada_por?: string | null
          created_at?: string
        }
        Relationships: []
      }
      cobranza_plantillas: {
        Row: {
          id: string
          empresa_emisora_id: string | null
          paso: number
          asunto: string
          cuerpo: string
          copia_aprobadoras: boolean
          activo: boolean
          updated_at: string
        }
        Insert: {
          id?: string
          empresa_emisora_id?: string | null
          paso: number
          asunto: string
          cuerpo: string
          copia_aprobadoras?: boolean
          activo?: boolean
          updated_at?: string
        }
        Update: {
          id?: string
          empresa_emisora_id?: string | null
          paso?: number
          asunto?: string
          cuerpo?: string
          copia_aprobadoras?: boolean
          activo?: boolean
          updated_at?: string
        }
        Relationships: []
      }
      user_roles: {
        Row: {
          created_at: string | null
          id: string
          role: Database["public"]["Enums"]["user_role"]
          user_id: string
        }
        Insert: {
          created_at?: string | null
          id?: string
          role: Database["public"]["Enums"]["user_role"]
          user_id: string
        }
        Update: {
          created_at?: string | null
          id?: string
          role?: Database["public"]["Enums"]["user_role"]
          user_id?: string
        }
        Relationships: []
      }
    }
    Views: {
      v_cartera_facturas: {
        Row: {
          abonado: number | null
          anulada: boolean | null
          cliente_documento: string | null
          cliente_id: string | null
          cliente_nombre: string | null
          created_at: string | null
          dias_credito: number | null
          dias_mora: number | null
          edad_dias: number | null
          emisora: string | null
          empresa_emisora_id: string | null
          evento_id: string | null
          fecha_emision: string | null
          fecha_vencimiento: string | null
          id: string | null
          notas: string | null
          numero: string | null
          saldo: number | null
          tramo: string | null
          valor_total: number | null
        }
        Relationships: []
      }
      v_menaje_reservas_cal: {
        Row: {
          estado: string | null
          evento_id: string | null
          fecha_fin: string | null
          fecha_inicio: string | null
          items: Json | null
          nombre_evento: string | null
          reserva_id: string | null
        }
        Relationships: [
          {
            foreignKeyName: "menaje_reservas_evento_id_fkey"
            columns: ["evento_id"]
            isOneToOne: false
            referencedRelation: "eventos"
            referencedColumns: ["id"]
          },
        ]
      }
    }
    Functions: {
      assign_role: {
        Args: {
          target_role: Database["public"]["Enums"]["user_role"]
          target_user_id: string
        }
        Returns: undefined
      }
      cotizacion_has_active_share: {
        Args: { cot_id: string }
        Returns: boolean
      }
      create_cotizacion_with_versions: {
        Args: { p_payload: Json }
        Returns: string
      }
      create_ingrediente_with_proveedor: {
        Args: { p_payload: Json }
        Returns: string
      }
      despachar_menaje_desde_reserva: {
        Args: { p_evento_id: string; p_items: Json; p_reserva_id: string }
        Returns: string
      }
      ensure_event_from_version: {
        Args: {
          p_cotizacion_id: string
          p_cotizacion_version_id: string
          p_descripcion?: string
          p_fecha_evento: string
          p_nombre_evento: string
          p_ubicacion: string
        }
        Returns: string
      }
      fn_aceptar_propuesta: {
        Args: { p_token: string; p_version_id: string; p_nombre: string; p_documento: string; p_user_agent?: string }
        Returns: Json
      }
      fn_agregar_consumo: {
        Args: { p_evento_id: string; p_tipo: string; p_item_id: string | null; p_cantidad: number; p_concepto?: string | null; p_precio?: number | null; p_motivo?: string | null; p_ocurrido_at?: string | null; p_notas?: string | null }
        Returns: string
      }
      fn_agregar_invitados: {
        Args: { p_evento_id: string; p_invitados: number; p_notas?: string | null }
        Returns: Json
      }
      fn_alistamiento_detalle: {
        Args: { p_solicitud_id: string }
        Returns: Json
      }
      fn_asignar_encargado: {
        Args: { p_evento_id: string; p_user_id: string | null }
        Returns: undefined
      }
      fn_bandeja_bodega: {
        Args: never
        Returns: Json
      }
      fn_cambiar_estado_evento: {
        Args: { p_evento_id: string; p_nuevo: string; p_motivo?: string }
        Returns: undefined
      }
      fn_catalogo_consumos: {
        Args: { p_evento_id: string }
        Returns: Json
      }
      fn_comerciales: {
        Args: never
        Returns: { nombre: string; telefono: string | null; user_id: string }[]
      }
      fn_comparacion_conteos: {
        Args: { p_remision_id: string }
        Returns: Json
      }
      fn_confirmar_evento_factura: {
        Args: { p_id: string; p_evento_id: string }
        Returns: undefined
      }
      fn_conteo_detalle: {
        Args: { p_remision_id: string }
        Returns: Json
      }
      fn_conteos_pendientes: {
        Args: never
        Returns: Json
      }
      fn_cotizacion_publica: {
        Args: { p_token: string }
        Returns: Json
      }
      fn_descartar_factura_correo: {
        Args: { p_id: string; p_motivo: string }
        Returns: undefined
      }
      fn_emitir_remision: {
        Args: { p_solicitud_id: string; p_items: Json; p_entrega_nombre: string; p_recibe_nombre: string; p_recibe_documento: string; p_placa: string; p_firma_entrega: string; p_firma_recibe: string; p_foto_path?: string | null; p_observaciones?: string | null }
        Returns: Json
      }
      fn_envios_urgentes: {
        Args: never
        Returns: Json
      }
      fn_estado_conteos: {
        Args: { p_remision_id: string }
        Returns: Json
      }
      fn_firmar_acta: {
        Args: { p_evento_id: string; p_cliente_nombre: string; p_cliente_documento: string | null; p_firma: string; p_encargado_nombre: string; p_observaciones?: string | null }
        Returns: string
      }
      fn_generar_cuotas_evento: {
        Args: { p_evento_id: string }
        Returns: number
      }
      fn_guardar_alistamiento: {
        Args: { p_solicitud_id: string; p_menaje_id: string; p_cantidad: number; p_nota?: string | null }
        Returns: undefined
      }
      fn_impacto_cambio_evento: {
        Args: { p_evento_id: string; p_cambio: Json }
        Returns: Json
      }
      fn_importar_inventario: {
        Args: { p_filas: Json }
        Returns: Json
      }
      fn_inventario_movimiento_confirmar: {
        Args: { p_movimiento_id: string }
        Returns: {
          created_at: string
          estado: string
          evento_id: string | null
          factura_url: string | null
          fecha: string
          id: string
          notas: string | null
          proveedor: string | null
          tipo: string
        }
        SetofOptions: {
          from: "*"
          to: "inventario_movimientos"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      fn_inventario_movimiento_create_atomic: {
        Args: { p_confirmar?: boolean; p_payload: Json }
        Returns: {
          created_at: string
          estado: string
          evento_id: string | null
          factura_url: string | null
          fecha: string
          id: string
          notas: string | null
          proveedor: string | null
          tipo: string
        }
        SetofOptions: {
          from: "*"
          to: "inventario_movimientos"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      fn_inventario_movimiento_delete_con_reversa: {
        Args: { p_movimiento_id: string }
        Returns: undefined
      }
      fn_marcar_envio_urgente: {
        Args: { p_id: string; p_estado: string }
        Returns: undefined
      }
      fn_marcar_orden_comprada: {
        Args: { p_orden_id: string }
        Returns: string
      }
      fn_marcar_reembolso: {
        Args: { p_id: string }
        Returns: undefined
      }
      fn_marcar_solicitud_lista: {
        Args: { p_solicitud_id: string }
        Returns: Json
      }
      fn_menaje_disponible: {
        Args: { _evento_id?: string; _fin: string; _inicio: string }
        Returns: {
          categoria: string
          disponible: number
          id: string
          nombre: string
          reservado: number
          stock_total: number
          unidad: string
        }[]
      }
      fn_bulk_upsert_costos_proveedor: {
        Args: { p_payload: Json }
        Returns: Json
      }
      fn_mis_eventos: {
        Args: { p_fecha?: string | null; p_todos?: boolean }
        Returns: Json
      }
      fn_previa_invitados: {
        Args: { p_evento_id: string; p_invitados: number }
        Returns: Json
      }
      fn_registrar_compra_emergencia: {
        Args: { p_evento_id: string; p_descripcion: string; p_monto: number; p_causa: string; p_pagado_por: string; p_pago_empresa?: boolean; p_proveedor?: string | null; p_foto_path?: string | null }
        Returns: string
      }
      fn_registrar_conteo: {
        Args: { p_client_id: string; p_remision_id: string; p_tipo: string; p_items: Json; p_contado_nombre: string; p_cliente_nombre: string | null; p_firma_cliente: string | null; p_cliente_acepta: boolean; p_contado_at: string; p_observaciones?: string | null }
        Returns: Json
      }
      fn_registrar_incidente: {
        Args: { p_evento_id: string; p_descripcion: string; p_causa: string; p_responsable?: string | null; p_gravedad?: string; p_foto_path?: string | null }
        Returns: string
      }
      fn_reporte_facturacion_evento: {
        Args: { p_evento_id: string }
        Returns: Json
      }
      fn_reprogramar_evento: {
        Args: { p_evento_id: string; p_nueva_fecha: string; p_motivo: string }
        Returns: undefined
      }
      fn_resolver_aprobacion: {
        Args: { p_id: string; p_decision: string; p_comentario?: string }
        Returns: undefined
      }
      fn_resolver_factura_correo: {
        Args: { p_id: string; p_emisora: string; p_cliente: string | null; p_crear_cliente?: boolean }
        Returns: string
      }
      fn_resumen_acta: {
        Args: { p_evento_id: string }
        Returns: Json
      }
      fn_set_proveedor_principal: {
        Args: { p_ingrediente_id: string; p_proveedor_id: string }
        Returns: undefined
      }
      fn_solicitar_aprobacion: {
        Args: { p_tipo: string; p_entidad: string; p_entidad_id: string; p_motivo: string; p_payload?: Json; p_impacto?: Json }
        Returns: string
      }
      fn_solicitar_cambio_evento: {
        Args: { p_evento_id: string; p_cambio: Json; p_motivo: string }
        Returns: string
      }
      fn_solicitar_no_cobrar: {
        Args: { p_evento_id: string; p_menaje_id: string; p_cantidad: number; p_motivo: string }
        Returns: string
      }
      fn_total_version: {
        Args: { p_version_id: string }
        Returns: number
      }
      fn_update_version_cotizacion_atomic: {
        Args: { p_payload: Json }
        Returns: undefined
      }
      fn_conciliar_soporte_pago: {
        Args: {
          p_factura_id: string
          p_fecha?: string
          p_metodo?: string
          p_monto: number
          p_referencia?: string
          p_soporte_id: string
        }
        Returns: string
      }
      fn_cartera_importar: {
        Args: { p_payload: Json }
        Returns: Json
      }
      fn_cartera_resumen: {
        Args: { p_empresa_id?: string; p_fecha_corte?: string }
        Returns: Json
      }
      fn_cartera_tramo: {
        Args: { p_dias_credito?: number; p_edad_dias: number }
        Returns: string
      }
      fn_cartera_tramos_a_corte: {
        Args: { p_fecha_corte?: string }
        Returns: {
          edad_dias: number
          emisora: string
          numero: string
          saldo: number
          tramo: string
        }[]
      }
      fn_carga_publica_costo_directo: {
        Args: { p_costo: number; p_ingrediente_id: string; p_token: string }
        Returns: number
      }
      fn_carga_publica_datos: {
        Args: { p_token: string }
        Returns: Json
      }
      fn_carga_publica_insumo_crear: {
        Args: { p_nombre: string; p_token: string; p_unidad: string }
        Returns: Json
      }
      fn_carga_publica_proveedor_borrar: {
        Args: { p_id: string; p_token: string }
        Returns: undefined
      }
      fn_carga_publica_proveedor_guardar: {
        Args: { p_payload: Json; p_token: string }
        Returns: Json
      }
      fn_carga_publica_proveedor_principal: {
        Args: { p_ingrediente_id: string; p_proveedor_id: string; p_token: string }
        Returns: undefined
      }
      fn_carga_publica_menaje: {
        Args: { p_fila: Json; p_token: string }
        Returns: Json
      }
      fn_carga_publica_menaje_baja: {
        Args: { p_id: string; p_token: string }
        Returns: undefined
      }
      fn_carga_publica_receta: {
        Args: { p_items: Json; p_plato_id: string; p_token: string }
        Returns: undefined
      }
      fn_carga_publica_sin_insumos: {
        Args: { p_plato_ids: string[]; p_token: string; p_valor: boolean }
        Returns: number
      }
      fn_upsert_plato_ingredientes_atomic: {
        Args: { p_items: Json; p_plato_id: string }
        Returns: undefined
      }
      fn_validar_despacho: {
        Args: { p_evento_id: string }
        Returns: string
      }
      generate_comprobante_number: { Args: never; Returns: string }
      get_parametro: {
        Args: { p_clave: string; p_contexto?: Json }
        Returns: Json
      }
      has_any_role: {
        Args: { _roles: Database["public"]["Enums"]["user_role"][] }
        Returns: boolean
      }
      has_permiso: {
        Args: { _permiso: string }
        Returns: boolean
      }
      has_role: {
        Args: { _role: Database["public"]["Enums"]["user_role"] }
        Returns: boolean
      }
      list_cotizacion_audit: {
        Args: { p_cotizacion_id: string }
        Returns: {
          changed_at: string
          changed_by: string
          changed_by_email: string
          cotizacion_id: string
          cotizacion_version_id: string
          field: string
          id: string
          new_value: Json
          old_value: Json
          table_name: string
        }[]
      }
      list_users_with_roles: {
        Args: never
        Returns: {
          created_at: string
          email: string
          last_sign_in_at: string
          roles: Database["public"]["Enums"]["user_role"][]
          user_id: string
        }[]
      }
      log_cotizacion_change: {
        Args: {
          p_cotizacion_id: string
          p_field: string
          p_new: Json
          p_old: Json
          p_table: string
          p_version_id: string
        }
        Returns: undefined
      }
      registrar_compra_en_inventario: {
        Args: { p_evento_id: string; p_orden_id: string }
        Returns: string
      }
      registrar_devolucion_menaje: {
        Args: { p_evento_id: string; p_items: Json; p_reserva_id: string }
        Returns: string
      }
      revoke_role: {
        Args: {
          target_role: Database["public"]["Enums"]["user_role"]
          target_user_id: string
        }
        Returns: undefined
      }
      set_version_definitiva: {
        Args: { p_cotizacion_id: string; p_version_id: string }
        Returns: undefined
      }
    }
    Enums: {
      user_role: "admin" | "comercial" | "operaciones" | "cocina" | "finanzas" | "compras" | "produccion" | "bodega" | "logistica" | "personal" | "conductor" | "bodega_alimentos" | "gerencia"
    }
    CompositeTypes: {
      [_ in never]: never
    }
  }
}

type DatabaseWithoutInternals = Omit<Database, "__InternalSupabase">

type DefaultSchema = DatabaseWithoutInternals[Extract<keyof Database, "public">]

export type Tables<
  DefaultSchemaTableNameOrOptions extends
    | keyof (DefaultSchema["Tables"] & DefaultSchema["Views"])
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
        DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])
    : never = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
      DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])[TableName] extends {
      Row: infer R
    }
    ? R
    : never
  : DefaultSchemaTableNameOrOptions extends keyof (DefaultSchema["Tables"] &
        DefaultSchema["Views"])
    ? (DefaultSchema["Tables"] &
        DefaultSchema["Views"])[DefaultSchemaTableNameOrOptions] extends {
        Row: infer R
      }
      ? R
      : never
    : never

export type TablesInsert<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Insert: infer I
    }
    ? I
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
    ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
        Insert: infer I
      }
      ? I
      : never
    : never

export type TablesUpdate<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Update: infer U
    }
    ? U
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
    ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
        Update: infer U
      }
      ? U
      : never
    : never

export type Enums<
  DefaultSchemaEnumNameOrOptions extends
    | keyof DefaultSchema["Enums"]
    | { schema: keyof DatabaseWithoutInternals },
  EnumName extends DefaultSchemaEnumNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"]
    : never = never,
> = DefaultSchemaEnumNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"][EnumName]
  : DefaultSchemaEnumNameOrOptions extends keyof DefaultSchema["Enums"]
    ? DefaultSchema["Enums"][DefaultSchemaEnumNameOrOptions]
    : never

export type CompositeTypes<
  PublicCompositeTypeNameOrOptions extends
    | keyof DefaultSchema["CompositeTypes"]
    | { schema: keyof DatabaseWithoutInternals },
  CompositeTypeName extends PublicCompositeTypeNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"]
    : never = never,
> = PublicCompositeTypeNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"][CompositeTypeName]
  : PublicCompositeTypeNameOrOptions extends keyof DefaultSchema["CompositeTypes"]
    ? DefaultSchema["CompositeTypes"][PublicCompositeTypeNameOrOptions]
    : never

export const Constants = {
  public: {
    Enums: {
      user_role: ["admin", "comercial", "operaciones", "cocina", "finanzas", "compras", "produccion", "bodega", "logistica", "personal", "conductor", "bodega_alimentos", "gerencia"],
    },
  },
} as const

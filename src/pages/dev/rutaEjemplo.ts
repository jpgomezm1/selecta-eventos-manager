import type { ParadaHoja, RutaHoja } from "@/integrations/supabase/apiHojaRuta";

/** Datos de ejemplo [E2E] para la vista previa de desarrollo (no se usan en producción). */
const base: Omit<ParadaHoja, "id" | "orden" | "tipo" | "estado" | "lugar"> = {
  evento: null, evento_id: null, lat: 6.13, lng: -75.43,
  llegada_estimada: "2026-12-19T13:00:00Z", salida_estimada: "2026-12-19T13:30:00Z",
  en_ruta_at: null, llegada_real: null, salida_real: null, tiene_foto: false, tiene_firma: false,
  recibe_nombre: null, nota: null, viajes: 1, embalajes: 13, volumen_m3: 3,
  contacto: null, restricciones: null, carga: null, alimentos: null, remision: null,
};

export const rutaEjemplo: RutaHoja = {
  id: "r1", fecha: "2026-12-19", vehiculo: "Camión 1", placa: "SXT 123", es_apoyo: false, estado: "en_curso",
  salida: "2026-12-19T12:30:00Z", regreso: "2026-12-19T18:00:00Z", km: 64, avisos: [],
  paradas: [
    { ...base, id: "p1", orden: 1, tipo: "cargue", estado: "hecha", lugar: "Bodega Selecta", llegada_real: "2026-12-19T12:35:00Z", salida_real: "2026-12-19T13:05:00Z" },
    {
      ...base, id: "p2", orden: 2, tipo: "entrega_bodega", estado: "llego", evento: "Boda [E2E] Valentina & Andrés",
      lugar: "Hacienda Forest", llegada_estimada: "2026-12-19T14:00:00Z", salida_estimada: "2026-12-19T14:40:00Z", llegada_real: "2026-12-19T14:10:00Z",
      contacto: { cliente: "Valentina", telefono: "3001234567", encargado: "Catalina", encargado_telefono: "3017654321" },
      restricciones: { horario_cargue: { desde: "08:00", hasta: "12:00" }, acceso_camion: "Por la portería de servicio", tiene_cocina: true, notas: null, direccion: "Km 5 vía Llanogrande, Rionegro" },
      carga: [
        { nombre: "Plato base dorado 32 cm", cantidad: 130, categoria: "Vajilla", embalaje: "caja", embalajes: 7, ubicacion: "Estante A1" },
        { nombre: "Copa de vino tinto", cantidad: 130, categoria: "Cristalería", embalaje: "canasta", embalajes: 6, ubicacion: "Estante B1" },
        { nombre: "Mantel blanco 3 m", cantidad: 15, categoria: "Lencería", embalaje: "Suelto", embalajes: null, ubicacion: null },
      ],
      remision: { id: "rem1", numero: "R-0042", fecha: "2026-12-19T12:50:00Z", recibe: "Julio" },
    },
    {
      ...base, id: "p3", orden: 3, tipo: "entrega_cocina", estado: "pendiente", evento: "Cóctel [E2E] Altavista", lugar: "Club Campestre",
      llegada_estimada: "2026-12-19T16:00:00Z", contacto: { cliente: "Constructora", telefono: null, encargado: "Verónica", encargado_telefono: "3009998877" },
      restricciones: { horario_cargue: null, acceso_camion: null, tiene_cocina: false, notas: "Parqueadero de proveedores en el sótano", direccion: "Calle 16 Sur #34-50, El Poblado" },
      alimentos: { porciones: 120, cavas: 2, kg: 60, m3: 0.3 },
    },
    { ...base, id: "p4", orden: 4, tipo: "regreso", estado: "pendiente", lugar: "Base Selecta", llegada_estimada: "2026-12-19T18:00:00Z" },
  ],
};

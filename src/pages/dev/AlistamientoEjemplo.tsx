import { useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import AlistamientoPage from "@/pages/Alistamiento";
import type { ItemAlistamiento, SolicitudBodega } from "@/integrations/supabase/apiBodega";

const solicitud: SolicitudBodega = {
  id: "", evento_id: "e1", nombre_evento: "Boda [E2E] Valentina & Andrés", fecha_evento: "2026-12-19", fecha_salida: "2026-12-19",
  estado: "en_alistamiento", con_faltantes: false, items: 4, unidades: 405, embalajes: 21, volumen_m3: 3.1, peso_kg: 420,
};
const item = (o: Partial<ItemAlistamiento>): ItemAlistamiento => ({
  menaje_id: "m", nombre: "", tipo_bodega: "general", ubicacion: null, unidad: "unidad", cantidad_pedida: 0, embalaje: null,
  unidades_por_embalaje: null, embalajes: 0, cantidad_alistada: null, nota: null, stock_total: 500, directo: 0, ...o,
});
const items: ItemAlistamiento[] = [
  item({ menaje_id: "m1", nombre: "Plato base dorado 32 cm", ubicacion: "Estante A1", cantidad_pedida: 130, embalaje: "caja", unidades_por_embalaje: 20, embalajes: 7 }),
  item({ menaje_id: "m2", nombre: "Copa de vino tinto", ubicacion: "Estante B1", cantidad_pedida: 130, embalaje: "canasta", unidades_por_embalaje: 25, embalajes: 6, cantidad_alistada: 130 }),
  item({ menaje_id: "m3", nombre: "Tenedor de mesa", ubicacion: "Estante C2", cantidad_pedida: 130, embalaje: "bandeja", unidades_por_embalaje: 50, embalajes: 3, cantidad_alistada: 110, nota: "Faltan en bodega" }),
  item({ menaje_id: "m4", nombre: "Mantel blanco 3 m", cantidad_pedida: 15 }),
];

/** Vista previa del alistamiento con datos de ejemplo cargados en la caché (sin pedir nada a la base). */
export default function AlistamientoEjemplo() {
  const qc = useQueryClient();
  useState(() => {
    for (const [k, v] of [[["bodega-solicitud", ""], solicitud], [["bodega-alistamiento", ""], items], [["bodega-remision", ""], null]] as const) {
      qc.setQueryDefaults(k as unknown as string[], { staleTime: Infinity, retry: false });
      qc.setQueryData(k as unknown as string[], v);
    }
    return true;
  });
  return <AlistamientoPage />;
}

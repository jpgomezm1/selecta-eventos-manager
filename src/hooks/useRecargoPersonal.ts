import { useCallback, useMemo } from "react";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { rpc } from "@/integrations/supabase/rpc";
import type { CotizacionItemsState } from "@/types/cotizador";
import type { RecargoDetalle } from "@/lib/cotizacionPersonal";

type Linea = CotizacionItemsState["personal"][number];

const clave = (p: Linea) => `${p.personal_costo_id}|${p.cantidad}|${p.horas ?? ""}|${p.tarifa_estimada_por_persona}`;

/**
 * Recargo de ley del personal en vivo (decisión de JP, 21-dic): la base lo
 * calcula con la fecha, el horario y las reglas de recargo (fn_recargo_personal_cotizacion),
 * y al guardar lo vuelve a calcular el trigger, que es el que manda.
 * Devuelve `aplicar(items)`, que llena `recargo` y `recargo_detalle` de cada línea.
 */
export function useRecargoPersonal(
  fecha: string | null | undefined,
  horaInicio: string | null | undefined,
  horaFin: string | null | undefined,
  listas: CotizacionItemsState[],
) {
  const lineas = useMemo(() => {
    const m = new Map<string, Linea>();
    for (const it of listas) for (const p of it.personal) m.set(clave(p), p);
    return [...m.entries()];
  }, [listas]);

  const activo = !!fecha && !!horaFin && lineas.length > 0;
  const { data } = useQuery({
    queryKey: ["recargo-personal", fecha, horaInicio, horaFin, lineas.map(([k]) => k)],
    enabled: activo,
    placeholderData: keepPreviousData,
    staleTime: 60_000,
    queryFn: async () => {
      const filas = await rpc<Array<{ i: number; personal_costo_id: string; total: number; detalle: RecargoDetalle[] }>>(
        "fn_recargo_personal_cotizacion",
        {
          p_fecha: fecha,
          p_hora_inicio: horaInicio || null,
          p_hora_fin: horaFin,
          p_items: lineas.map(([, p], i) => ({
            i,
            personal_costo_id: p.personal_costo_id,
            cantidad: p.cantidad,
            horas: p.horas ?? null,
            tarifa: p.tarifa_estimada_por_persona,
          })),
        },
      );
      const out = new Map<string, { total: number; detalle: RecargoDetalle[] }>();
      for (const f of filas ?? []) {
        const k = lineas[Number(f.i)]?.[0];
        if (k) out.set(k, { total: Number(f.total) || 0, detalle: f.detalle ?? [] });
      }
      return out;
    },
  });

  return useCallback(
    (items: CotizacionItemsState): CotizacionItemsState => {
      if (!fecha || !horaFin) {
        return { ...items, personal: items.personal.map((p) => ({ ...p, recargo: 0, recargo_detalle: [] })) };
      }
      return {
        ...items,
        personal: items.personal.map((p) => {
          const r = data?.get(clave(p));
          return r ? { ...p, recargo: r.total, recargo_detalle: r.detalle } : p;
        }),
      };
    },
    [data, fecha, horaFin],
  );
}

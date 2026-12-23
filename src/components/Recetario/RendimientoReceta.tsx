import { useQuery } from "@tanstack/react-query";
import { rendimientoReceta } from "@/integrations/supabase/apiCocina";
import { formatFecha } from "@/lib/formato";

/** F2.3.5 · lo que la cocina ha aprendido de esta receta al producirla. */
export function RendimientoReceta({ recetaId }: { recetaId: string }) {
  const { data } = useQuery({ queryKey: ["rendimiento-receta", recetaId], queryFn: () => rendimientoReceta(recetaId) });
  if (!data || data.producciones === 0) {
    return <p className="text-xs text-muted-foreground">Todavía no hay producciones registradas de esta receta: el rendimiento real aparece después de la primera.</p>;
  }
  return (
    <section className="space-y-1 border-t border-border pt-5 text-sm">
      <h3 className="text-[15px] font-semibold text-foreground">Rendimiento real</h3>
      <p>
        {data.producciones} {data.producciones === 1 ? "producción" : "producciones"} · última {data.ultima ? formatFecha(data.ultima) : "—"}
      </p>
      {data.pesadas > 0 ? (
        <p className="text-muted-foreground">
          Rinde {data.rendimiento_pct != null ? `${String(data.rendimiento_pct).replace(".", ",")}%` : "—"} de lo planeado · merma{" "}
          {data.merma_pct != null ? `${String(data.merma_pct).replace(".", ",")}%` : "—"} ({data.pesadas} {data.pesadas === 1 ? "pesada" : "pesadas"})
          {data.minutos_prom != null && ` · ${data.minutos_prom} min por tanda`}
        </p>
      ) : (
        <p className="text-muted-foreground">El rinde se aprende solo de las tandas que se terminan con «Lo pesé»; todavía no hay ninguna.</p>
      )}
      <p className="text-muted-foreground">
        {data.minutos_mo_por_unidad != null
          ? `Mano de obra medida: ${String(data.minutos_mo_por_unidad).replace(".", ",")} min por porción (${data.tandas_cronometradas} ${data.tandas_cronometradas === 1 ? "tanda" : "tandas"} con cronómetro)`
          : "Mano de obra: sin tandas con cronómetro todavía."}
      </p>
      {data.porciones_aprendidas && <p className="text-xs text-primary">Las porciones de la receta se calcularon con la primera producción.</p>}
      {data.consumo_sin_stock > 0 && (
        <p className="text-xs text-warning">{data.consumo_sin_stock} consumo(s) de insumos sin stock en el inventario: revisar entradas.</p>
      )}
    </section>
  );
}

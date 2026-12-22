import { useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { AlertTriangle, Loader2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { useAuth } from "@/hooks/useAuth";
import { confirmarRecetaPlato } from "@/integrations/supabase/apiPlatoAPedido";
import { confirmar } from "@/lib/confirmar";
import { mensajeError } from "@/lib/errores";

/**
 * Plato a pedido de comercial: la receta la armó la IA. Producción revisa ingredientes, cantidades
 * y porciones (y los guarda si cambia algo) y la confirma aquí.
 */
export function RecetaPorConfirmar({ platoId, nombre, estimada }: { platoId: string; nombre: string; estimada?: boolean }) {
  const { roles } = useAuth();
  const qc = useQueryClient();
  const [guardando, setGuardando] = useState(false);
  const puede = roles.includes("admin") || roles.includes("produccion");

  const confirmarReceta = async () => {
    const ok = await confirmar({
      title: estimada ? `¿Las porciones de ${nombre} están bien?` : `¿Confirmar la receta de ${nombre}?`,
      description: "Confirmas que los ingredientes, las cantidades y las porciones son los de cocina. Si cambiaste algo, guárdalo antes.",
      confirmText: estimada ? "Sí, están bien" : "Confirmar receta",
    });
    if (!ok) return;
    setGuardando(true);
    try {
      await confirmarRecetaPlato(platoId);
      await Promise.all([
        qc.invalidateQueries({ queryKey: ["plato-detail", platoId] }),
        qc.invalidateQueries({ queryKey: ["platos-catalogo"] }),
      ]);
      toast.success("Receta confirmada");
    } catch (e) {
      toast.error("No se pudo confirmar", { description: mensajeError(e) });
    } finally {
      setGuardando(false);
    }
  };

  return (
    <div className="flex flex-wrap items-center gap-3 rounded-md border border-warning/40 bg-warning/5 p-3 text-sm">
      <AlertTriangle className="h-4 w-4 shrink-0 text-warning" />
      <p className="min-w-0 flex-1">
        {estimada ? (
          <>
            <span className="font-medium">Porciones estimadas.</span> Alguien las calculó sin cocina. Si la receta y las porciones están
            bien, confírmalas; si no, edítalas y guarda.
          </>
        ) : (
          <>
            <span className="font-medium">Receta por confirmar.</span> Comercial pidió este plato y la receta la armó la IA con lo
            que se compra. Cocina revisa ingredientes, cantidades y porciones.
          </>
        )}
      </p>
      {puede && (
        <Button size="sm" variant="outline" onClick={confirmarReceta} disabled={guardando}>
          {guardando && <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" />}
          {estimada ? "Sí, están bien" : "Confirmar receta"}
        </Button>
      )}
    </div>
  );
}

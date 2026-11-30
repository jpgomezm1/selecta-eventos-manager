import { AlertTriangle, RotateCw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { mensajeError } from "@/lib/errores";

/**
 * Lo que se muestra cuando una carga falla (F0.7.10). Una lista vacía por
 * error es peor que un error: parece que no hay datos.
 */
export function EstadoError({
  error,
  onRetry,
  titulo = "No se pudieron cargar los datos",
}: {
  error?: unknown;
  onRetry?: () => void;
  titulo?: string;
}) {
  return (
    <div role="alert" className="flex flex-col items-center justify-center gap-3 py-12 text-center">
      <AlertTriangle className="h-8 w-8 text-destructive" strokeWidth={1.5} />
      <div>
        <p className="font-medium text-foreground">{titulo}</p>
        {error != null && <p className="mt-1 max-w-md text-sm text-muted-foreground">{mensajeError(error)}</p>}
      </div>
      {onRetry && (
        <Button variant="outline" size="sm" onClick={onRetry}>
          <RotateCw className="mr-2 h-4 w-4" strokeWidth={1.75} />
          Reintentar
        </Button>
      )}
    </div>
  );
}

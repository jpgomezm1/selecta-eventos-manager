import { useEffect, useState } from "react";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { buttonVariants } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { _suscribirConfirmacion, type ConfirmOptions } from "@/lib/confirmar";

/**
 * Se monta una sola vez en App. Muestra las confirmaciones que pide
 * `confirmar()` desde cualquier parte (componentes, hooks, handlers).
 */
export function ConfirmHost() {
  const [pedido, setPedido] = useState<{ opts: ConfirmOptions; resolver: (v: boolean) => void } | null>(null);

  useEffect(() => _suscribirConfirmacion((opts, resolver) => setPedido({ opts, resolver })), []);

  const cerrar = (valor: boolean) => {
    pedido?.resolver(valor);
    setPedido(null);
  };
  const o = pedido?.opts;

  return (
    <AlertDialog open={pedido != null} onOpenChange={(abierto) => !abierto && cerrar(false)}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>{o?.title}</AlertDialogTitle>
          {o?.description && (
            <AlertDialogDescription asChild>
              <div className="whitespace-pre-line">{o.description}</div>
            </AlertDialogDescription>
          )}
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel onClick={() => cerrar(false)}>{o?.cancelText ?? "Cancelar"}</AlertDialogCancel>
          <AlertDialogAction
            onClick={() => cerrar(true)}
            className={cn(o?.destructive && buttonVariants({ variant: "destructive" }))}
          >
            {o?.confirmText ?? (o?.destructive ? "Eliminar" : "Confirmar")}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}

import { useEffect, useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { crearPedidoCliente } from "@/integrations/supabase/apiShare";
import { mensajeError } from "@/lib/errores";
import { formatNumero } from "@/lib/formato";
import { cn } from "@/lib/utils";
import {
  notaObligatoria,
  pedidoValido,
  TIPO_PEDIDO_LABEL,
  tiposPedidoPara,
  type TipoPedido,
} from "@/lib/pedidosCliente";
import { nombreLegible, type ItemPropuesta } from "@/lib/propuestaSecciones";

export interface ObjetivoPedido {
  /** null = pedido general ("agregar algo"). */
  item: ItemPropuesta | null;
  versionId: string | null;
  nombreOpcion: string | null;
}

/**
 * Formulario del cliente para pedir un cambio sobre un ítem (cambiar, quitar,
 * cantidad) o agregar algo. Lo guarda la base por el token del enlace.
 */
export function PedirCambioDialog({
  token,
  objetivo,
  onClose,
  onEnviado,
}: {
  token: string;
  objetivo: ObjetivoPedido | null;
  onClose: () => void;
  onEnviado: () => void;
}) {
  const item = objetivo?.item ?? null;
  const tipos = tiposPedidoPara(item ? item.tipo : "general");
  const [tipo, setTipo] = useState<TipoPedido>(tipos[0]);
  const [nota, setNota] = useState("");
  const [cantidad, setCantidad] = useState("");
  const [enviando, setEnviando] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Cada vez que se abre, el formulario arranca limpio.
  useEffect(() => {
    if (!objetivo) return;
    setTipo(tiposPedidoPara(objetivo.item ? objetivo.item.tipo : "general")[0]);
    setNota("");
    setCantidad(objetivo.item ? String(objetivo.item.cantidad) : "");
    setError(null);
  }, [objetivo]);

  const cantidadNum = cantidad.trim() === "" ? null : Number(cantidad.replace(",", "."));
  const listo = pedidoValido(tipo, nota, cantidadNum != null && Number.isFinite(cantidadNum) ? cantidadNum : null);

  const enviar = async () => {
    if (!objetivo) return;
    setEnviando(true);
    setError(null);
    try {
      await crearPedidoCliente(token, {
        versionId: objetivo.versionId,
        itemTipo: item ? item.tipo : "general",
        itemRef: item?.ref ?? null,
        itemNombre: item?.nombre ?? null,
        tipo,
        nota: nota.trim(),
        cantidad: tipo === "cantidad" ? cantidadNum : null,
      });
      toast.success("Recibimos tu pedido", { description: "Lo revisamos y te escribimos con la propuesta ajustada." });
      onEnviado();
      onClose();
    } catch (e) {
      setError(mensajeError(e));
    } finally {
      setEnviando(false);
    }
  };

  const titulo = item ? `Pedir un cambio: ${nombreLegible(item.nombre)}` : "¿Quieres agregar algo?";

  return (
    <Dialog open={!!objetivo} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-h-[90svh] overflow-y-auto sm:max-w-md">
        <DialogHeader>
          <DialogTitle className="pr-6 leading-snug">{titulo}</DialogTitle>
          <DialogDescription>
            {item
              ? `Cuéntanos qué te gustaría${objetivo?.nombreOpcion ? ` en la ${objetivo.nombreOpcion}` : ""}. Tu comercial lo revisa y te envía la propuesta ajustada.`
              : "Un plato, una bebida, un servicio… Cuéntanos y lo sumamos a la propuesta."}
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-4">
          {tipos.length > 1 && (
            <fieldset className="space-y-2">
              <legend className="text-sm font-medium text-foreground">¿Qué quieres hacer?</legend>
              <div className="grid gap-2">
                {tipos.map((t) => (
                  <label
                    key={t}
                    className={cn(
                      "flex min-h-[44px] cursor-pointer items-center gap-3 rounded-md border px-3 text-sm transition-colors",
                      tipo === t ? "border-primary bg-primary/5 text-foreground" : "border-border text-foreground hover:bg-muted"
                    )}
                  >
                    <input
                      type="radio"
                      name="tipo-pedido"
                      value={t}
                      checked={tipo === t}
                      onChange={() => setTipo(t)}
                      className="h-4 w-4 accent-[hsl(var(--primary))]"
                    />
                    {TIPO_PEDIDO_LABEL[t]}
                  </label>
                ))}
              </div>
            </fieldset>
          )}

          {tipo === "cantidad" && item && (
            <div className="space-y-2">
              <Label htmlFor="pedido-cantidad">Cantidad que necesitas</Label>
              <Input
                id="pedido-cantidad"
                inputMode="decimal"
                value={cantidad}
                onChange={(e) => setCantidad(e.target.value)}
              />
              <p className="text-xs text-muted-foreground">Hoy está en {formatNumero(item.cantidad)}.</p>
            </div>
          )}

          <div className="space-y-2">
            <Label htmlFor="pedido-nota">
              {notaObligatoria(tipo) ? "Nota *" : "Nota (opcional)"}
            </Label>
            <Textarea
              id="pedido-nota"
              rows={4}
              maxLength={1000}
              value={nota}
              onChange={(e) => setNota(e.target.value)}
              placeholder={
                tipo === "agregar"
                  ? "Ej.: una estación de café para 80 personas"
                  : tipo === "cambiar"
                    ? "Ej.: preferimos una opción vegetariana"
                    : tipo === "quitar"
                      ? "Si quieres, cuéntanos por qué"
                      : "Algo más que debamos saber"
              }
            />
          </div>

          {error && (
            <p role="alert" className="text-sm text-destructive">
              {error}
            </p>
          )}
        </div>

        <DialogFooter className="gap-2 sm:gap-0">
          <Button variant="outline" onClick={onClose}>
            Volver
          </Button>
          <Button onClick={enviar} disabled={enviando || !listo}>
            {enviando ? "Enviando…" : "Enviar pedido"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

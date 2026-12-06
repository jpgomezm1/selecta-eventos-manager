import { Switch } from "@/components/ui/switch";
import { Label } from "@/components/ui/label";

/** Menaje incluido en el precio o cobrado aparte, para la opción que se está editando (A9). */
export function MenajeIncluidoSwitch({
  incluido,
  onChange,
}: {
  incluido: boolean;
  onChange: (incluido: boolean) => void;
}) {
  return (
    <div className="mb-4 flex items-start gap-3 rounded-lg border bg-card p-3">
      <Switch id="menaje-incluido" checked={incluido} onCheckedChange={onChange} className="mt-0.5" />
      <div className="space-y-0.5">
        <Label htmlFor="menaje-incluido" className="cursor-pointer">
          {incluido ? "Menaje incluido en el precio" : "Menaje cobrado aparte"}
        </Label>
        <p className="text-sm text-muted-foreground">
          {incluido
            ? "El menaje de esta opción no suma al total: en la propuesta sale como «Incluido». Lo que se pierda o se rompa se cobra igual, al costo de reposición."
            : "Cada artículo se cobra al precio de alquiler. Actívalo si el menaje va incluido en el precio de la comida."}
        </p>
      </div>
    </div>
  );
}

import { listListasPrecio } from "@/integrations/supabase/apiListasPrecio";
import { useQuery } from "@tanstack/react-query";
import { MODO_IVA_LABEL, type ModoIva } from "@/lib/impuestos";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { useParametro } from "@/hooks/useParametro";

import type { CondicionesPago } from "@/lib/condicionesPago";

/**
 * Condiciones de pago del cliente (F0.5.3). Los campos vacíos usan los
 * parámetros generales; salirse de ellas en un evento pide aprobación.
 */
export function CondicionesPagoFields({
  value,
  onChange,
}: {
  value: CondicionesPago;
  onChange: (v: CondicionesPago) => void;
}) {
  const pctDefecto = useParametro("anticipo_pct", 30);
  const diasAnticipo = useParametro("anticipo_dias_limite", 5);
  const diasSaldo = useParametro("saldo_dias_antes", 3);
  const plazo = useParametro("plazo_credito_dias", 30);
  const { data: listas = [] } = useQuery({ queryKey: ["listas-precio"], queryFn: listListasPrecio });
  const set = (k: keyof CondicionesPago) => (v: string) => onChange({ ...value, [k]: v });
  const campo = (k: keyof CondicionesPago, label: string, placeholder: string, sufijo: string) => (
    <div className="space-y-1.5">
      <Label htmlFor={`cp-${k}`} className="text-xs">
        {label}
      </Label>
      <div className="flex items-center gap-2">
        <Input
          id={`cp-${k}`}
          inputMode="numeric"
          className="h-9"
          placeholder={placeholder}
          value={value[k]}
          onChange={(e) => set(k)(e.target.value)}
        />
        <span className="shrink-0 text-xs text-muted-foreground">{sufijo}</span>
      </div>
    </div>
  );

  return (
    <fieldset className="space-y-3 rounded-md border border-border p-3">
      <legend className="px-1 text-sm font-medium">Condiciones de pago</legend>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <div className="space-y-1.5">
          <Label htmlFor="cp-modalidad" className="text-xs">
            Modalidad
          </Label>
          <Select value={value.modalidad_pago} onValueChange={(v) => set("modalidad_pago")(v)}>
            <SelectTrigger id="cp-modalidad" className="h-9">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="anticipo">Anticipo y saldo</SelectItem>
              <SelectItem value="prepago">Pago total antes del evento</SelectItem>
              <SelectItem value="sin_pago_sin_evento">Sin pago no hay evento</SelectItem>
              <SelectItem value="credito">Crédito</SelectItem>
            </SelectContent>
          </Select>
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="cp-control" className="text-xs">
            Si debe al despachar
          </Label>
          <Select value={value.control_despacho} onValueChange={(v) => set("control_despacho")(v)}>
            <SelectTrigger id="cp-control" className="h-9">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="ninguno">No hacer nada</SelectItem>
              <SelectItem value="alerta">Avisar</SelectItem>
              <SelectItem value="bloqueo">Bloquear (se levanta con aprobación)</SelectItem>
            </SelectContent>
          </Select>
        </div>
        {value.modalidad_pago === "anticipo" && (
          <>
            {campo("pct_anticipo", "Anticipo", String(pctDefecto), "%")}
            {campo("dias_limite_anticipo", "Plazo del anticipo", String(diasAnticipo), "días tras aprobar")}
            {campo("dias_limite_saldo", "Saldo", String(diasSaldo), "días antes del evento")}
          </>
        )}
        {(value.modalidad_pago === "prepago" || value.modalidad_pago === "sin_pago_sin_evento") &&
          campo("dias_limite_anticipo", "Plazo del pago", String(diasAnticipo), "días tras aprobar")}
        {value.modalidad_pago === "credito" && (
          <>
            {campo("plazo_credito", "Plazo", String(plazo), "días después del evento")}
            {campo("cupo_credito", "Cupo de crédito", "Sin cupo definido", "$")}
          </>
        )}
      </div>
      <div className="space-y-1.5">
        <Label htmlFor="cp-lista" className="text-xs">
          Lista de precios
        </Label>
        <Select value={value.lista_precio_id || "portafolio"} onValueChange={(v) => set("lista_precio_id")(v === "portafolio" ? "" : v)}>
          <SelectTrigger id="cp-lista" className="h-9">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="portafolio">Portafolio (sin descuento)</SelectItem>
            {listas.filter((l) => l.activa).map((l) => (
              <SelectItem key={l.id} value={l.id}>{`${l.nombre} (−${l.pct_descuento}%)`}</SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>
      <div className="space-y-1.5">
        <Label htmlFor="cp-iva" className="text-xs">
          IVA en sus propuestas
        </Label>
        <Select value={value.modo_iva || "por_defecto"} onValueChange={(v) => set("modo_iva")(v === "por_defecto" ? "" : v)}>
          <SelectTrigger id="cp-iva" className="h-9">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="por_defecto">Por defecto (IVA sumado, solo indicado)</SelectItem>
            {(Object.keys(MODO_IVA_LABEL) as ModoIva[]).map((m) => (
              <SelectItem key={m} value={m}>{MODO_IVA_LABEL[m]}</SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>
      <p className="text-xs text-muted-foreground">
        Los campos vacíos usan los valores generales de Parámetros.
      </p>
    </fieldset>
  );
}

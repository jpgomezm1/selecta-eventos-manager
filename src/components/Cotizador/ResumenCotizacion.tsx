import { desgloseIva, type ModoIva } from "@/lib/impuestos";
import { formatCOP } from "@/lib/formato";
import { totalTerceros } from "@/lib/terceros";
import { useEffect, useState } from "react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Separator } from "@/components/ui/separator";
import { Progress } from "@/components/ui/progress";
import {
  Trash2,
  Tent,
  Plus,
  Minus,
  Save,
  Calculator,
  Users,
  Utensils,
  Truck,
  ChefHat,
  Package,
  MapPin,
  AlertCircle,
  Sparkles,
  TrendingUp,
  BarChart3,
  RotateCcw,
} from "lucide-react";
import type { CotizacionItemsState } from "@/types/cotizador";
import { cn } from "@/lib/utils";
import { nombrePersonal, precioPorPersona, recargoPersonal, subtotalPersonal, textoRecargo, totalPersonal } from "@/lib/cotizacionPersonal";

type Props = {
  invitados: number;
  items: CotizacionItemsState;
  total: number;
  subtotales: { platos: number; personal: number; transportes: number; menaje: number };
  lugarCosto?: number;
  onQtyChange: (tipo: keyof CotizacionItemsState, id: string, qty: number) => void;
  onRemove: (tipo: keyof CotizacionItemsState, id: string) => void;
  /** Override manual del total. NULL/undefined = usar `total` calculado. */
  totalOverride?: number | null;
  /** Si está presente, el admin puede asignar/quitar el override desde la UI. */
  onTotalOverrideChange?: (value: number | null) => void;
  onGuardar: () => void;
  guardando: boolean;
  fullWidth?: boolean;
  /** QA 21-dic (hallazgo 10): cómo va el IVA, para mostrar lo que paga el cliente. */
  modoIva?: ModoIva;
  ivaPct?: number;
};

const SECTION_CONFIG = {
  platos: { icon: Utensils, label: "Platos y menú" },
  personal: { icon: ChefHat, label: "Personal de servicio" },
  transportes: { icon: Truck, label: "Logística y transporte" },
  menaje: { icon: Package, label: "Menaje y alquiler" },
};

type SectionItem = {
  tipo: keyof CotizacionItemsState;
  id: string;
  nombre: string;
  precio: number;
  cantidad: number;
  subtotal: number;
};

export function ResumenCotizacion({
  invitados,
  items,
  total,
  subtotales,
  lugarCosto = 0,
  onQtyChange,
  onRemove,
  totalOverride,
  onTotalOverrideChange,
  onGuardar,
  guardando,
  fullWidth = false,
  modoIva,
  ivaPct = 19,
}: Props) {
  const totalItems = items.platos.length + items.personal.length + items.transportes.length + (items.menaje ?? []).length;
  const totalQuantity = [
    ...items.platos.map(p => p.cantidad),
    ...items.personal.map(p => p.cantidad),
    ...items.transportes.map(t => t.cantidad),
    ...(items.menaje ?? []).map(m => m.cantidad)
  ].reduce((sum, qty) => sum + qty, 0);

  // El total efectivo es el override (si admin lo asignó) o el calculado.
  // La distribución de costos sigue mostrando los porcentajes contra el
  // calculado para que el desglose interno tenga sentido.
  const totalEfectivo = totalOverride != null ? totalOverride : total;
  const totalAjustado = totalOverride != null && totalOverride !== total;
  const canEditTotal = !!onTotalOverrideChange;

  const costPerGuest = invitados > 0 ? totalEfectivo / invitados : 0;
  const hasItems = totalItems > 0;

  // Decisión de JP (21-dic): el recargo de ley del personal se cobra y va en una línea aparte.
  const recargo = recargoPersonal(items.personal);

  const platosPercentage = total > 0 ? (subtotales.platos / total) * 100 : 0;
  const personalPercentage = total > 0 ? (subtotales.personal / total) * 100 : 0;
  const transportesPercentage = total > 0 ? (subtotales.transportes / total) * 100 : 0;
  const menajePercentage = total > 0 ? ((subtotales.menaje ?? 0) / total) * 100 : 0;
  const lugarPercentage = total > 0 ? (lugarCosto / total) * 100 : 0;

  const sections = [
    {
      key: "platos" as const,
      ...SECTION_CONFIG.platos,
      items: items.platos.map(p => ({
        tipo: "platos" as const,
        id: p.plato_id,
        nombre: p.nombre,
        precio: p.precio_unitario,
        cantidad: p.cantidad,
        subtotal: p.cantidad * p.precio_unitario
      })),
      subtotal: subtotales.platos,
      percentage: platosPercentage
    },
    {
      key: "personal" as const,
      ...SECTION_CONFIG.personal,
      items: items.personal.map(p => ({
        tipo: "personal" as const,
        id: p.personal_costo_id,
        nombre: nombrePersonal(p),
        precio: precioPorPersona(p),
        cantidad: p.cantidad,
        subtotal: subtotalPersonal(p)
      })),
      subtotal: subtotales.personal,
      percentage: personalPercentage
    },
    {
      key: "transportes" as const,
      ...SECTION_CONFIG.transportes,
      items: items.transportes.map(t => ({
        tipo: "transportes" as const,
        id: t.transporte_id,
        nombre: t.lugar,
        precio: t.tarifa_unitaria,
        cantidad: t.cantidad,
        subtotal: t.cantidad * t.tarifa_unitaria
      })),
      subtotal: subtotales.transportes,
      percentage: transportesPercentage
    },
    {
      key: "menaje" as const,
      ...SECTION_CONFIG.menaje,
      items: (items.menaje ?? []).map(m => ({
        tipo: "menaje" as const,
        id: m.menaje_id,
        nombre: m.nombre,
        precio: m.precio_alquiler,
        cantidad: m.cantidad,
        subtotal: m.cantidad * m.precio_alquiler
      })),
      subtotal: subtotales.menaje ?? 0,
      percentage: menajePercentage
    }
  ].filter(section => section.items.length > 0);

  const renderItemRow = (item: SectionItem) => (
    <div
      key={`${item.tipo}-${item.id}`}
      className="bg-card rounded-md p-4 border border-border hover:shadow-[var(--shadow-soft)] transition-all duration-200 flex flex-col gap-2"
    >
      <div className="flex items-start justify-between gap-2">
        <h4 className="font-medium text-foreground break-words flex-1">
          {item.nombre}
        </h4>
        <Button aria-label="Eliminar"
          variant="ghost"
          size="sm"
          onClick={() => onRemove(item.tipo, item.id)}
          className="h-7 w-7 p-0 shrink-0 text-muted-foreground hover:text-destructive"
        >
          <Trash2 className="h-3 w-3" />
        </Button>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2 min-w-0">
        <div className="flex items-baseline gap-1 text-sm text-muted-foreground tabular-nums min-w-0">
          <span className="truncate">${item.precio.toLocaleString("es-CO")}</span>
          <span>×</span>
          <span>{item.cantidad}</span>
        </div>

        <div className="flex items-center space-x-1 bg-muted/40 rounded-md p-1 shrink-0">
          <Button aria-label="Restar uno"
            variant="ghost"
            size="sm"
            onClick={() => onQtyChange(item.tipo, item.id, Math.max(1, item.cantidad - 1))}
            className="h-7 w-7 p-0 hover:bg-card"
          >
            <Minus className="h-3 w-3" />
          </Button>

          <Input
            type="number"
            min={1}
            value={item.cantidad}
            onChange={(e) => onQtyChange(item.tipo, item.id, Math.max(1, Number(e.target.value)))}
            className="w-14 h-7 text-center text-sm border-0 bg-transparent focus:bg-card focus:border focus:border-border tabular-nums"
          />

          <Button aria-label="Sumar uno"
            variant="ghost"
            size="sm"
            onClick={() => onQtyChange(item.tipo, item.id, item.cantidad + 1)}
            className="h-7 w-7 p-0 hover:bg-card"
          >
            <Plus className="h-3 w-3" />
          </Button>
        </div>

        <div className="font-semibold text-right text-primary tabular-nums shrink-0">
          ${item.subtotal.toLocaleString("es-CO")}
        </div>
      </div>
    </div>
  );

  return (
    <Card className={cn(!fullWidth && "sticky top-4")}>
      <CardHeader className="pb-4 border-b border-border">
        <div className="flex items-center justify-between">
          <div className="flex items-center space-x-3">
            <Calculator className="h-5 w-5 text-primary" strokeWidth={1.75} />
            <div>
              <CardTitle className="font-serif text-foreground text-lg">Resumen de cotización</CardTitle>
              <p className="text-muted-foreground text-sm">Detalles y totales</p>
            </div>
          </div>

          {hasItems && (
            <Badge variant="outline" className="font-normal tabular-nums">
              {totalItems} elementos
            </Badge>
          )}
        </div>

        <div className="grid grid-cols-2 gap-3 mt-4">
          <div className="text-center p-3 bg-muted/40 rounded-md border border-border">
            <div className="flex items-center justify-center mb-1">
              <Users className="h-4 w-4 text-muted-foreground" strokeWidth={1.75} />
            </div>
            <div className="font-semibold text-foreground tabular-nums">{invitados}</div>
            <div className="kicker text-muted-foreground">Invitados</div>
          </div>

          <div className="text-center p-3 bg-muted/40 rounded-md border border-border">
            <div className="flex items-center justify-center mb-1">
              <TrendingUp className="h-4 w-4 text-muted-foreground" strokeWidth={1.75} />
            </div>
            <div className="font-semibold text-foreground tabular-nums">
              ${costPerGuest.toLocaleString("es-CO")}
            </div>
            <div className="kicker text-muted-foreground">Por invitado</div>
          </div>
        </div>
      </CardHeader>

      <CardContent className="p-6 space-y-6">
        {!hasItems ? (
          <div className="text-center py-12 space-y-4">
            <Sparkles className="h-8 w-8 mx-auto text-muted-foreground" strokeWidth={1.5} />
            <div>
              <h3 className="font-serif text-lg text-foreground mb-1">Comienza tu cotización</h3>
              <p className="text-muted-foreground text-sm">
                Selecciona elementos desde las pestañas para ver el resumen aquí
              </p>
            </div>
          </div>
        ) : (
          <>
            {/* Distribución de costos */}
            <div className="space-y-3">
              <div className="flex items-center justify-between">
                <h4 className="font-semibold text-foreground flex items-center gap-2">
                  <BarChart3 className="h-4 w-4 text-muted-foreground" strokeWidth={1.75} />
                  Distribución de costos
                </h4>
                <span className="text-sm text-muted-foreground tabular-nums">{totalQuantity} {totalQuantity === 1 ? "ítem" : "ítems"}</span>
              </div>

              <div className="space-y-2">
                {sections.map((section) => (
                  <div key={section.key} className="flex items-center gap-3">
                    <section.icon className="h-4 w-4 text-muted-foreground" strokeWidth={1.75} />
                    <div className="flex-1">
                      <div className="flex justify-between text-sm mb-1">
                        <span className="font-medium text-foreground">{section.label}</span>
                        <span className="text-muted-foreground tabular-nums">{section.percentage.toLocaleString("es-CO", { maximumFractionDigits: 1 })} %</span>
                      </div>
                      <Progress value={section.percentage} className="h-1.5" />
                    </div>
                    <span className="text-sm font-semibold text-primary tabular-nums">
                      ${section.subtotal.toLocaleString("es-CO")}
                    </span>
                  </div>
                ))}
                {totalTerceros(items) > 0 && (
                  <div className="flex items-center gap-3">
                    <Tent className="h-4 w-4 text-muted-foreground" strokeWidth={1.75} />
                    <div className="flex-1">
                      <div className="flex justify-between text-sm mb-1">
                        <span className="font-medium text-foreground">Servicios de terceros</span>
                        <span className="text-muted-foreground tabular-nums">
                          {(total > 0 ? (totalTerceros(items) / total) * 100 : 0).toLocaleString("es-CO", { maximumFractionDigits: 1 })} %
                        </span>
                      </div>
                      <Progress value={total > 0 ? (totalTerceros(items) / total) * 100 : 0} className="h-1.5" />
                    </div>
                    <span className="text-sm font-semibold text-primary tabular-nums">{formatCOP(totalTerceros(items))}</span>
                  </div>
                )}
                {lugarCosto > 0 && (
                  <div className="flex items-center gap-3">
                    <MapPin className="h-4 w-4 text-muted-foreground" strokeWidth={1.75} />
                    <div className="flex-1">
                      <div className="flex justify-between text-sm mb-1">
                        <span className="font-medium text-foreground">Lugar del evento</span>
                        <span className="text-muted-foreground tabular-nums">{lugarPercentage.toLocaleString("es-CO", { maximumFractionDigits: 1 })} %</span>
                      </div>
                      <Progress value={lugarPercentage} className="h-1.5" />
                    </div>
                    <span className="text-sm font-semibold text-primary tabular-nums">
                      ${lugarCosto.toLocaleString("es-CO")}
                    </span>
                  </div>
                )}
              </div>
            </div>

            <Separator />

            {/* Elementos por sección */}
            <div className="space-y-6">
              {sections.map((section) => (
                <div key={section.key} className="space-y-3">
                  <div className="flex items-center justify-between p-3 rounded-md border border-border bg-muted/40">
                    <div className="flex items-center space-x-2">
                      <section.icon className="h-4 w-4 text-primary" strokeWidth={1.75} />
                      <h4 className="font-semibold text-foreground">
                        {section.label}
                      </h4>
                      <Badge variant="outline" className="text-xs font-normal tabular-nums">
                        {section.items.length}
                      </Badge>
                    </div>

                    <div className="font-semibold text-primary tabular-nums">
                      ${section.subtotal.toLocaleString("es-CO")}
                    </div>
                  </div>

                  <div className={cn(
                    "space-y-2",
                    fullWidth && "grid grid-cols-1 md:grid-cols-2 gap-3 space-y-0"
                  )}>
                    {section.items.map(item => renderItemRow(item))}
                    {section.key === "personal" && recargo > 0 && (
                      <div className="bg-card rounded-md p-4 border border-border flex flex-col gap-1">
                        <div className="flex items-start justify-between gap-2">
                          <h4 className="font-medium text-foreground">Recargo de ley</h4>
                          <span className="font-semibold text-primary tabular-nums shrink-0">{formatCOP(recargo)}</span>
                        </div>
                        <p className="text-[12.5px] text-muted-foreground">
                          Personal por hora en noche, domingo o festivo: {textoRecargo(items.personal.map((p) => p.recargo_detalle))}. Sale de la fecha y el horario del evento.
                        </p>
                      </div>
                    )}
                  </div>
                </div>
              ))}
            </div>

            <Separator />

            {/* Total final */}
            <div className="space-y-4">
              <div className="rounded-md p-6 border border-border">
                <div className="flex items-center justify-between mb-2">
                  <div className="kicker text-muted-foreground">Total de la cotización</div>
                  {totalAjustado && (
                    <Badge
                      variant="outline"
                      className="border-warning-soft bg-warning-tint text-[10px] font-medium uppercase tracking-[0.12em] text-warning"
                    >
                      Total ajustado
                    </Badge>
                  )}
                </div>

                {canEditTotal ? (
                  <div className="mb-2 flex items-baseline gap-2">
                    <span
                      className={cn(
                        "font-serif font-semibold text-primary tabular-nums",
                        fullWidth ? "text-4xl" : "text-3xl"
                      )}
                    >
                      $
                    </span>
                    <TotalInput
                      value={totalEfectivo}
                      sugerido={total}
                      onCommit={(next) => {
                        // Override $0 es intencional (admin lo confirma con un dialog
                        // aparte); el caso "limpiar override" solo aplica con next>0.
                        if (next === 0) {
                          onTotalOverrideChange?.(0);
                          return;
                        }
                        onTotalOverrideChange?.(next === total ? null : next);
                      }}
                      bigText={fullWidth}
                    />
                    {totalAjustado && (
                      <button
                        type="button"
                        onClick={() => onTotalOverrideChange?.(null)}
                        className="ml-1 inline-flex items-center gap-1 text-[12px] text-muted-foreground hover:text-foreground"
                        title={`Restaurar al total calculado $${total.toLocaleString("es-CO")}`}
                      >
                        <RotateCcw className="h-3.5 w-3.5" />
                        <span className="line-through tabular-nums">
                          ${total.toLocaleString("es-CO")}
                        </span>
                      </button>
                    )}
                  </div>
                ) : (
                  <div
                    className={cn(
                      "font-serif font-semibold text-primary tabular-nums mb-2",
                      fullWidth ? "text-4xl" : "text-3xl"
                    )}
                  >
                    ${totalEfectivo.toLocaleString("es-CO")}
                    {totalAjustado && (
                      <span className="ml-3 text-[12px] font-normal text-muted-foreground">
                        sugerido <span className="line-through">${total.toLocaleString("es-CO")}</span>
                      </span>
                    )}
                  </div>
                )}

                {modoIva && (() => {
                  const d = desgloseIva(totalEfectivo, modoIva, ivaPct);
                  const texto =
                    modoIva === "sumado_visible" || modoIva === "sumado_indicado"
                      ? `+ IVA ${ivaPct} % (${formatCOP(d.iva)}) · el cliente paga ${formatCOP(d.total)}`
                      : modoIva === "incluido"
                        ? `IVA incluido: base ${formatCOP(d.base)} + IVA ${formatCOP(d.iva)}`
                        : "Sin IVA: el cliente paga este total";
                  return <p className="mb-2 text-[13px] font-medium text-foreground tabular-nums">{texto}</p>;
                })()}
                <div className="flex items-center justify-between text-sm text-muted-foreground">
                  <span>
                    {totalAjustado ? "Total manual" : "Cálculo en tiempo real"}
                  </span>
                  <span className="tabular-nums">
                    {invitados > 0 && `$${formatMiles(Math.round(costPerGuest))} por invitado`}
                  </span>
                </div>

                {totalAjustado && totalEfectivo === 0 && (
                  <div className="mt-3 flex items-start gap-2 rounded-md border border-warning-soft bg-warning-tint px-3 py-2">
                    <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-warning" strokeWidth={1.75} />
                    <span className="text-[12.5px] leading-snug text-warning">
                      El total quedó en $0. Confirma que es intencional antes de guardar — el cliente verá $0 en la propuesta.
                    </span>
                  </div>
                )}
              </div>

            </div>
          </>
        )}

        {/* Botón de guardar */}
        <Button
          className="w-full h-11 font-semibold"
          onClick={onGuardar}
          disabled={guardando || !hasItems}
        >
          {guardando ? (
            <div className="flex items-center space-x-2">
              <div className="animate-spin rounded-full h-4 w-4 border-2 border-primary-foreground border-t-transparent" />
              <span>Guardando...</span>
            </div>
          ) : (
            <div className="flex items-center space-x-2">
              <Save className="h-4 w-4" strokeWidth={1.75} />
              <span>Guardar cotización</span>
            </div>
          )}
        </Button>

      </CardContent>
    </Card>
  );
}

/**
 * Input controlado para el total override. Mantiene su propia copia editable
 * y solo propaga al padre en blur o Enter — evita re-renders mientras el
 * admin está escribiendo (que perderían el foco). El draft se reformatea con
 * separadores de miles colombianos (`.`) en cada keystroke para que sea
 * legible mientras se escribe (ej. al tipear "8000000" se ve "8.000.000").
 */
function formatMiles(n: number): string {
  // es-CO usa `.` como separador de miles. Sin decimales para totales en COP.
  return new Intl.NumberFormat("es-CO", { maximumFractionDigits: 0 }).format(n);
}

function parseMiles(s: string): number | null {
  // Limpiamos cualquier caracter no numérico (puntos, comas, espacios) y
  // parseamos. Si quedan dígitos válidos devolvemos el número, sino null.
  const digits = s.replace(/[^\d]/g, "");
  if (!digits) return null;
  const n = Number(digits);
  return Number.isFinite(n) ? n : null;
}

function TotalInput({
  value,
  sugerido,
  onCommit,
  bigText,
}: {
  value: number;
  sugerido: number;
  onCommit: (next: number) => void;
  bigText: boolean;
}) {
  const [draft, setDraft] = useState(formatMiles(value));

  useEffect(() => {
    setDraft(formatMiles(value));
  }, [value]);

  const commit = () => {
    const parsed = parseMiles(draft);
    if (parsed != null && parsed >= 0 && parsed !== value) {
      onCommit(parsed);
    } else {
      setDraft(formatMiles(value));
    }
  };

  return (
    <Input
      type="text"
      inputMode="numeric"
      value={draft}
      onChange={(e) => {
        // Reformateamos en tiempo real para mostrar separadores de miles
        // mientras el admin escribe. Si el campo quedó vacío permitimos el
        // string vacío para que pueda borrar todo y empezar de cero.
        const parsed = parseMiles(e.target.value);
        setDraft(parsed == null ? "" : formatMiles(parsed));
      }}
      onBlur={commit}
      onKeyDown={(e) => {
        if (e.key === "Enter") (e.target as HTMLInputElement).blur();
        if (e.key === "Escape") {
          setDraft(formatMiles(value));
          (e.target as HTMLInputElement).blur();
        }
      }}
      placeholder={formatMiles(sugerido)}
      className={cn(
        "h-auto w-auto min-w-[180px] flex-1 border-0 bg-transparent p-0 font-serif font-semibold tracking-tight text-primary tabular-nums focus-visible:ring-1 focus-visible:ring-primary/40",
        bigText ? "text-4xl" : "text-3xl"
      )}
      aria-label="Total de la cotización"
    />
  );
}

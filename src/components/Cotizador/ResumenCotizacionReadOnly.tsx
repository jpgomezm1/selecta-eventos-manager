import { Utensils, ChefHat, Truck, Package, Tent } from "lucide-react";
import { totalTerceros } from "@/lib/terceros";
import type { CotizacionItemsState } from "@/types/cotizador";
import { formatCOP } from "@/lib/formato";
import { nombrePersonal, precioPorPersona, recargoPersonal, subtotalPersonal, textoRecargo } from "@/lib/cotizacionPersonal";

const SECTION_CONFIG = {
  platos: { icon: Utensils, label: "Platos y menú" },
  personal: { icon: ChefHat, label: "Personal de servicio" },
  transportes: { icon: Truck, label: "Logística y transporte" },
  menaje: { icon: Package, label: "Menaje y alquiler" },
  terceros: { icon: Tent, label: "Servicios de terceros" },
};

type Props = {
  invitados: number;
  items: CotizacionItemsState;
  total: number;
  subtotales: { platos: number; personal: number; transportes: number; menaje: number };
  versionName: string;
  /** Total manual de la opción (lo que ve el cliente), si lo hay. */
  totalOverride?: number | null;
};

/**
 * Resumen de solo lectura de una opción: secciones con líneas finas, sin
 * tarjetas; cada ítem en una fila (nombre, precio × cantidad, subtotal).
 */
export function ResumenCotizacionReadOnly({ invitados, items, total, subtotales, versionName, totalOverride }: Props) {
  const sections = [
    {
      key: "platos" as const,
      ...SECTION_CONFIG.platos,
      items: items.platos.map((p) => ({
        id: p.plato_id,
        nombre: p.nombre,
        precio: p.precio_unitario,
        cantidad: p.cantidad,
        subtotal: p.cantidad * p.precio_unitario,
      })),
      subtotal: subtotales.platos,
    },
    {
      key: "personal" as const,
      ...SECTION_CONFIG.personal,
      items: items.personal.map((p) => ({
        id: p.personal_costo_id,
        nombre: nombrePersonal(p),
        precio: precioPorPersona(p),
        cantidad: p.cantidad,
        subtotal: subtotalPersonal(p),
      })).concat(
        // Decisión de JP (21-dic): el recargo de ley del personal va en una línea aparte.
        recargoPersonal(items.personal) > 0
          ? [{
              id: "recargo",
              nombre: `Recargo de ley (${textoRecargo(items.personal.map((p) => p.recargo_detalle))})`,
              precio: recargoPersonal(items.personal),
              cantidad: 1,
              subtotal: recargoPersonal(items.personal),
            }]
          : [],
      ),
      subtotal: subtotales.personal,
    },
    {
      key: "transportes" as const,
      ...SECTION_CONFIG.transportes,
      items: items.transportes.map((t) => ({
        id: t.transporte_id,
        nombre: t.lugar,
        precio: t.tarifa_unitaria,
        cantidad: t.cantidad,
        subtotal: t.cantidad * t.tarifa_unitaria,
      })),
      subtotal: subtotales.transportes,
    },
    {
      key: "menaje" as const,
      ...SECTION_CONFIG.menaje,
      items: (items.menaje ?? []).map((m) => ({
        id: m.menaje_id,
        nombre: m.nombre,
        precio: m.precio_alquiler,
        cantidad: m.cantidad,
        subtotal: m.cantidad * m.precio_alquiler,
      })),
      subtotal: subtotales.menaje ?? 0,
    },
    {
      key: "terceros" as const,
      ...SECTION_CONFIG.terceros,
      items: (items.terceros ?? []).map((t, i) => ({
        id: `tercero-${i}`,
        nombre: t.descripcion,
        precio: t.precio_unitario,
        cantidad: t.cantidad,
        subtotal: t.cantidad * t.precio_unitario,
      })),
      subtotal: totalTerceros(items),
    },
  ].filter((section) => section.items.length > 0);

  const itemsTotal = subtotales.platos + subtotales.personal + subtotales.transportes + (subtotales.menaje ?? 0) + totalTerceros(items);
  // El total guardado de la versión incluye el lugar (vive a nivel cotización).
  const lugar = total - itemsTotal > 0.5 ? total - itemsTotal : 0;
  const especial = totalOverride != null && Math.abs(Number(totalOverride) - total) > 0.5 ? Number(totalOverride) : null;
  const totalCliente = especial ?? total;
  const porInvitado = invitados > 0 ? totalCliente / invitados : 0;

  if (sections.length === 0) {
    return (
      <div className="border-b border-border py-10 text-center">
        <p className="text-[15px] font-semibold text-foreground">{versionName} no tiene ítems</p>
        <p className="mt-1 text-[13px] text-muted-foreground">Edítala para agregar platos, personal, transporte o menaje.</p>
      </div>
    );
  }

  return (
    <div className="space-y-8">
      {sections.map((section) => {
        const pct = itemsTotal > 0 ? (section.subtotal / itemsTotal) * 100 : 0;
        return (
          <section key={section.key} className="space-y-1" aria-label={section.label}>
            <div className="flex items-baseline justify-between gap-3 border-b border-border pb-2">
              <h3 className="flex items-center gap-2 text-[14px] font-semibold text-foreground">
                <section.icon className="h-3.5 w-3.5 text-muted-foreground" strokeWidth={1.75} aria-hidden />
                {section.label}
                <span className="text-[12px] font-normal tabular-nums text-muted-foreground">{section.items.length}</span>
              </h3>
              <span className="text-[13px] tabular-nums text-foreground">
                <span className="mr-2 text-[12px] text-muted-foreground">{pct.toFixed(0)} %</span>
                {formatCOP(section.subtotal)}
              </span>
            </div>
            <ul>
              {section.items.map((item, i) => (
                <li
                  key={`${item.id}-${i}`}
                  className="grid grid-cols-[minmax(0,1fr)_auto] items-baseline gap-x-4 border-b border-border/60 py-2 sm:grid-cols-[minmax(0,1fr)_auto_auto]"
                >
                  <span className="truncate text-[13px] text-foreground" title={item.nombre}>
                    {item.nombre}
                  </span>
                  <span className="text-right text-[13px] font-medium tabular-nums text-foreground sm:order-last">
                    {formatCOP(item.subtotal)}
                  </span>
                  <span className="col-span-2 text-[12px] tabular-nums text-muted-foreground sm:col-span-1 sm:text-right">
                    {formatCOP(item.precio)} × {item.cantidad}
                  </span>
                </li>
              ))}
            </ul>
          </section>
        );
      })}

      <div className="space-y-1.5 border-t border-border pt-4">
        {lugar > 0 && (
          <div className="flex items-baseline justify-between text-[13px] text-muted-foreground">
            <span>Lugar</span>
            <span className="tabular-nums">{formatCOP(lugar)}</span>
          </div>
        )}
        {especial != null && (
          <div className="flex items-baseline justify-between text-[13px] text-muted-foreground">
            <span>Total calculado</span>
            <span className="tabular-nums line-through">{formatCOP(total)}</span>
          </div>
        )}
        <div className="flex items-baseline justify-between gap-3">
          <span className="text-[13px] font-medium text-foreground">{especial != null ? "Precio especial" : "Total"}</span>
          <span className="font-serif text-[24px] leading-none tracking-tight tabular-nums text-foreground">
            {formatCOP(totalCliente)}
          </span>
        </div>
        {porInvitado > 0 && (
          <p className="text-right text-[12.5px] tabular-nums text-muted-foreground">{formatCOP(porInvitado)} por invitado</p>
        )}
      </div>
    </div>
  );
}

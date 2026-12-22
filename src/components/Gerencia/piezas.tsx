import type { ReactNode } from "react";
import { Link } from "react-router-dom";
import { ArrowRight, TriangleAlert } from "lucide-react";
import { Button } from "@/components/ui/button";
import { formatCOP } from "@/lib/formato";
import { cn } from "@/lib/utils";

/** Piezas del módulo de gerencia: tarjetas, bloques y tooltip. La escala de color está en `escala.ts`. */


export function Tile({ titulo, valor, detalle, alerta, to }: { titulo: string; valor: string; detalle?: string; alerta?: boolean; to?: string }) {
  const cuerpo = (
    <div className="h-full rounded-md border border-border bg-card px-4 py-3 transition-colors hover:border-input">
      <p className="text-[12px] text-muted-foreground">{titulo}</p>
      <p className={cn("mt-1 whitespace-nowrap font-serif text-[22px] leading-tight tabular-nums", alerta && "text-destructive")}>{valor}</p>
      {detalle && (
        <p className={cn("mt-0.5 flex items-center gap-1 text-[12px]", alerta ? "text-destructive" : "text-muted-foreground")}>
          {alerta && <TriangleAlert className="h-3.5 w-3.5 shrink-0" />}
          {detalle}
        </p>
      )}
    </div>
  );
  return to ? <Link to={to} className="block">{cuerpo}</Link> : cuerpo;
}

export function Bloque({ titulo, detalle, to, children, accion }: { titulo: string; detalle?: string; to?: string; children: ReactNode; accion?: ReactNode }) {
  return (
    <section className="space-y-3 rounded-md border border-border bg-card p-4">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <h2 className="text-[15px] font-semibold">{titulo}</h2>
          {detalle && <p className="text-[12px] text-muted-foreground">{detalle}</p>}
        </div>
        <div className="flex items-center gap-1">
          {accion}
          {to && (
            <Button asChild size="sm" variant="ghost" className="h-7 text-[12px]">
              <Link to={to}>
                Ver detalle <ArrowRight className="ml-1 h-3.5 w-3.5" />
              </Link>
            </Button>
          )}
        </div>
      </div>
      {children}
    </section>
  );
}

export function TooltipCOP({ active, payload, label, titulo }: { active?: boolean; payload?: { name: string; value: number; color: string }[]; label?: string; titulo?: (l: string) => string }) {
  if (!active || !payload?.length) return null;
  return (
    <div className="rounded-md border border-border bg-popover px-3 py-2 text-[12px] shadow-sm">
      <p className="mb-1 font-medium">{titulo ? titulo(String(label)) : label}</p>
      {payload.map((p) => (
        <p key={p.name} className="flex items-center gap-2 tabular-nums">
          <span className="inline-block h-2 w-2 rounded-full" style={{ background: p.color }} />
          <span className="text-muted-foreground">{p.name}</span>
          <span className="ml-auto pl-3">{formatCOP(p.value)}</span>
        </p>
      ))}
    </div>
  );
}


/** Lista ordenada con barra proporcional: clientes, proveedores, insumos, comerciales. */
export function Ranking({
  items,
  vacio = "Sin datos en el periodo.",
  color = "#6e6604",
}: {
  items: { nombre: string; valor: number; detalle?: string; derecha?: ReactNode; alerta?: boolean; to?: string }[];
  vacio?: string;
  color?: string;
}) {
  if (items.length === 0) return <p className="text-[13px] text-muted-foreground">{vacio}</p>;
  const max = Math.max(...items.map((i) => Math.abs(i.valor)), 1);
  return (
    <ol className="space-y-2.5">
      {items.map((i, k) => {
        const fila = (
          <>
            <div className="flex items-baseline gap-2 text-[13px]">
              <span className="w-4 shrink-0 text-right text-[11px] tabular-nums text-muted-foreground">{k + 1}</span>
              <span className="min-w-0 flex-1 truncate">
                {i.nombre}
                {i.detalle && <span className="text-muted-foreground"> · {i.detalle}</span>}
              </span>
              <span className={cn("shrink-0 tabular-nums", i.alerta && "text-destructive")}>{i.derecha ?? formatCOP(i.valor)}</span>
            </div>
            <div className="ml-6 mt-1 h-1.5 rounded-full bg-muted">
              <div className="h-1.5 rounded-full" style={{ width: `${Math.max(2, (Math.abs(i.valor) / max) * 100)}%`, background: color }} />
            </div>
          </>
        );
        return <li key={`${i.nombre}-${k}`}>{i.to ? <Link to={i.to} className="block hover:opacity-80">{fila}</Link> : fila}</li>;
      })}
    </ol>
  );
}

/** Pastilla de buena / mala / ojo para las señales del evento. */
export function Pastilla({ tono, children }: { tono: "bien" | "mal" | "ojo"; children: ReactNode }) {
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11.5px] font-medium tabular-nums",
        tono === "bien" && "bg-primary/10 text-primary",
        tono === "mal" && "bg-destructive/10 text-destructive",
        tono === "ojo" && "bg-warning/10 text-warning"
      )}
    >
      {children}
    </span>
  );
}

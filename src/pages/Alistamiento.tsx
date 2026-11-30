import { useState } from "react";
import { Link, useParams } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { AlertTriangle, ArrowLeft, Check, MapPin } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Card } from "@/components/ui/card";
import { EstadoError } from "@/components/EstadoError";
import { RemisionPanel } from "@/components/Bodega/RemisionPanel";
import {
  alistamientoDetalle,
  ESTADO_SOLICITUD,
  guardarAlistamiento,
  marcarSolicitudLista,
  solicitudBodega,
  type ItemAlistamiento,
} from "@/integrations/supabase/apiBodega";
import { useCan } from "@/hooks/useCan";
import { mensajeError } from "@/lib/errores";
import { confirmar } from "@/lib/confirmar";
import { formatFecha, formatNumero } from "@/lib/formato";
import { cn } from "@/lib/utils";

function textoEmbalaje(i: ItemAlistamiento) {
  if (!i.unidades_por_embalaje || i.unidades_por_embalaje <= 1) return null;
  const nombre = i.embalaje || "embalaje";
  return `${i.embalajes} ${i.embalajes === 1 ? nombre : nombre + "s"} de ${i.unidades_por_embalaje}`;
}

const plural = (u: string, n: number) =>
  n === 1 ? u : u === "unidad" ? "unidades" : /[aeiou]$/.test(u) ? `${u}s` : `${u}es`;

/** Alistamiento por embalajes (F1.3.5): página, no modal. */
export default function AlistamientoPage() {
  const { id = "" } = useParams();
  const qc = useQueryClient();
  const can = useCan();
  const puedeAlistar = can(["admin", "bodega"]);
  const [borrador, setBorrador] = useState<Record<string, { cant: string; nota: string }>>({});

  const sol = useQuery({ queryKey: ["bodega-solicitud", id], queryFn: () => solicitudBodega(id) });
  const det = useQuery({ queryKey: ["bodega-alistamiento", id], queryFn: () => alistamientoDetalle(id) });

  const refrescar = () => {
    qc.invalidateQueries({ queryKey: ["bodega-alistamiento", id] });
    qc.invalidateQueries({ queryKey: ["bodega-solicitud", id] });
    qc.invalidateQueries({ queryKey: ["bodega-bandeja"] });
  };

  const guardar = useMutation({
    mutationFn: (p: { menajeId: string; cantidad: number; nota?: string }) =>
      guardarAlistamiento(id, p.menajeId, p.cantidad, p.nota),
    onSuccess: (_d, p) => {
      setBorrador((b) => {
        const c = { ...b };
        delete c[p.menajeId];
        return c;
      });
      refrescar();
    },
    onError: (e) => toast.error("No se pudo guardar", { description: mensajeError(e) }),
  });

  const marcarLista = useMutation({
    mutationFn: () => marcarSolicitudLista(id),
    onSuccess: (r) => {
      refrescar();
      if (r.faltantes) toast.warning("Lista con faltantes: se avisó al comercial", { description: r.faltantes });
      else toast.success("Solicitud lista para despachar");
    },
    onError: (e) => toast.error("No se pudo marcar lista", { description: mensajeError(e) }),
  });

  if (sol.error || det.error)
    return <EstadoError titulo="No se pudo cargar el alistamiento" error={sol.error ?? det.error} onRetry={() => { sol.refetch(); det.refetch(); }} />;
  if (sol.isLoading || det.isLoading) return <p className="py-16 text-center text-sm text-muted-foreground">Cargando alistamiento…</p>;
  if (!sol.data)
    return (
      <div className="py-16 text-center">
        <p className="font-serif text-lg">No se encontró la solicitud</p>
        <Button asChild variant="link"><Link to="/bodega">Volver a bodega</Link></Button>
      </div>
    );

  const s = sol.data;
  const items = det.data ?? [];
  const contados = items.filter((i) => i.cantidad_alistada != null).length;
  const faltantes = items.filter((i) => i.cantidad_alistada != null && i.cantidad_alistada < i.cantidad_pedida);
  const editable = puedeAlistar && (s.estado === "pendiente" || s.estado === "en_alistamiento" || s.estado === "lista");

  return (
    <div className="space-y-6">
      <div>
        <Button asChild variant="ghost" size="sm" className="-ml-2 mb-2">
          <Link to="/bodega"><ArrowLeft className="mr-1 h-4 w-4" />Solicitudes</Link>
        </Button>
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <p className="kicker text-muted-foreground">Alistamiento · sale el {formatFecha(s.fecha_salida)}</p>
            <h1 className="font-serif text-2xl text-foreground">{s.nombre_evento}</h1>
            <p className="text-sm text-muted-foreground tabular-nums">
              Evento {formatFecha(s.fecha_evento)} · {s.embalajes} embalajes · {formatNumero(s.volumen_m3)} m³ · {formatNumero(s.peso_kg)} kg
            </p>
          </div>
          <Badge variant="outline" className="font-normal">{ESTADO_SOLICITUD[s.estado]}</Badge>
        </div>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-border bg-muted/30 px-4 py-3" role="status">
        <p className="text-sm">
          <span className="font-medium tabular-nums">{contados} de {items.length}</span> ítems contados
          {faltantes.length > 0 && (
            <span className="ml-2 text-warning">· {faltantes.length} con faltante</span>
          )}
        </p>
        {editable && (
          <Button
            disabled={contados < items.length || marcarLista.isPending}
            onClick={async () => {
              if (
                faltantes.length > 0 &&
                !(await confirmar({
                  title: `¿Marcar lista con ${faltantes.length} ${faltantes.length === 1 ? "faltante" : "faltantes"}?`,
                  description: "Se le avisa al comercial con el detalle de lo que no alcanzó.",
                  confirmText: "Marcar lista",
                }))
              )
                return;
              marcarLista.mutate();
            }}
          >
            {s.estado === "lista" ? "Volver a marcar lista" : "Marcar lista"}
          </Button>
        )}
      </div>

      <RemisionPanel solicitud={s} items={items} puedeEmitir={puedeAlistar} />

      {items.length === 0 ? (
        <Card className="py-12 text-center text-sm text-muted-foreground">La reserva de este evento no tiene ítems.</Card>
      ) : (
        <ul className="space-y-2">
          {items.map((i) => {
            const b = borrador[i.menaje_id];
            const alistada = i.cantidad_alistada;
            const corto = alistada != null && alistada < i.cantidad_pedida;
            const emb = textoEmbalaje(i);
            return (
              <li
                key={i.menaje_id}
                className={cn(
                  "rounded-lg border bg-card px-4 py-3",
                  corto ? "border-warning/50" : alistada != null ? "border-primary/30" : "border-border"
                )}
              >
                <div className="flex flex-wrap items-center gap-3">
                  <div className="min-w-0 flex-1">
                    <p className="font-medium text-foreground">{i.nombre}</p>
                    <p className="flex flex-wrap items-center gap-x-2 text-xs text-muted-foreground">
                      {i.ubicacion && (
                        <span className="inline-flex items-center gap-1"><MapPin className="h-3 w-3" />{i.ubicacion}</span>
                      )}
                      <span className="tabular-nums">Pedido: {formatNumero(i.cantidad_pedida)} {plural(i.unidad, i.cantidad_pedida)}</span>
                      {emb && <span>· {emb}</span>}
                    </p>
                  </div>

                  {alistada != null && !b && (
                    <span className={cn("inline-flex items-center gap-1 text-sm tabular-nums", corto ? "text-warning" : "text-primary")}>
                      {corto ? <AlertTriangle className="h-4 w-4" /> : <Check className="h-4 w-4" />}
                      {formatNumero(alistada)} alistadas
                    </span>
                  )}

                  {editable && (
                    <div className="flex items-center gap-2">
                      <Button
                        size="sm"
                        variant={alistada === i.cantidad_pedida ? "secondary" : "outline"}
                        disabled={guardar.isPending}
                        onClick={() => guardar.mutate({ menajeId: i.menaje_id, cantidad: i.cantidad_pedida })}
                      >
                        Completo
                      </Button>
                      <Input
                        aria-label={`Cantidad alistada de ${i.nombre}`}
                        inputMode="numeric"
                        className="h-9 w-20 text-right tabular-nums"
                        placeholder="Otra"
                        value={b?.cant ?? ""}
                        onChange={(e) =>
                          setBorrador((x) => ({ ...x, [i.menaje_id]: { cant: e.target.value, nota: x[i.menaje_id]?.nota ?? i.nota ?? "" } }))
                        }
                      />
                    </div>
                  )}
                </div>

                {b && b.cant !== "" && (
                  <div className="mt-2 flex flex-wrap items-center gap-2">
                    <Input
                      aria-label={`Nota de ${i.nombre}`}
                      className="h-9 flex-1"
                      placeholder="Nota (opcional): por qué no alcanza"
                      value={b.nota}
                      onChange={(e) => setBorrador((x) => ({ ...x, [i.menaje_id]: { ...b, nota: e.target.value } }))}
                    />
                    <Button
                      size="sm"
                      disabled={guardar.isPending || !/^\d+$/.test(b.cant.trim())}
                      onClick={() => guardar.mutate({ menajeId: i.menaje_id, cantidad: Number(b.cant), nota: b.nota })}
                    >
                      Guardar {b.cant}
                    </Button>
                  </div>
                )}
                {i.nota && !b && <p className="mt-1 text-xs text-muted-foreground">Nota: {i.nota}</p>}
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}

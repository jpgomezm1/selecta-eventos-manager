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
import { BarraAccion } from "@/components/movil/BarraAccion";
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
  const [ver, setVer] = useState<"por_contar" | "contados" | "faltantes">("por_contar");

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

  const porContar = items.filter((i) => i.cantidad_alistada == null);
  const visibles = ver === "faltantes" ? faltantes : ver === "contados" ? items.filter((i) => i.cantidad_alistada != null) : porContar;
  const marcarListaClick = async () => {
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
  };

  return (
    <div className="mx-auto max-w-3xl space-y-5">
      <div>
        <Button asChild variant="ghost" size="sm" className="-ml-2 mb-2">
          <Link to="/bodega"><ArrowLeft className="mr-1 h-4 w-4" />Solicitudes</Link>
        </Button>
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0">
            <p className="kicker text-muted-foreground">Alistamiento · sale el {formatFecha(s.fecha_salida)}</p>
            <h1 className="font-serif text-3xl leading-tight text-foreground sm:text-4xl">{s.nombre_evento}</h1>
            <p className="mt-1 text-sm text-muted-foreground tabular-nums">
              Evento {formatFecha(s.fecha_evento)} · {s.embalajes} embalajes · {formatNumero(s.volumen_m3)} m³ · {formatNumero(s.peso_kg)} kg
            </p>
          </div>
          <Badge variant="outline" className="font-normal">{ESTADO_SOLICITUD[s.estado]}</Badge>
        </div>
      </div>

      <div className="space-y-2" role="status">
        <div className="h-2 overflow-hidden rounded-full bg-muted">
          <div className="h-full rounded-full bg-primary transition-all" style={{ width: `${items.length ? (contados / items.length) * 100 : 0}%` }} />
        </div>
        <p className="text-sm">
          <span className="font-medium tabular-nums">{contados} de {items.length}</span> ítems contados
          {faltantes.length > 0 && <span className="ml-2 text-warning">· {faltantes.length} con faltante</span>}
        </p>
      </div>

      {items.length === 0 ? (
        <Card className="py-12 text-center text-sm text-muted-foreground">La reserva de este evento no tiene ítems.</Card>
      ) : (
        <>
          <div className="grid grid-cols-3 rounded-2xl bg-muted p-1">
            {([["por_contar", "Por contar", porContar.length], ["contados", "Contados", contados], ["faltantes", "Faltantes", faltantes.length]] as const).map(([k, t, n]) => (
              <button
                key={k}
                type="button"
                aria-pressed={ver === k}
                onClick={() => setVer(k)}
                className={cn("flex flex-col items-center rounded-xl py-2 text-sm font-medium", ver === k ? "bg-card shadow-sm" : "text-muted-foreground")}
              >
                {t}
                <span className={cn("mt-0.5 min-w-6 rounded-full px-2 text-xs", ver === k && n > 0 ? (k === "faltantes" ? "bg-warning/20 text-foreground" : "bg-primary text-primary-foreground") : "bg-background/60")}>{n}</span>
              </button>
            ))}
          </div>

          {visibles.length === 0 ? (
            <p className="py-8 text-center text-sm text-muted-foreground">
              {ver === "por_contar" ? "Ya contaste todo. Revisa los faltantes y marca la solicitud lista." : ver === "faltantes" ? "Sin faltantes." : "Todavía no has contado nada."}
            </p>
          ) : (
            <ul className="grid gap-3 lg:grid-cols-2">
              {visibles.map((i) => {
                const b = borrador[i.menaje_id];
                const alistada = i.cantidad_alistada;
                const corto = alistada != null && alistada < i.cantidad_pedida;
                const emb = textoEmbalaje(i);
                return (
                  <li
                    key={i.menaje_id}
                    className={cn("rounded-3xl border bg-card p-4", corto ? "border-warning/50" : alistada != null ? "border-primary/30" : "border-border")}
                  >
                    <div className="flex items-start gap-3">
                      <div className="min-w-0 flex-1 space-y-0.5">
                        <p className="text-[17px] font-semibold leading-snug text-foreground">{i.nombre}</p>
                        {i.ubicacion && <p className="flex items-center gap-1 text-sm text-muted-foreground"><MapPin className="h-3.5 w-3.5" />{i.ubicacion}</p>}
                        {emb && <p className="text-sm text-muted-foreground">{emb}</p>}
                      </div>
                      <div className="shrink-0 text-right">
                        <p className="text-2xl font-semibold tabular-nums">{formatNumero(i.cantidad_pedida)}</p>
                        <p className="text-xs text-muted-foreground">{plural(i.unidad, i.cantidad_pedida)}</p>
                      </div>
                    </div>

                    {alistada != null && !b && (
                      <p className={cn("mt-2 inline-flex items-center gap-1 text-sm font-medium tabular-nums", corto ? "text-warning" : "text-primary")}>
                        {corto ? <AlertTriangle className="h-4 w-4" /> : <Check className="h-4 w-4" />}
                        {formatNumero(alistada)} alistadas{corto ? ` · faltan ${formatNumero(i.cantidad_pedida - alistada)}` : ""}
                      </p>
                    )}

                    {editable && (
                      <div className="mt-3 grid grid-cols-[1fr_auto] gap-2">
                        <Button
                          className="h-11 rounded-full"
                          variant={alistada === i.cantidad_pedida ? "secondary" : "default"}
                          disabled={guardar.isPending}
                          onClick={() => guardar.mutate({ menajeId: i.menaje_id, cantidad: i.cantidad_pedida })}
                        >
                          <Check className="mr-1 h-4 w-4" />Completo
                        </Button>
                        <Input
                          aria-label={`Cantidad alistada de ${i.nombre}`}
                          inputMode="numeric"
                          className="h-11 w-24 rounded-full text-right text-base tabular-nums"
                          placeholder="Otra"
                          value={b?.cant ?? ""}
                          onChange={(e) =>
                            setBorrador((x) => ({ ...x, [i.menaje_id]: { cant: e.target.value, nota: x[i.menaje_id]?.nota ?? i.nota ?? "" } }))
                          }
                        />
                      </div>
                    )}

                    {b && b.cant !== "" && (
                      <div className="mt-2 grid gap-2 sm:grid-cols-[1fr_auto]">
                        <Input
                          aria-label={`Nota de ${i.nombre}`}
                          className="h-11 text-base"
                          placeholder="Nota (opcional): por qué no alcanza"
                          value={b.nota}
                          onChange={(e) => setBorrador((x) => ({ ...x, [i.menaje_id]: { ...b, nota: e.target.value } }))}
                        />
                        <Button
                          className="h-11 rounded-full"
                          disabled={guardar.isPending || !/^\d+$/.test(b.cant.trim())}
                          onClick={() => guardar.mutate({ menajeId: i.menaje_id, cantidad: Number(b.cant), nota: b.nota })}
                        >
                          Guardar {b.cant}
                        </Button>
                      </div>
                    )}
                    {i.nota && !b && <p className="mt-2 text-xs text-muted-foreground">Nota: {i.nota}</p>}
                  </li>
                );
              })}
            </ul>
          )}
        </>
      )}

      <RemisionPanel solicitud={s} items={items} puedeEmitir={puedeAlistar} />

      {editable && items.length > 0 && (
        <BarraAccion
          estado={`${contados} de ${items.length} contados`}
          detalle={contados < items.length ? `Faltan ${items.length - contados} por contar` : faltantes.length ? `${faltantes.length} con faltante` : "Todo completo"}
        >
          <Button
            size="lg"
            disabled={contados < items.length || marcarLista.isPending}
            onClick={marcarListaClick}
            className="rounded-full bg-primary-foreground px-5 text-primary hover:bg-primary-foreground/90 disabled:opacity-60"
          >
            {s.estado === "lista" ? "Volver a marcar" : "Marcar lista"}
          </Button>
        </BarraAccion>
      )}
    </div>
  );
}

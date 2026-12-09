import { useState } from "react";
import { Link, useParams } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { AlertTriangle, ArrowLeft, Check, MapPin, Truck } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { EstadoPunto, type TonoEstado } from "@/components/Layout/EstadoPunto";
import { EstadoError } from "@/components/EstadoError";
import { RemisionPanel } from "@/components/Bodega/RemisionPanel";
import { FaltantesReserva } from "@/components/Bodega/FaltantesReserva";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { BarraAccion } from "@/components/movil/BarraAccion";
import {
  alistamientoDetalle,
  alistarConBajas,
  ESTADO_SOLICITUD,
  guardarAlistamiento,
  marcarSolicitudLista,
  solicitudBodega,
  type ItemAlistamiento,
} from "@/integrations/supabase/apiBodega";
import { trasladosEvento } from "@/integrations/supabase/apiTraslados";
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

const TONO_SOLICITUD: Record<string, TonoEstado> = {
  pendiente: "warning",
  en_alistamiento: "primary",
  lista: "primary",
  despachada: "muted",
  cancelada: "muted",
};

/** Recorrido #66 · por qué no alcanza: lo roto o perdido sale del inventario. */
const MOTIVOS = {
  roto: "Rotas o dañadas (salen del inventario)",
  perdido: "No aparecen (salen del inventario)",
  otro: "Otro motivo (no cambia el inventario)",
} as const;
type Motivo = keyof typeof MOTIVOS;

const plural = (u: string, n: number) =>
  n === 1 ? u : u === "unidad" ? "unidades" : /[aeiou]$/.test(u) ? `${u}s` : `${u}es`;

/** Alistamiento por embalajes (F1.3.5): página, no modal. */
export default function AlistamientoPage() {
  const { id = "" } = useParams();
  const qc = useQueryClient();
  const can = useCan();
  const puedeAlistar = can(["admin", "bodega"]);
  const [borrador, setBorrador] = useState<Record<string, { cant: string; nota: string; motivo?: Motivo }>>({});
  const [ver, setVer] = useState<"por_contar" | "contados" | "faltantes">("por_contar");

  const sol = useQuery({ queryKey: ["bodega-solicitud", id], queryFn: () => solicitudBodega(id) });
  const det = useQuery({ queryKey: ["bodega-alistamiento", id], queryFn: () => alistamientoDetalle(id) });
  const eventoId = sol.data?.evento_id;
  const traslados = useQuery({
    queryKey: ["traslados-evento", eventoId],
    queryFn: () => trasladosEvento(eventoId!),
    enabled: !!eventoId,
  });

  const refrescar = () => {
    qc.invalidateQueries({ queryKey: ["bodega-alistamiento", id] });
    qc.invalidateQueries({ queryKey: ["bodega-solicitud", id] });
    qc.invalidateQueries({ queryKey: ["bodega-bandeja"] });
  };

  const guardar = useMutation({
    mutationFn: (p: { menajeId: string; cantidad: number; nota?: string; motivo?: Motivo; bajas?: number }) =>
      p.motivo && p.motivo !== "otro" && (p.bajas ?? 0) > 0
        ? alistarConBajas(id, p.menajeId, p.cantidad, p.bajas!, p.motivo, p.nota || MOTIVOS[p.motivo])
        : guardarAlistamiento(id, p.menajeId, p.cantidad, p.nota),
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
        <p className="text-[15px] font-medium text-foreground">No se encontró la solicitud</p>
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
    <div className="mx-auto max-w-3xl space-y-6">
      <div className="-mt-2">
        <Button asChild variant="ghost" size="sm" className="-ml-2 h-9 gap-1.5 text-[12.5px] text-muted-foreground hover:text-foreground">
          <Link to="/bodega"><ArrowLeft className="h-3.5 w-3.5" strokeWidth={1.75} />Solicitudes</Link>
        </Button>
      </div>

      <header className="space-y-4 border-b border-border pb-5">
        <div className="space-y-1">
          <h1 className="font-serif text-[26px] leading-tight tracking-[-0.015em] text-foreground md:text-[30px]">{s.nombre_evento}</h1>
          <p className="text-[13px] tabular-nums text-muted-foreground">
            Sale el {formatFecha(s.fecha_salida)} · evento {formatFecha(s.fecha_evento)} · {s.embalajes} embalajes
            {Number(s.volumen_m3) > 0 ? ` · ${formatNumero(s.volumen_m3)} m³` : ""}
            {Number(s.peso_kg) > 0 ? ` · ${formatNumero(s.peso_kg)} kg` : ""}
          </p>
        </div>
        <div className="flex items-center gap-4" role="status">
          <EstadoPunto tono={TONO_SOLICITUD[s.estado] ?? "muted"}>{ESTADO_SOLICITUD[s.estado]}</EstadoPunto>
          <span className="text-[13px] tabular-nums text-foreground">{contados} de {items.length} contados</span>
          <span className="h-1 flex-1 overflow-hidden rounded-full bg-muted">
            <span className="block h-full rounded-full bg-primary/80 transition-all" style={{ width: `${items.length ? (contados / items.length) * 100 : 0}%` }} />
          </span>
          {faltantes.length > 0 && <span className="shrink-0 text-[12.5px] text-warning">{faltantes.length} con faltante</span>}
        </div>
      </header>

      <FaltantesReserva solicitudId={id} eventoId={s.evento_id} puedeCambiar={editable} />

      {(() => {
        const entran = (traslados.data ?? []).filter((t) => t.direccion === "entra");
        const salen = (traslados.data ?? []).filter((t) => t.direccion === "sale");
        if (entran.length === 0 && salen.length === 0) return null;
        return (
          <div className="space-y-1.5 border-l-2 border-l-primary/60 pl-3 text-[13px]">
            <p className="flex items-center gap-1.5 font-medium text-foreground">
              <Truck className="h-3.5 w-3.5" strokeWidth={1.75} />
              Traslado directo, sin pasar por bodega
            </p>
            {entran.map((t) => (
              <p key={t.id} className="text-muted-foreground">
                Llegan {formatNumero(t.cantidad)} {t.nombre} desde {t.otro_evento} ({formatFecha(t.otro_fecha)})
              </p>
            ))}
            {salen.map((t) => (
              <p key={t.id} className="text-muted-foreground">
                {formatNumero(t.cantidad)} {t.nombre} siguen a {t.otro_evento} ({formatFecha(t.otro_fecha)}): no vuelven en el regreso
              </p>
            ))}
          </div>
        );
      })()}

      {items.length === 0 ? (
        <p className="border-y border-border py-10 text-center text-sm text-muted-foreground">La reserva de este evento no tiene ítems.</p>
      ) : (
        <>
          <div className="flex border-b border-border" role="group" aria-label="Ver ítems">
            {([["por_contar", "Por contar", porContar.length], ["contados", "Contados", contados], ["faltantes", "Faltantes", faltantes.length]] as const).map(([k, t, n]) => (
              <button
                key={k}
                type="button"
                aria-pressed={ver === k}
                onClick={() => setVer(k)}
                className={cn(
                  "-mb-px flex min-h-[44px] flex-1 items-center justify-center gap-1.5 border-b-2 px-3 text-[13px] font-medium sm:flex-none",
                  ver === k ? "border-primary text-foreground" : "border-transparent text-muted-foreground"
                )}
              >
                {t}
                <span className={cn("text-[12px] tabular-nums", k === "faltantes" && n > 0 ? "text-warning" : "text-muted-foreground")}>{n}</span>
              </button>
            ))}
          </div>

          {visibles.length === 0 ? (
            <p className="py-8 text-center text-sm text-muted-foreground">
              {ver === "por_contar" ? "Ya contaste todo. Revisa los faltantes y marca la solicitud lista." : ver === "faltantes" ? "Sin faltantes." : "Todavía no has contado nada."}
            </p>
          ) : (
            <ul>
              {visibles.map((i) => {
                const b = borrador[i.menaje_id];
                const alistada = i.cantidad_alistada;
                const corto = alistada != null && alistada < i.cantidad_pedida;
                const emb = textoEmbalaje(i);
                return (
                  <li
                    key={i.menaje_id}
                    className={cn("border-b border-border py-4", corto && "border-l-2 border-l-warning pl-3")}
                  >
                    <div className="flex items-start gap-3">
                      <div className="min-w-0 flex-1 space-y-0.5">
                        <p className="text-[16px] font-medium leading-snug text-foreground">{i.nombre}</p>
                        {i.ubicacion && <p className="flex items-center gap-1 text-[13px] text-muted-foreground"><MapPin className="h-3.5 w-3.5" />{i.ubicacion}</p>}
                        {emb && <p className="text-[13px] text-muted-foreground">{emb}</p>}
                        {Number(i.directo) > 0 && (
                          <p className="text-[13px] text-muted-foreground">
                            + {formatNumero(Number(i.directo))} llegan directo de otro evento (no se alistan aquí)
                          </p>
                        )}
                      </div>
                      <div className="shrink-0 text-right">
                        <p className="text-[22px] font-semibold leading-none tabular-nums text-foreground">{formatNumero(i.cantidad_pedida)}</p>
                        <p className="mt-1 text-[12px] text-muted-foreground">{plural(i.unidad, i.cantidad_pedida)}</p>
                      </div>
                    </div>

                    {alistada != null && !b && (
                      <p className={cn("mt-2 inline-flex items-center gap-1 text-[13px] font-medium tabular-nums", corto ? "text-warning" : "text-primary")}>
                        {corto ? <AlertTriangle className="h-4 w-4" /> : <Check className="h-4 w-4" />}
                        {formatNumero(alistada)} alistadas{corto ? ` · faltan ${formatNumero(i.cantidad_pedida - alistada)}` : ""}
                      </p>
                    )}

                    {editable && (
                      <div className="mt-3 grid grid-cols-[1fr_auto] gap-2">
                        <Button
                          className="h-11"
                          variant={alistada === i.cantidad_pedida ? "secondary" : "default"}
                          disabled={guardar.isPending}
                          onClick={() => guardar.mutate({ menajeId: i.menaje_id, cantidad: i.cantidad_pedida })}
                        >
                          <Check className="mr-1 h-4 w-4" />Completo
                        </Button>
                        <Input
                          aria-label={`Cantidad alistada de ${i.nombre}`}
                          inputMode="numeric"
                          className="h-11 w-24 text-right text-base tabular-nums"
                          placeholder="Otra"
                          value={b?.cant ?? ""}
                          onChange={(e) =>
                            setBorrador((x) => ({ ...x, [i.menaje_id]: { cant: e.target.value, nota: x[i.menaje_id]?.nota ?? i.nota ?? "" } }))
                          }
                        />
                      </div>
                    )}

                    {b && b.cant !== "" && (() => {
                      const n = /^\d+$/.test(b.cant.trim()) ? Number(b.cant) : NaN;
                      const corta = n < i.cantidad_pedida;
                      const bajas = corta && b.motivo && b.motivo !== "otro" ? i.cantidad_pedida - n : 0;
                      return (
                        <div className="mt-2 space-y-2">
                          {corta && (
                            <Select value={b.motivo ?? ""} onValueChange={(v) => setBorrador((x) => ({ ...x, [i.menaje_id]: { ...b, motivo: v as Motivo } }))}>
                              <SelectTrigger className="h-11" aria-label={`Por qué no alcanza ${i.nombre}`}>
                                <SelectValue placeholder="¿Por qué no alcanza?" />
                              </SelectTrigger>
                              <SelectContent>
                                {(Object.keys(MOTIVOS) as Motivo[]).map((m) => <SelectItem key={m} value={m}>{MOTIVOS[m]}</SelectItem>)}
                              </SelectContent>
                            </Select>
                          )}
                          <div className="grid gap-2 sm:grid-cols-[1fr_auto]">
                            <Input
                              aria-label={`Nota de ${i.nombre}`}
                              className="h-11 text-base"
                              placeholder="Nota (opcional)"
                              value={b.nota}
                              onChange={(e) => setBorrador((x) => ({ ...x, [i.menaje_id]: { ...b, nota: e.target.value } }))}
                            />
                            <Button
                              className="h-11"
                              disabled={guardar.isPending || Number.isNaN(n) || (corta && !b.motivo)}
                              onClick={() => guardar.mutate({ menajeId: i.menaje_id, cantidad: n, nota: b.nota, motivo: b.motivo, bajas })}
                            >
                              Guardar {b.cant}
                            </Button>
                          </div>
                          {bajas > 0 && (
                            <p className="text-[12.5px] text-muted-foreground">
                              {formatNumero(bajas)} {plural(i.unidad, bajas)} salen del inventario de {i.nombre}.
                            </p>
                          )}
                        </div>
                      );
                    })()}
                    {i.nota && !b && <p className="mt-2 text-[12.5px] text-muted-foreground">Nota: {i.nota}</p>}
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

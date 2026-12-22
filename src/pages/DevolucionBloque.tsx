import { useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { useMutation, useQueries, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { AlertTriangle, ArrowLeft, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { EstadoError } from "@/components/EstadoError";
import { conteoBodegaBloque, remisionesPorDevolver } from "@/integrations/supabase/apiBodega";
import { conteoDetalle } from "@/integrations/supabase/apiConteos";
import { confirmar } from "@/lib/confirmar";
import { mensajeError } from "@/lib/errores";
import { formatFecha, formatNumero } from "@/lib/formato";
import { repartirDevolucion, sobrantes, type Contado } from "@/lib/repartirDevolucion";

/**
 * Recorrido #71 · devolución en bloque (decisión de JP): los camiones vuelven con menaje de varios
 * eventos. Se eligen los eventos que llegaron, se cuenta todo junto una vez (buenos y rotos por pieza)
 * y la app reparte entre los eventos y dice qué no llegó y de cuál. Cada evento queda con su conteo
 * de bodega, como si se hubiera contado por separado.
 */
export default function DevolucionBloquePage() {
  const qc = useQueryClient();
  const navegar = useNavigate();
  const lista = useQuery({ queryKey: ["remisiones-por-devolver"], queryFn: remisionesPorDevolver });
  const [elegidas, setElegidas] = useState<string[] | null>(null);
  const sel = elegidas ?? (lista.data ?? []).map((r) => r.remision_id);
  const detalles = useQueries({
    queries: sel.map((id) => ({ queryKey: ["conteo-detalle", id], queryFn: () => conteoDetalle(id) })),
  });
  const [cuenta, setCuenta] = useState<Record<string, { buenos: string; rotos: string }>>({});
  const [quien, setQuien] = useState(() => localStorage.getItem("selecta.remision.entrega") ?? "");

  // Sin useMemo a propósito: la cantidad de consultas cambia al elegir eventos, y una lista de
  // dependencias de largo variable deja el cálculo congelado (la tabla salía vacía y todo "no llegó").
  const remisiones = sel.map((id, k) => ({
    remision_id: id,
    esperado: Object.fromEntries((detalles[k]?.data ?? []).map((i) => [i.menaje_id, Number(i.despachado)])),
  }));
  const piezas = (() => {
    const m = new Map<string, { nombre: string; unidad: string; esperado: number }>();
    detalles.forEach((d) =>
      (d.data ?? []).forEach((i) => {
        const p = m.get(i.menaje_id) ?? { nombre: i.nombre, unidad: i.unidad, esperado: 0 };
        m.set(i.menaje_id, { ...p, esperado: p.esperado + Number(i.despachado) });
      })
    );
    return Array.from(m.entries()).sort((a, b) => a[1].nombre.localeCompare(b[1].nombre));
  })();

  const contado: Record<string, Contado> = Object.fromEntries(
    piezas.map(([id]) => [id, { buenos: Number(cuenta[id]?.buenos || 0), rotos: Number(cuenta[id]?.rotos || 0) }])
  );
  const reparto = repartirDevolucion(remisiones, contado);
  const extra = sobrantes(remisiones, contado);
  const porContar = piezas.filter(([id]) => cuenta[id]?.buenos === undefined || cuenta[id]?.buenos === "").length;
  const nombreEvento = (id: string) => lista.data?.find((r) => r.remision_id === id)?.nombre_evento ?? "";
  const nombrePieza = (id: string) => piezas.find(([m]) => m === id)?.[1].nombre ?? "";

  const guardar = useMutation({
    mutationFn: async () => {
      const ok = await confirmar({
        title: `¿Registrar la devolución de ${sel.length} ${sel.length === 1 ? "evento" : "eventos"}?`,
        description: "Lo que no llegó queda como perdido del evento que muestra el reparto y se avisa al comercial.",
        confirmText: "Registrar",
      });
      if (!ok) return null;
      localStorage.setItem("selecta.remision.entrega", quien.trim());
      return conteoBodegaBloque(
        reparto.map((r) => ({ remision_id: r.remision_id, items: r.items.map(({ menaje_id, buenos, rotos }) => ({ menaje_id, buenos, rotos })) })),
        quien.trim()
      );
    },
    onSuccess: (r) => {
      if (!r) return;
      const conFalta = r.filter((x) => x.faltantes);
      toast[conFalta.length ? "warning" : "success"](
        conFalta.length ? `Devolución registrada: ${conFalta.length} ${conFalta.length === 1 ? "evento" : "eventos"} con faltantes` : "Devolución registrada: todo volvió completo"
      );
      ["remisiones-por-devolver", "bodega-bandeja", "menaje-catalogo"].forEach((k) => qc.invalidateQueries({ queryKey: [k] }));
      navegar("/bodega");
    },
    onError: (e) => toast.error("No se pudo registrar la devolución", { description: mensajeError(e) }),
  });

  if (lista.error) return <EstadoError titulo="No se pudo cargar lo que falta por devolver" error={lista.error} onRetry={() => lista.refetch()} />;
  const cargando = lista.isLoading || detalles.some((d) => d.isLoading);

  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <Button asChild variant="ghost" size="sm" className="-ml-2 -mt-2 h-9 gap-1.5 text-[12.5px] text-muted-foreground">
        <Link to="/bodega"><ArrowLeft className="h-3.5 w-3.5" />Solicitudes</Link>
      </Button>
      <header className="space-y-1 border-b border-border pb-4">
        <h1 className="font-serif text-[26px] leading-tight text-foreground">Devolución en bloque</h1>
        <p className="text-[13px] text-muted-foreground">
          Marca los eventos que llegaron, cuenta todo junto y la app reparte entre ellos.
        </p>
      </header>

      {lista.isLoading ? (
        <p className="py-8 text-center text-sm text-muted-foreground">Cargando…</p>
      ) : (lista.data ?? []).length === 0 ? (
        <p className="py-8 text-center text-sm text-muted-foreground">No hay menaje por devolver.</p>
      ) : (
        <>
          <section className="space-y-1">
            <h2 className="text-[13px] font-medium text-muted-foreground">Llegaron</h2>
            {(lista.data ?? []).map((r) => (
              <label key={r.remision_id} className="flex min-h-[44px] cursor-pointer items-center gap-3 border-b border-border text-[14px]">
                <Checkbox
                  checked={sel.includes(r.remision_id)}
                  onCheckedChange={(v) => setElegidas(v ? [...sel, r.remision_id] : sel.filter((x) => x !== r.remision_id))}
                />
                <span className="min-w-0 flex-1 truncate">{r.nombre_evento}</span>
                <span className="text-[12px] tabular-nums text-muted-foreground">{formatFecha(r.fecha_evento)} · {r.numero} · {formatNumero(r.unidades)} u.</span>
              </label>
            ))}
          </section>

          {sel.length > 0 && (
            <section className="space-y-2">
              <div className="grid grid-cols-[1fr_4.5rem_4.5rem_4.5rem] items-end gap-2 border-b border-border pb-1 text-[12px] text-muted-foreground">
                <span>Pieza</span><span className="text-right">Salió</span><span className="text-right">Buenos</span><span className="text-right">Rotos</span>
              </div>
              {cargando ? (
                <p className="py-6 text-center text-sm text-muted-foreground">Cargando piezas…</p>
              ) : detalles.some((d) => d.error) ? (
                <EstadoError titulo="No se pudieron cargar las piezas" error={detalles.find((d) => d.error)?.error} onRetry={() => detalles.forEach((d) => d.refetch())} />
              ) : piezas.length === 0 ? (
                <p className="py-6 text-center text-sm text-muted-foreground">Estas remisiones no tienen piezas por contar.</p>
              ) : (
                piezas.map(([id, p]) => (
                  <div key={id} className="grid grid-cols-[1fr_4.5rem_4.5rem_4.5rem] items-center gap-2 border-b border-border py-1.5">
                    <span className="text-[14px]">{p.nombre}{extra[id] ? <span className="block text-[12px] text-warning">Llegaron {formatNumero(extra[id])} de más</span> : null}</span>
                    <span className="text-right text-[14px] tabular-nums">{formatNumero(p.esperado)}</span>
                    <Input
                      aria-label={`Buenos de ${p.nombre}`}
                      inputMode="numeric"
                      className="h-10 text-right tabular-nums"
                      placeholder={String(p.esperado)}
                      value={cuenta[id]?.buenos ?? ""}
                      onChange={(e) => setCuenta((c) => ({ ...c, [id]: { buenos: e.target.value.replace(/\D/g, ""), rotos: c[id]?.rotos ?? "" } }))}
                      onFocus={() => cuenta[id]?.buenos === undefined && setCuenta((c) => ({ ...c, [id]: { buenos: String(p.esperado), rotos: "" } }))}
                    />
                    <Input
                      aria-label={`Rotos de ${p.nombre}`}
                      inputMode="numeric"
                      className="h-10 text-right tabular-nums"
                      placeholder="0"
                      value={cuenta[id]?.rotos ?? ""}
                      onChange={(e) => setCuenta((c) => ({ ...c, [id]: { buenos: c[id]?.buenos ?? "", rotos: e.target.value.replace(/\D/g, "") } }))}
                    />
                  </div>
                ))
              )}
            </section>
          )}

          {sel.length > 0 && !cargando && piezas.length > 0 && (
            <section className="space-y-2">
              <h2 className="text-[15px] font-semibold text-foreground">Cómo queda cada evento</h2>
              {porContar > 0 ? (
                <p className="text-[13px] text-muted-foreground">Cuando anotes los buenos de todas las piezas, aquí verás qué volvió completo y qué falta de cada evento.</p>
              ) : reparto.map((r) => {
                const malos = r.items.filter((i) => i.rotos + i.perdidos > 0);
                return (
                  <div key={r.remision_id} className="border-b border-border pb-2 text-[13px]">
                    <p className="font-medium">{nombreEvento(r.remision_id)}</p>
                    {malos.length === 0 ? (
                      <p className="text-primary">Todo completo</p>
                    ) : (
                      <p className="flex items-start gap-1 text-warning">
                        <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                        {malos.map((i) => `${nombrePieza(i.menaje_id)}: ${[i.rotos ? `${i.rotos} rotos` : "", i.perdidos ? `${i.perdidos} no llegaron` : ""].filter(Boolean).join(" y ")}`).join(" · ")}
                      </p>
                    )}
                  </div>
                );
              })}
              <p className="text-[12px] text-muted-foreground">
                Si una pieza estaba en varios eventos, lo que falta se reparte en proporción a lo que llevó cada uno.
              </p>
            </section>
          )}

          {sel.length > 0 && (
            <div className="flex flex-wrap items-end gap-3 border-t border-border pt-4">
              <div className="min-w-[14rem] flex-1 space-y-1.5">
                <Label htmlFor="dev-quien">Quién contó *</Label>
                <Input id="dev-quien" value={quien} onChange={(e) => setQuien(e.target.value)} placeholder="Nombre" />
              </div>
              <Button className="h-10" disabled={!quien.trim() || cargando || piezas.length === 0 || porContar > 0 || detalles.some((d) => d.error) || guardar.isPending} onClick={() => guardar.mutate()}>
                {guardar.isPending && <Loader2 className="mr-1.5 h-4 w-4 animate-spin" />}
                {porContar > 0 ? `Faltan ${porContar} por contar` : "Registrar devolución"}
              </Button>
            </div>
          )}
        </>
      )}
    </div>
  );
}

import { useState } from "react";
import { CampoFecha } from "@/components/Forms/CampoFecha";
import { useSearchParams } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { EstadoError } from "@/components/EstadoError";
import { EsqueletoTarjetas } from "@/components/movil/Estados";
import { VistaRuta } from "@/components/MiRuta/VistaRuta";
import { MapaMiRuta } from "@/components/MiRuta/MapaMiRuta";
import { DetalleParada, type AvanceParada } from "@/components/MiRuta/DetalleParada";
import { useCan } from "@/hooks/useCan";
import { mensajeError } from "@/lib/errores";
import { formatFechaLarga } from "@/lib/formato";
import { bloqueoParada, hoyJornada, paradaActual } from "@/lib/hojaRuta";
import {
  descargarRemisionParada,
  hojaRuta,
  marcarParada,
  posicionActual,
  subirFotoParada,
  type ParadaHoja,
} from "@/integrations/supabase/apiHojaRuta";

function SaltarDialog({ parada, onClose, onHecho }: { parada: ParadaHoja; onClose: () => void; onHecho: () => void }) {
  const [nota, setNota] = useState("");
  const saltar = useMutation({
    mutationFn: () => marcarParada(parada.id, "omitida", { nota }),
    onSuccess: () => {
      toast.success("Parada saltada");
      onHecho();
      onClose();
    },
    onError: (e) => toast.error("No se pudo saltar la parada", { description: mensajeError(e) }),
  });
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-w-sm">
        <DialogHeader>
          <DialogTitle className="text-base">Saltar la parada {parada.orden} · {parada.evento ?? parada.lugar}</DialogTitle>
        </DialogHeader>
        <Textarea rows={2} className="text-base" placeholder="Motivo (obligatorio)" value={nota} onChange={(e) => setNota(e.target.value)} />
        <DialogFooter>
          <Button variant="ghost" onClick={onClose}>Cancelar</Button>
          <Button variant="destructive" disabled={!nota.trim() || saltar.isPending} onClick={() => saltar.mutate()}>Saltar</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/** F3.2 · hoja de ruta del conductor, pensada para el celular (lista → detalle de cada parada). */
export default function MiRutaPage() {
  const can = useCan();
  const esLogistica = can(["admin", "logistica"]);
  const [params, setParams] = useSearchParams();
  const fecha = params.get("fecha") ?? hoyJornada();
  const paradaId = params.get("parada");
  const [saltando, setSaltando] = useState<ParadaHoja | null>(null);
  const qc = useQueryClient();
  const { data = [], isLoading, error, refetch } = useQuery({ queryKey: ["hoja-ruta", fecha], queryFn: () => hojaRuta(fecha), refetchInterval: 60_000 });
  const recargar = () => qc.invalidateQueries({ queryKey: ["hoja-ruta", fecha] });

  const ir = (cambios: Record<string, string | null>, reemplazar = false) => {
    const p = new URLSearchParams(params);
    for (const [k, v] of Object.entries(cambios)) if (v == null) p.delete(k); else p.set(k, v);
    setParams(p, { replace: reemplazar });
  };

  const rutaDe = (id: string) => data.find((r) => r.paradas.some((p) => p.id === id));
  const paradaBase = paradaId ? data.flatMap((r) => r.paradas).find((p) => p.id === paradaId) ?? null : null;
  // #80 · al cargar en bodega se revisa lo que se lleva: la parada "cargue" toma la lista y la remisión de su entrega
  const parada = (() => {
    if (!paradaBase || paradaBase.tipo !== "cargue" || (paradaBase.carga?.length ?? 0) > 0) return paradaBase;
    const ps = rutaDe(paradaBase.id)?.paradas ?? [];
    const entrega = ps.find((x) => x.orden > paradaBase.orden && x.evento_id === paradaBase.evento_id && x.tipo !== "cargue" && x.tipo !== "regreso");
    return entrega && entrega.tipo !== "recogida" ? { ...paradaBase, carga: entrega.carga, remision: entrega.remision ?? paradaBase.remision } : paradaBase;
  })();

  const avanzar = async (p: ParadaHoja, a: AvanceParada) => {
    const [pos, fotoPath] = await Promise.all([posicionActual(), a.foto ? subirFotoParada(p.id, a.foto) : Promise.resolve(null)]);
    try {
      const r = await marcarParada(p.id, a.estado, { lat: pos?.lat, lng: pos?.lng, fotoPath, firma: a.firma, recibe: a.recibe, nota: a.nota });
      if (r.ruta_terminada) toast.success("Ruta terminada. ¡Gracias!");
      else if (a.estado === "hecha") toast.success("Parada cerrada");
      await recargar();
      if (a.estado === "hecha") ir({ parada: null }, true);
    } catch (e) {
      throw new Error(mensajeError(e));
    }
  };

  if (error) return <EstadoError titulo="No se pudo cargar la ruta" error={error} onRetry={() => refetch()} />;
  if (isLoading) return <EsqueletoTarjetas n={3} />;

  if (parada) {
    const ruta = rutaDe(parada.id)!;
    return (
      <div className="mx-auto max-w-2xl">
        <DetalleParada
          p={parada}
          puedeOperar={!ruta.es_apoyo || esLogistica}
          aviso={
            esLogistica
              ? null
              : ruta.fecha > hoyJornada()
                ? `Esta ruta es del ${formatFechaLarga(ruta.fecha)}: las paradas se marcan ese día.`
                : bloqueoParada(ruta.fecha, hoyJornada(), parada.id, paradaActual(ruta.paradas))
          }
          puedeSaltar={esLogistica}
          onVolver={() => ir({ parada: null })}
          onAvanzar={(a) => avanzar(parada, a)}
          onSaltar={() => setSaltando(parada)}
          onRemision={() =>
            descargarRemisionParada(parada.remision!.id, { nombre: parada.evento ?? "Evento", fecha: ruta.fecha }).catch((e) =>
              toast.error("No se pudo abrir la remisión", { description: mensajeError(e) })
            )
          }
        />
        {saltando && <SaltarDialog parada={saltando} onClose={() => setSaltando(null)} onHecho={() => { recargar(); ir({ parada: null }, true); }} />}
      </div>
    );
  }

  const esHoy = fecha === hoyJornada();
  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <header className="space-y-2 border-b border-border pb-4">
        <h1 className="font-serif text-[26px] leading-tight tracking-[-0.015em] text-foreground md:text-[30px]">{esHoy ? "Tu ruta de hoy" : "Tu ruta"}</h1>
        <div className="flex flex-wrap items-center gap-2 text-[13px] text-muted-foreground">
          <span className="first-letter:uppercase">{formatFechaLarga(fecha)}</span>
          <CampoFecha aria-label="Cambiar día" className="h-11 w-40 text-base sm:h-9 sm:text-sm" value={fecha} onChange={(v) => ir({ fecha: v || null })} />
          {!esHoy && <Button size="sm" variant="ghost" className="h-11 sm:h-9" onClick={() => ir({ fecha: null })}>Hoy</Button>}
        </div>
      </header>
      {data.length > 0 && <MapaMiRuta rutas={data} />}
      <VistaRuta rutas={data} fecha={fecha} esLogistica={esLogistica} onAbrir={(id) => ir({ parada: id })} />
    </div>
  );
}

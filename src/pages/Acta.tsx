import { useState } from "react";
import { Link, useParams } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { ArrowLeft, FileDown } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { EstadoError } from "@/components/EstadoError";
import {
  actaDeEvento,
  enviarReporte,
  resumenActa,
  RESULTADO_LABEL,
  type ResultadoEvento,
  type ResumenActa,
} from "@/integrations/supabase/apiActa";
import { useParametro } from "@/hooks/useParametro";
import { confirmar } from "@/lib/confirmar";
import { mensajeError } from "@/lib/errores";
import { formatCOP, formatFecha } from "@/lib/formato";
import { generarActaPDF } from "@/lib/acta-cierre-pdf";
import { cn } from "@/lib/utils";

function Bloque({ titulo, children }: { titulo: string; children: React.ReactNode }) {
  return (
    <section className="space-y-2 border-b border-border pb-4">
      <h2 className="text-[14px] font-semibold text-foreground">{titulo}</h2>
      {children}
    </section>
  );
}

function Resumen({ r }: { r: ResumenActa }) {
  return (
    <div className="space-y-4">
      <Bloque titulo="Consumos adicionales">
        {r.consumos.length === 0 ? (
          <p className="text-sm text-muted-foreground">Sin consumos adicionales.</p>
        ) : (
          <ul className="space-y-1 text-sm">
            {r.consumos.map((c, i) => (
              <li key={i} className="flex justify-between gap-2">
                <span>{c.cantidad} × {c.concepto}</span>
                <span className="shrink-0 tabular-nums">{formatCOP(c.subtotal)}</span>
              </li>
            ))}
            <li className="flex justify-between pt-1 font-medium">
              <span>Total</span>
              <span className="tabular-nums">{formatCOP(r.total_consumos)}</span>
            </li>
          </ul>
        )}
      </Bloque>
      <Bloque titulo="Menaje roto o faltante">
        {!r.menaje_contado ? (
          <p className="text-sm text-muted-foreground">Se cuenta al regresar a bodega; si algo falta o llega roto, bodega lo informa después.</p>
        ) : r.faltantes.length === 0 ? (
          <p className="text-sm">Todo el menaje volvió completo.</p>
        ) : (
          <ul className="space-y-1 text-sm">
            {r.faltantes.map((f, i) => (
              <li key={i} className="flex justify-between gap-2">
                <span>
                  {f.nombre}: {[f.rotos > 0 && `${f.rotos} rotos`, f.perdidos > 0 && `${f.perdidos} perdidos`].filter(Boolean).join(" y ")}
                </span>
                <span className="shrink-0 tabular-nums">{f.valor ? formatCOP(f.valor) : ""}</span>
              </li>
            ))}
          </ul>
        )}
      </Bloque>
      {r.incidentes.length > 0 && (
        <Bloque titulo="Incidentes">
          <ul className="space-y-1 text-sm">
            {r.incidentes.map((x, i) => (
              <li key={i}>
                {x.descripcion} <span className="text-xs text-muted-foreground">· {x.gravedad}</span>
              </li>
            ))}
          </ul>
        </Bloque>
      )}
    </div>
  );
}

const OPCIONES: ResultadoEvento[] = ["bien", "con_novedades", "con_problemas"];

/**
 * Reporte del encargado (antes acta de cierre, F1.4.7). En la práctica el cliente no firma al final del
 * evento: el encargado cuenta cómo salió, las novedades y lo que dijo el cliente. Pensado para el celular.
 */
export default function ActaPage() {
  const { eventoId = "" } = useParams();
  const qc = useQueryClient();
  const activa = Number(useParametro("acta_cierre_activa", 1)) !== 0;
  const acta = useQuery({ queryKey: ["acta", eventoId], queryFn: () => actaDeEvento(eventoId) });
  const resumen = useQuery({ queryKey: ["acta-resumen", eventoId], queryFn: () => resumenActa(eventoId), enabled: acta.isSuccess && !acta.data });
  const [resultado, setResultado] = useState<ResultadoEvento | null>(null);
  const [obs, setObs] = useState("");
  const [comentario, setComentario] = useState("");

  const enviar = useMutation({
    mutationFn: () => enviarReporte({ eventoId, resultado: resultado!, observaciones: obs, comentarioCliente: comentario }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["acta", eventoId] });
      toast.success("Reporte enviado: se avisó al comercial y a finanzas");
    },
    onError: (e) => toast.error("No se pudo enviar el reporte", { description: mensajeError(e) }),
  });

  const volver = (
    <Button asChild variant="ghost" size="sm" className="-ml-2 h-7 text-[11.5px] text-muted-foreground">
      <Link to="/hoy">
        <ArrowLeft className="mr-1 h-3.5 w-3.5" />
        Mis eventos
      </Link>
    </Button>
  );

  if (acta.error || resumen.error)
    return (
      <EstadoError
        titulo="No se pudo cargar el reporte"
        error={acta.error ?? resumen.error}
        onRetry={() => {
          acta.refetch();
          resumen.refetch();
        }}
      />
    );
  if (acta.isLoading || (!acta.data && resumen.isLoading))
    return <p className="py-16 text-center text-sm text-muted-foreground">Cargando…</p>;

  if (acta.data) {
    const a = acta.data;
    const firmada = !!a.firma_cliente;
    return (
      <div className="mx-auto max-w-xl space-y-5 pb-10">
        {volver}
        <header className="space-y-1">
          <h1 className="font-serif text-2xl">{a.resumen.evento.nombre}</h1>
          <p className="text-sm text-muted-foreground">
            {firmada ? "Acta de cierre firmada" : "Reporte del encargado"} · {formatFecha(a.resumen.evento.fecha)} ·{" "}
            {firmada ? `firmó ${a.cliente_nombre}${a.cliente_documento ? ` (CC ${a.cliente_documento})` : ""} · ` : ""}
            {a.encargado_nombre}
          </p>
          {a.resultado && (
            <p
              className={cn(
                "text-sm font-medium",
                a.resultado === "bien" ? "text-primary" : a.resultado === "con_novedades" ? "text-warning" : "text-destructive"
              )}
            >
              {RESULTADO_LABEL[a.resultado]}
            </p>
          )}
        </header>
        <Resumen r={a.resumen} />
        {a.observaciones && (
          <Bloque titulo={firmada ? "Observaciones" : "Novedades"}>
            <p className="whitespace-pre-line text-sm">{a.observaciones}</p>
          </Bloque>
        )}
        {a.comentario_cliente && (
          <Bloque titulo="Comentario del cliente">
            <p className="whitespace-pre-line text-sm">{a.comentario_cliente}</p>
          </Bloque>
        )}
        {firmada && (
          <Bloque titulo="Firma del cliente">
            <img src={a.firma_cliente!} alt={`Firma de ${a.cliente_nombre}`} className="h-28 rounded border border-border bg-white object-contain" />
          </Bloque>
        )}
        <Button
          variant="outline"
          className="h-11 w-full"
          onClick={() => generarActaPDF(a).catch((e) => toast.error("No se pudo generar el PDF", { description: mensajeError(e) }))}
        >
          <FileDown className="mr-2 h-4 w-4" />
          Descargar PDF
        </Button>
      </div>
    );
  }

  if (!activa) {
    return (
      <div className="mx-auto max-w-xl space-y-4">
        {volver}
        <p className="py-10 text-center text-sm text-muted-foreground">El reporte del encargado está desactivado en Parámetros.</p>
      </div>
    );
  }
  if (!resumen.data) {
    return (
      <div className="mx-auto max-w-xl space-y-4">
        {volver}
        <p className="py-10 text-center text-sm text-muted-foreground">No tienes acceso al reporte de este evento.</p>
      </div>
    );
  }

  const r = resumen.data;
  const listo = !!resultado && (resultado === "bien" || obs.trim().length > 0);
  return (
    <div className="mx-auto max-w-xl space-y-5 pb-10">
      {volver}
      <header className="space-y-1">
        <h1 className="font-serif text-2xl">{r.evento.nombre}</h1>
        <p className="text-sm text-muted-foreground">
          Reporte del encargado ·{" "}
          {[r.evento.cliente, formatFecha(r.evento.fecha), r.evento.invitados ? `${r.evento.invitados} invitados` : null].filter(Boolean).join(" · ")}
        </p>
      </header>

      <section className="space-y-2">
        <Label>¿Cómo salió el evento? *</Label>
        <div className="grid grid-cols-3 gap-2" role="radiogroup" aria-label="Cómo salió el evento">
          {OPCIONES.map((o) => (
            <button
              key={o}
              type="button"
              role="radio"
              aria-checked={resultado === o}
              onClick={() => setResultado(o)}
              className={cn(
                "min-h-[44px] rounded-md border px-2 text-sm transition-colors",
                resultado === o ? "border-primary bg-primary text-primary-foreground" : "border-input hover:bg-muted/60"
              )}
            >
              {RESULTADO_LABEL[o]}
            </button>
          ))}
        </div>
      </section>

      <div className="space-y-1.5">
        <Label htmlFor="rep-obs">Novedades {resultado && resultado !== "bien" ? "*" : "(opcional)"}</Label>
        <Textarea
          id="rep-obs"
          rows={4}
          value={obs}
          onChange={(e) => setObs(e.target.value)}
          placeholder="Qué pasó: llegó tarde algo, faltó personal, el cliente pidió más, se dañó algo…"
        />
      </div>
      <div className="space-y-1.5">
        <Label htmlFor="rep-cliente">Comentario del cliente (opcional)</Label>
        <Textarea id="rep-cliente" rows={2} value={comentario} onChange={(e) => setComentario(e.target.value)} placeholder="Lo que dijo el cliente al final" />
      </div>

      <div className="space-y-2 border-t border-border pt-4">
        <p className="text-[13px] font-medium text-foreground">Lo que ya quedó registrado</p>
        <Resumen r={r} />
      </div>

      <Button
        className="h-12 w-full text-base"
        disabled={!listo || enviar.isPending}
        onClick={async () => {
          if (await confirmar({ title: "¿Enviar el reporte?", description: "Le llega al comercial y a finanzas, y ya no se puede editar.", confirmText: "Enviar reporte" }))
            enviar.mutate();
        }}
      >
        {enviar.isPending ? "Enviando…" : "Enviar reporte"}
      </Button>
    </div>
  );
}

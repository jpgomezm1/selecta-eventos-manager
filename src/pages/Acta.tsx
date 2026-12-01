import { useState } from "react";
import { Link, useParams } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { ArrowLeft, FileDown } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { EstadoError } from "@/components/EstadoError";
import { FirmaPad } from "@/components/FirmaPad";
import { actaDeEvento, firmarActa, resumenActa, type ResumenActa } from "@/integrations/supabase/apiActa";
import { useParametro } from "@/hooks/useParametro";
import { confirmar } from "@/lib/confirmar";
import { mensajeError } from "@/lib/errores";
import { formatCOP, formatFecha } from "@/lib/formato";
import { generarActaPDF } from "@/lib/acta-cierre-pdf";

function Resumen({ r }: { r: ResumenActa }) {
  return (
    <div className="space-y-4">
      <Card className="space-y-2 p-4">
        <p className="kicker text-muted-foreground">Consumos adicionales</p>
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
            <li className="flex justify-between border-t border-border pt-1 font-medium">
              <span>Total</span>
              <span className="tabular-nums">{formatCOP(r.total_consumos)}</span>
            </li>
          </ul>
        )}
      </Card>
      <Card className="space-y-2 p-4">
        <p className="kicker text-muted-foreground">Menaje roto o faltante</p>
        {!r.menaje_contado ? (
          <p className="text-sm text-muted-foreground">El menaje se cuenta al regresar a bodega; si algo falta o llega roto, se informa después del evento.</p>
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
      </Card>
      {r.incidentes.length > 0 && (
        <Card className="space-y-2 p-4">
          <p className="kicker text-muted-foreground">Incidentes</p>
          <ul className="space-y-1 text-sm">
            {r.incidentes.map((x, i) => (
              <li key={i}>{x.descripcion} <span className="text-xs text-muted-foreground">· {x.gravedad}</span></li>
            ))}
          </ul>
        </Card>
      )}
    </div>
  );
}

/** F1.4.7 · acta digital de cierre con firma del cliente en pantalla. */
export default function ActaPage() {
  const { eventoId = "" } = useParams();
  const qc = useQueryClient();
  const activa = Number(useParametro("acta_cierre_activa", 1)) !== 0;
  const acta = useQuery({ queryKey: ["acta", eventoId], queryFn: () => actaDeEvento(eventoId) });
  const resumen = useQuery({ queryKey: ["acta-resumen", eventoId], queryFn: () => resumenActa(eventoId), enabled: acta.isSuccess && !acta.data });
  const [cliente, setCliente] = useState("");
  const [documento, setDocumento] = useState("");
  const [encargado, setEncargado] = useState("");
  const [obs, setObs] = useState("");
  const [firma, setFirma] = useState<string | null>(null);

  const firmar = useMutation({
    mutationFn: () => firmarActa({ eventoId, clienteNombre: cliente, clienteDocumento: documento, firma: firma!, encargadoNombre: encargado, observaciones: obs }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["acta", eventoId] });
      toast.success("Acta firmada: se avisó al comercial y a finanzas");
    },
    onError: (e) => toast.error("No se pudo firmar el acta", { description: mensajeError(e) }),
  });

  const volver = (
    <Button asChild variant="ghost" size="sm" className="-ml-2">
      <Link to="/hoy"><ArrowLeft className="mr-1 h-4 w-4" />Mis eventos</Link>
    </Button>
  );

  if (acta.error || resumen.error)
    return <EstadoError titulo="No se pudo cargar el acta" error={acta.error ?? resumen.error} onRetry={() => { acta.refetch(); resumen.refetch(); }} />;
  if (acta.isLoading || (!acta.data && resumen.isLoading)) return <p className="py-16 text-center text-sm text-muted-foreground">Cargando acta…</p>;

  if (acta.data) {
    const a = acta.data;
    return (
      <div className="mx-auto max-w-xl space-y-4 pb-10">
        {volver}
        <div>
          <p className="kicker text-muted-foreground">Acta de cierre · firmada</p>
          <h1 className="font-serif text-2xl">{a.resumen.evento.nombre}</h1>
          <p className="text-sm text-muted-foreground">
            {formatFecha(a.resumen.evento.fecha)} · firmó {a.cliente_nombre}
            {a.cliente_documento ? ` (CC ${a.cliente_documento})` : ""} · encargado {a.encargado_nombre}
          </p>
        </div>
        <Resumen r={a.resumen} />
        {a.observaciones && <Card className="p-4 text-sm"><p className="kicker mb-1 text-muted-foreground">Observaciones</p>{a.observaciones}</Card>}
        <Card className="p-4">
          <p className="kicker mb-2 text-muted-foreground">Firma del cliente</p>
          <img src={a.firma_cliente} alt={`Firma de ${a.cliente_nombre}`} className="h-28 rounded border border-border bg-white object-contain" />
        </Card>
        <Button className="h-11 w-full" onClick={() => generarActaPDF(a).catch((e) => toast.error("No se pudo generar el PDF", { description: mensajeError(e) }))}>
          <FileDown className="mr-2 h-4 w-4" />Descargar PDF
        </Button>
      </div>
    );
  }

  if (!activa) {
    return (
      <div className="mx-auto max-w-xl space-y-4">
        {volver}
        <Card className="p-6 text-center text-sm text-muted-foreground">El acta de cierre está desactivada en Parámetros.</Card>
      </div>
    );
  }
  if (!resumen.data) {
    return (
      <div className="mx-auto max-w-xl space-y-4">
        {volver}
        <Card className="p-6 text-center text-sm text-muted-foreground">No tienes acceso al acta de este evento.</Card>
      </div>
    );
  }

  const r = resumen.data;
  const listo = cliente.trim() && encargado.trim() && firma;
  return (
    <div className="mx-auto max-w-xl space-y-4 pb-10">
      {volver}
      <div>
        <p className="kicker text-muted-foreground">Acta de cierre</p>
        <h1 className="font-serif text-2xl">{r.evento.nombre}</h1>
        <p className="text-sm text-muted-foreground">
          {[r.evento.cliente, formatFecha(r.evento.fecha), r.evento.invitados ? `${r.evento.invitados} invitados` : null].filter(Boolean).join(" · ")}
        </p>
      </div>
      <Resumen r={r} />
      <Card className="space-y-3 p-4">
        <div className="space-y-1.5">
          <Label htmlFor="acta-obs">Observaciones del cliente o del encargado</Label>
          <Textarea id="acta-obs" rows={3} value={obs} onChange={(e) => setObs(e.target.value)} />
        </div>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div className="space-y-1.5">
            <Label htmlFor="acta-cliente">Firma por el cliente *</Label>
            <Input id="acta-cliente" className="h-11" value={cliente} onChange={(e) => setCliente(e.target.value)} placeholder="Nombre completo" />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="acta-doc">Cédula</Label>
            <Input id="acta-doc" inputMode="numeric" className="h-11" value={documento} onChange={(e) => setDocumento(e.target.value)} />
          </div>
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="acta-enc">Encargado de Selecta *</Label>
          <Input id="acta-enc" className="h-11" value={encargado} onChange={(e) => setEncargado(e.target.value)} placeholder="Nombre completo" />
        </div>
        <FirmaPad etiqueta="Firma del cliente" onChange={setFirma} />
      </Card>
      <Button
        className="h-12 w-full text-base"
        disabled={!listo || firmar.isPending}
        onClick={async () => {
          if (await confirmar({ title: "¿Firmar el acta?", description: "Queda guardada tal como está ahora y no se puede volver a firmar.", confirmText: "Firmar acta" }))
            firmar.mutate();
        }}
      >
        {firmar.isPending ? "Firmando…" : "Firmar acta"}
      </Button>
    </div>
  );
}

import { useState } from "react";
import { CampoFecha } from "@/components/Forms/CampoFecha";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { CalendarClock, ChevronDown, Loader2, MailCheck, PauseCircle, RefreshCw, Send } from "lucide-react";
import { Button } from "@/components/ui/button";
import { EstadoPunto } from "@/components/Layout/EstadoPunto";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Switch } from "@/components/ui/switch";
import { EstadoError } from "@/components/EstadoError";
import {
  etiquetaPaso,
  generarCobranzaAhora,
  guardarPlantilla,
  levantarPausa,
  listCorreosCobranza,
  listPausas,
  listPlantillas,
  registrarCompromiso,
  revisarCorreo,
  solicitarPausa,
  type CorreoCobranza,
  type PlantillaCobranza,
} from "@/integrations/supabase/apiCobranza";
import { useParametro } from "@/hooks/useParametro";
import { confirmar } from "@/lib/confirmar";
import { mensajeError } from "@/lib/errores";
import { formatFecha } from "@/lib/formato";
import { cn } from "@/lib/utils";

const ESTADO: Record<string, string> = {
  borrador: "Borrador",
  sin_correo: "Sin correo del cliente",
  aprobado: "Aprobado · sale en minutos",
  enviado: "Enviado",
  descartado: "Descartado",
  error: "No salió",
};

function Pendiente({ c, onListo }: { c: CorreoCobranza; onListo: () => void }) {
  const [abierto, setAbierto] = useState(false);
  const [para, setPara] = useState(c.para ?? "");
  const [asunto, setAsunto] = useState(c.asunto);
  const [cuerpo, setCuerpo] = useState(c.cuerpo);
  const [compromiso, setCompromiso] = useState("");
  const [nota, setNota] = useState("");
  const [motivoPausa, setMotivoPausa] = useState("");

  const aprobar = useMutation({
    mutationFn: () => revisarCorreo(c.id, "aprobar", { para, asunto, cuerpo }),
    onSuccess: () => {
      toast.success("Aprobado: sale en la próxima corrida (máx. 10 min)");
      onListo();
    },
    onError: (e) => toast.error("No se pudo aprobar", { description: mensajeError(e) }),
  });
  const descartar = useMutation({
    mutationFn: () => revisarCorreo(c.id, "descartar"),
    onSuccess: () => {
      toast.success("Descartado");
      onListo();
    },
    onError: (e) => toast.error("No se pudo descartar", { description: mensajeError(e) }),
  });
  const comprometer = useMutation({
    mutationFn: () => registrarCompromiso(c.factura_id, compromiso, nota),
    onSuccess: () => {
      toast.success(`Compromiso registrado: el cobro de esta factura se pausa hasta el ${formatFecha(compromiso)}`);
      onListo();
    },
    onError: (e) => toast.error("No se pudo registrar", { description: mensajeError(e) }),
  });
  const pausar = useMutation({
    mutationFn: () => solicitarPausa(c.factura?.cliente_id ?? null, null, null, motivoPausa),
    onSuccess: () => {
      toast.success("Pausa del cliente enviada a aprobación");
      onListo();
    },
    onError: (e) => toast.error("No se pudo pedir la pausa", { description: mensajeError(e) }),
  });

  return (
    <div className="space-y-2 border-b border-border px-2 py-3">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <p className="text-[14px] font-medium">
            Factura {c.factura?.numero} · {c.factura?.cliente_nombre ?? "cliente"}
          </p>
          <p className="text-[12px] text-muted-foreground">
            Paso: {etiquetaPaso(c.paso)} del vencimiento · {c.para ?? "sin correo"}
            {c.cc.length > 0 ? ` · copia a ${c.cc.length}` : ""}
          </p>
        </div>
        <EstadoPunto tono={c.estado === "error" ? "destructive" : c.estado === "sin_correo" ? "warning" : "muted"}>
          {ESTADO[c.estado]}
        </EstadoPunto>
      </div>
      {c.error && <p className="text-xs text-destructive">{c.error}</p>}
      <p className="text-[13px]">{c.asunto}</p>
      <Button variant="ghost" size="sm" className="-ml-2 h-8 text-muted-foreground" onClick={() => setAbierto((v) => !v)} aria-expanded={abierto}>
        <ChevronDown className={cn("mr-1 h-4 w-4 transition-transform", abierto && "rotate-180")} />
        {abierto ? "Cerrar" : "Revisar y editar"}
      </Button>
      {abierto && (
        <div className="space-y-3">
          <div className="space-y-1">
            <Label htmlFor={`para-${c.id}`} className="text-xs">Para</Label>
            <Input id={`para-${c.id}`} value={para} onChange={(e) => setPara(e.target.value)} placeholder="correo@cliente.com" />
          </div>
          <div className="space-y-1">
            <Label htmlFor={`asunto-${c.id}`} className="text-xs">Asunto</Label>
            <Input id={`asunto-${c.id}`} value={asunto} onChange={(e) => setAsunto(e.target.value)} />
          </div>
          <div className="space-y-1">
            <Label htmlFor={`cuerpo-${c.id}`} className="text-xs">Mensaje</Label>
            <Textarea id={`cuerpo-${c.id}`} rows={7} value={cuerpo} onChange={(e) => setCuerpo(e.target.value)} />
          </div>
          {c.cc.length > 0 && <p className="text-xs text-muted-foreground">Copia: {c.cc.join(", ")}</p>}
          <div className="flex flex-wrap justify-end gap-2">
            <Button variant="ghost" disabled={descartar.isPending} onClick={() => descartar.mutate()}>Descartar</Button>
            <Button
              disabled={!para.trim() || aprobar.isPending}
              onClick={async () => {
                if (await confirmar({ title: `¿Enviar este correo a ${para}?`, description: "Sale desde el buzón de Selecta en los próximos minutos. No se puede recoger.", confirmText: "Aprobar y enviar" }))
                  aprobar.mutate();
              }}
            >
              {aprobar.isPending ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Send className="mr-2 h-4 w-4" />}
              Aprobar y enviar
            </Button>
          </div>
          <div className="grid grid-cols-1 gap-3 border-t border-border pt-3 sm:grid-cols-2">
            <div className="space-y-1">
              <p className="text-xs font-medium">El cliente se comprometió a pagar</p>
              <div className="flex gap-2">
                <CampoFecha aria-label="Fecha del compromiso" value={compromiso} onChange={(v) => setCompromiso(v)} />
                <Button variant="outline" size="sm" disabled={!compromiso || comprometer.isPending} onClick={() => comprometer.mutate()}>
                  <CalendarClock className="mr-1 h-4 w-4" />Registrar
                </Button>
              </div>
              <Input className="h-8 text-xs" placeholder="Nota (opcional)" value={nota} onChange={(e) => setNota(e.target.value)} />
            </div>
            <div className="space-y-1">
              <p className="text-xs font-medium">Pausar el cobro de este cliente (pide aprobación)</p>
              <div className="flex gap-2">
                <Input placeholder="Motivo" value={motivoPausa} onChange={(e) => setMotivoPausa(e.target.value)} />
                <Button variant="outline" size="sm" disabled={!motivoPausa.trim() || pausar.isPending} onClick={() => pausar.mutate()}>
                  <PauseCircle className="mr-1 h-4 w-4" />Pedir
                </Button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

function Plantilla({ p, onListo }: { p: PlantillaCobranza; onListo: () => void }) {
  const [asunto, setAsunto] = useState(p.asunto);
  const [cuerpo, setCuerpo] = useState(p.cuerpo);
  const guardar = useMutation({
    mutationFn: (patch: Partial<PlantillaCobranza>) => guardarPlantilla(p.id, patch),
    onSuccess: () => {
      toast.success("Plantilla guardada");
      onListo();
    },
    onError: (e) => toast.error("No se pudo guardar", { description: mensajeError(e) }),
  });
  return (
    <div className="space-y-2 px-2 py-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-sm font-medium">{etiquetaPaso(p.paso)} del vencimiento{p.copia_aprobadoras ? " · con copia a aprobadoras" : ""}</p>
        <div className="flex items-center gap-2 text-xs">
          <Switch id={`activa-${p.id}`} checked={p.activo} onCheckedChange={(v) => guardar.mutate({ activo: v })} />
          <Label htmlFor={`activa-${p.id}`}>Activa</Label>
        </div>
      </div>
      <Input aria-label="Asunto de la plantilla" value={asunto} onChange={(e) => setAsunto(e.target.value)} />
      <Textarea aria-label="Mensaje de la plantilla" rows={5} value={cuerpo} onChange={(e) => setCuerpo(e.target.value)} />
      {(asunto !== p.asunto || cuerpo !== p.cuerpo) && (
        <div className="flex justify-end">
          <Button size="sm" disabled={guardar.isPending} onClick={() => guardar.mutate({ asunto, cuerpo })}>Guardar</Button>
        </div>
      )}
    </div>
  );
}

/**
 * Cobranza (F1.6): cartas de cobro por factura según los días del vencimiento.
 * En modo borrador (parámetro cobranza_automatica = 0) nada sale sin que
 * finanzas lo apruebe aquí.
 */
export function BandejaCobranza() {
  const qc = useQueryClient();
  const automatica = Number(useParametro("cobranza_automatica", 0)) === 1;
  const [verPlantillas, setVerPlantillas] = useState(false);
  const [verTodos, setVerTodos] = useState(false);
  const correos = useQuery({ queryKey: ["cobranza-correos"], queryFn: listCorreosCobranza });
  const pausas = useQuery({ queryKey: ["cobranza-pausas"], queryFn: listPausas });
  const plantillas = useQuery({ queryKey: ["cobranza-plantillas"], queryFn: listPlantillas, enabled: verPlantillas });
  const refrescar = () => ["cobranza-correos", "cobranza-pausas", "cobranza-plantillas"].forEach((k) => qc.invalidateQueries({ queryKey: [k] }));

  const generar = useMutation({
    mutationFn: generarCobranzaAhora,
    onSuccess: (n) => {
      toast.success(n ? `${n} ${n === 1 ? "carta nueva" : "cartas nuevas"}` : "No hay cartas nuevas por hoy");
      refrescar();
    },
    onError: (e) => toast.error("No se pudo revisar", { description: mensajeError(e) }),
  });
  const levantar = useMutation({
    mutationFn: levantarPausa,
    onSuccess: () => {
      toast.success("Pausa levantada");
      refrescar();
    },
    onError: (e) => toast.error("No se pudo levantar", { description: mensajeError(e) }),
  });

  if (correos.error) return <EstadoError titulo="No se pudo cargar la cobranza" error={correos.error} onRetry={() => correos.refetch()} />;
  const lista = correos.data ?? [];
  const pendientes = lista.filter((c) => ["borrador", "sin_correo", "error"].includes(c.estado));
  const conCorreo = pendientes.filter((c) => c.estado !== "sin_correo");
  const sinCorreo = pendientes.filter((c) => c.estado === "sin_correo");
  const salidos = lista.filter((c) => ["aprobado", "enviado"].includes(c.estado)).slice(0, verTodos ? 100 : 10);

  return (
    <div className="space-y-8">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <EstadoPunto tono={automatica ? "warning" : "primary"}>
            {automatica ? "Modo automático: los correos salen solos" : "Modo borrador: nada sale sin aprobación"}
          </EstadoPunto>
          <span className="hidden text-[12px] text-muted-foreground sm:inline">Se cambia en Parámetros (cobranza_automatica)</span>
        </div>
        <div className="flex gap-2">
          <Button variant="ghost" size="sm" onClick={() => setVerPlantillas((v) => !v)}>{verPlantillas ? "Ocultar plantillas" : "Plantillas"}</Button>
          <Button size="sm" disabled={generar.isPending} onClick={() => generar.mutate()}>
            <RefreshCw className={cn("mr-2 h-4 w-4", generar.isPending && "animate-spin")} />Revisar facturas ahora
          </Button>
        </div>
      </div>

      {verPlantillas && (
        <section>
          <h3 className="text-[15px] font-semibold text-foreground">Plantillas</h3>
          <p className="mt-0.5 text-[13px] text-muted-foreground">
            Datos que se rellenan solos: {"{cliente}"} {"{numero}"} {"{saldo}"} {"{vencimiento}"} {"{dias_mora}"} {"{empresa}"}
          </p>
          <div className="mt-2 divide-y divide-border border-y border-border">
            {(plantillas.data ?? []).map((p) => <Plantilla key={p.id} p={p} onListo={refrescar} />)}
          </div>
        </section>
      )}

      {correos.isLoading ? (
        <p className="py-10 text-center text-sm text-muted-foreground">Cargando…</p>
      ) : (
        <>
          <section>
            <h3 className="text-[15px] font-semibold text-foreground">
              Para revisar <span className="font-normal tabular-nums text-muted-foreground">{conCorreo.length}</span>
            </h3>
            {conCorreo.length === 0 ? (
              <p className="mt-1 text-[13px] text-muted-foreground">Nada pendiente.</p>
            ) : (
              <div className="mt-2 border-t border-border">
                {conCorreo.map((c) => <Pendiente key={c.id} c={c} onListo={refrescar} />)}
              </div>
            )}
          </section>

          {sinCorreo.length > 0 && (
            <section>
              <h3 className="text-[15px] font-semibold text-foreground">
                Sin correo del cliente <span className="font-normal tabular-nums text-muted-foreground">{sinCorreo.length}</span>
              </h3>
              <p className="mt-0.5 text-[13px] text-muted-foreground">Carga el correo en la ficha del cliente o escríbelo aquí al revisar.</p>
              <div className="mt-2 border-t border-border">
                {sinCorreo.slice(0, verTodos ? 200 : 5).map((c) => <Pendiente key={c.id} c={c} onListo={refrescar} />)}
              </div>
              {sinCorreo.length > 5 && !verTodos && <Button variant="link" size="sm" onClick={() => setVerTodos(true)}>Ver todas</Button>}
            </section>
          )}

          {(pausas.data ?? []).length > 0 && (
            <section>
              <h3 className="text-[15px] font-semibold text-foreground">Cobro en pausa</h3>
              <div className="mt-2 divide-y divide-border border-y border-border">
                {(pausas.data ?? []).map((p) => (
                  <div key={p.id} className="flex flex-wrap items-center gap-3 px-2 py-2.5 text-[13px]">
                    <PauseCircle className="h-4 w-4 text-muted-foreground" />
                    <span className="min-w-0 flex-1">
                      {p.facturas_venta ? `Factura ${p.facturas_venta.numero}` : `Cliente ${p.clientes?.nombre ?? ""}`} · {p.motivo}
                      <span className="text-[12px] text-muted-foreground"> · {p.origen === "compromiso" ? "compromiso de pago" : "aprobada"} · {p.hasta ? `hasta ${formatFecha(p.hasta)}` : "sin fecha"}</span>
                    </span>
                    <Button variant="ghost" size="sm" disabled={levantar.isPending} onClick={() => levantar.mutate(p.id)}>Levantar</Button>
                  </div>
                ))}
              </div>
            </section>
          )}

          {salidos.length > 0 && (
            <section>
              <h3 className="text-[15px] font-semibold text-foreground">Enviados</h3>
              <div className="mt-2 divide-y divide-border border-y border-border">
                {salidos.map((c) => (
                  <div key={c.id} className="flex flex-wrap items-center gap-3 px-2 py-2.5 text-[13px]">
                    <MailCheck className="h-4 w-4 text-muted-foreground" />
                    <span className="min-w-0 flex-1 truncate">Factura {c.factura?.numero} · {c.asunto}</span>
                    {!!c.respuestas && <EstadoPunto tono="primary">{c.respuestas} {c.respuestas === 1 ? "respuesta" : "respuestas"} en Soportes</EstadoPunto>}
                    <span className="text-xs text-muted-foreground">{c.enviado_at ? formatFecha(c.enviado_at) : ESTADO[c.estado]}</span>
                  </div>
                ))}
              </div>
            </section>
          )}
        </>
      )}
    </div>
  );
}

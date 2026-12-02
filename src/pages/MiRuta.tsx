import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Camera, ChevronDown, Clock, FileText, Loader2, MapPin, Navigation, Phone, Truck, TriangleAlert } from "lucide-react";
import { PageHeader } from "@/components/Layout/PageHeader";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { EstadoError } from "@/components/EstadoError";
import { FirmaPad } from "@/components/FirmaPad";
import { useCan } from "@/hooks/useCan";
import { mensajeError } from "@/lib/errores";
import { formatFecha, formatNumero } from "@/lib/formato";
import { cn } from "@/lib/utils";
import {
  ETIQUETA_TIPO,
  enlaceGoogleMaps,
  enlaceTelefono,
  enlaceWaze,
  hoyJornada,
  minutosDeRetraso,
  paradaActual,
  pideEvidencia,
  siguienteAccion,
  totalesPorEmbalaje,
  type EstadoParada,
} from "@/lib/hojaRuta";
import {
  descargarRemisionParada,
  hojaRuta,
  marcarParada,
  posicionActual,
  subirFotoParada,
  type ParadaHoja,
  type RutaHoja,
} from "@/integrations/supabase/apiHojaRuta";

const hora = (iso: string | null) =>
  iso ? new Date(iso).toLocaleTimeString("es-CO", { hour: "numeric", minute: "2-digit", timeZone: "America/Bogota" }) : "—";

const ESTADO_PARADA: Record<EstadoParada, string> = {
  pendiente: "Pendiente",
  en_ruta: "En camino",
  llego: "En el sitio",
  hecha: "Hecha",
  omitida: "Saltada",
};

function CerrarDialog({ parada, onClose, onHecho }: { parada: ParadaHoja; onClose: () => void; onHecho: () => void }) {
  const [foto, setFoto] = useState<File | null>(null);
  const [firma, setFirma] = useState<string | null>(null);
  const [recibe, setRecibe] = useState("");
  const [nota, setNota] = useState("");
  const accion = siguienteAccion(parada.tipo, parada.estado)!;
  const cerrar = useMutation({
    mutationFn: async () => {
      const [pos, fotoPath] = await Promise.all([posicionActual(), foto ? subirFotoParada(parada.id, foto) : Promise.resolve(null)]);
      return marcarParada(parada.id, "hecha", { lat: pos?.lat, lng: pos?.lng, fotoPath, firma, recibe, nota });
    },
    onSuccess: (r) => {
      toast.success(r.ruta_terminada ? "Ruta terminada. ¡Gracias!" : `${accion.etiqueta}: ${parada.evento ?? parada.lugar}`);
      onHecho();
      onClose();
    },
    onError: (e) => toast.error("No se pudo cerrar la parada", { description: mensajeError(e) }),
  });
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle className="text-base">{accion.etiqueta} · {parada.evento ?? parada.lugar}</DialogTitle>
          <DialogDescription>Toma una foto de lo entregado o pide la firma de quien recibe (al menos una de las dos).</DialogDescription>
        </DialogHeader>
        <div className="space-y-3">
          <label className="flex cursor-pointer items-center gap-2 rounded-md border border-input px-3 py-3 text-sm hover:bg-muted/40">
            <Camera className="h-4 w-4" />
            {foto ? foto.name : "Tomar foto"}
            <input type="file" accept="image/*" capture="environment" className="hidden" onChange={(e) => setFoto(e.target.files?.[0] ?? null)} />
          </label>
          <div className="space-y-1">
            <Label htmlFor="recibe" className="text-xs">Quién recibe</Label>
            <Input id="recibe" value={recibe} onChange={(e) => setRecibe(e.target.value)} placeholder="Nombre" />
          </div>
          <FirmaPad etiqueta="Firma de quien recibe" onChange={setFirma} />
          <Textarea rows={2} placeholder="Novedades (opcional): faltó algo, llegó dañado…" value={nota} onChange={(e) => setNota(e.target.value)} />
          {parada.tipo === "recogida" && (
            <p className="text-xs text-muted-foreground">El menaje se cuenta al llegar a bodega, no aquí.</p>
          )}
        </div>
        <DialogFooter>
          <Button variant="ghost" onClick={onClose}>Cancelar</Button>
          <Button disabled={(!foto && !firma) || cerrar.isPending} onClick={() => cerrar.mutate()}>
            {cerrar.isPending && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}{accion.etiqueta}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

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
        <Textarea rows={2} placeholder="Motivo (obligatorio)" value={nota} onChange={(e) => setNota(e.target.value)} />
        <DialogFooter>
          <Button variant="ghost" onClick={onClose}>Cancelar</Button>
          <Button variant="destructive" disabled={!nota.trim() || saltar.isPending} onClick={() => saltar.mutate()}>Saltar</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function Carga({ p }: { p: ParadaHoja }) {
  const [abierta, setAbierta] = useState(false);
  if (p.alimentos) {
    return (
      <p className="text-[13px]">
        <span className="font-medium">Comida:</span> {formatNumero(p.alimentos.porciones)} porciones · {p.alimentos.cavas} cavas
      </p>
    );
  }
  if (!p.carga || p.carga.length === 0) return null;
  const totales = totalesPorEmbalaje(p.carga);
  return (
    <div className="text-[13px]">
      <button type="button" className="flex items-center gap-1 font-medium" onClick={() => setAbierta((a) => !a)} aria-expanded={abierta}>
        <ChevronDown className={cn("h-4 w-4 transition-transform", abierta && "rotate-180")} />
        {p.tipo === "recogida" ? "Recoger" : "Llevar"}:{" "}
        {totales.map((t) => `${t.embalajes != null ? `${t.embalajes} ${t.embalaje}` : `${formatNumero(t.unidades)} u. ${t.embalaje.toLowerCase()}`}`).join(" · ")}
      </button>
      {abierta && (
        <ul className="mt-1 space-y-0.5 pl-5 text-muted-foreground">
          {p.carga.map((i) => (
            <li key={i.nombre}>
              {formatNumero(i.cantidad)} {i.nombre}
              {i.embalajes != null && ` · ${i.embalajes} ${i.embalaje}`}
              {i.ubicacion && p.tipo !== "recogida" && ` · ${i.ubicacion}`}
            </li>
          ))}
        </ul>
      )}
      {(p.viajes ?? 1) > 1 && <p className="text-xs text-warning">Este evento va en {p.viajes} viajes: lleva la parte que te asignó bodega.</p>}
    </div>
  );
}

function ParadaCard({ p, ruta, actual, puedeOperar, puedeSaltar, onCambio }: {
  p: ParadaHoja; ruta: RutaHoja; actual: boolean; puedeOperar: boolean; puedeSaltar: boolean; onCambio: () => void;
}) {
  const [cerrando, setCerrando] = useState(false);
  const [saltando, setSaltando] = useState(false);
  const accion = siguienteAccion(p.tipo, p.estado);
  const avanzar = useMutation({
    mutationFn: async (estado: EstadoParada) => {
      const pos = await posicionActual();
      return marcarParada(p.id, estado, { lat: pos?.lat, lng: pos?.lng });
    },
    onSuccess: (r) => {
      if (r.ruta_terminada) toast.success("Ruta terminada. ¡Gracias!");
      onCambio();
    },
    onError: (e) => toast.error("No se pudo marcar la parada", { description: mensajeError(e) }),
  });
  const cerrada = p.estado === "hecha" || p.estado === "omitida";
  const retraso = minutosDeRetraso(p.llegada_estimada, p.llegada_real);
  const tel = enlaceTelefono(p.contacto?.telefono);
  const telEnc = enlaceTelefono(p.contacto?.encargado_telefono);
  const r = p.restricciones;

  return (
    <Card className={cn("space-y-2 p-4", actual && "border-primary", cerrada && "opacity-70")}>
      <div className="flex items-start justify-between gap-2">
        <div>
          <p className="text-xs text-muted-foreground">
            {p.orden}. {ETIQUETA_TIPO[p.tipo]}
          </p>
          <p className="font-medium">{p.evento ?? p.lugar}</p>
          {p.evento && <p className="flex items-center gap-1 text-[13px] text-muted-foreground"><MapPin className="h-3.5 w-3.5" />{r?.direccion ?? p.lugar}</p>}
        </div>
        <Badge variant="outline" className="shrink-0 font-normal">{ESTADO_PARADA[p.estado]}</Badge>
      </div>

      <p className="flex flex-wrap items-center gap-x-3 text-[13px]">
        <span className="flex items-center gap-1"><Clock className="h-3.5 w-3.5" />Llegar {hora(p.llegada_estimada)} · salir {hora(p.salida_estimada)}</span>
        {p.llegada_real && (
          <span className={cn(retraso != null && retraso > 15 ? "text-warning" : "text-muted-foreground")}>
            llegó {hora(p.llegada_real)}{p.salida_real ? ` · salió ${hora(p.salida_real)}` : ""}
          </span>
        )}
      </p>

      {r && (r.horario_cargue || r.acceso_camion || r.notas || r.tiene_cocina === false) && (
        <div className="rounded-md bg-muted/50 p-2 text-[13px]">
          <p className="flex items-center gap-1 font-medium"><TriangleAlert className="h-3.5 w-3.5 text-warning" />Restricciones del lugar</p>
          {r.horario_cargue && (r.horario_cargue.desde || r.horario_cargue.hasta) && (
            <p>Cargue y descargue de {r.horario_cargue.desde ?? "—"} a {r.horario_cargue.hasta ?? "—"}</p>
          )}
          {r.acceso_camion && <p>Acceso del camión: {r.acceso_camion}</p>}
          {r.tiene_cocina === false && p.tipo === "entrega_cocina" && <p>El lugar no tiene cocina.</p>}
          {r.notas && <p>{r.notas}</p>}
        </div>
      )}

      <Carga p={p} />

      {p.contacto && (p.contacto.cliente || p.contacto.encargado) && (
        <div className="flex flex-wrap gap-2 text-[13px]">
          {p.contacto.cliente && (
            tel ? <a className="inline-flex items-center gap-1 underline" href={tel}><Phone className="h-3.5 w-3.5" />{p.contacto.cliente}</a>
                : <span>Cliente: {p.contacto.cliente}</span>
          )}
          {p.contacto.encargado && (
            telEnc ? <a className="inline-flex items-center gap-1 underline" href={telEnc}><Phone className="h-3.5 w-3.5" />{p.contacto.encargado} (encargado)</a>
                   : <span>Encargado: {p.contacto.encargado}</span>
          )}
        </div>
      )}

      {p.remision && p.tipo !== "cargue" && (
        <Button
          size="sm" variant="link" className="h-auto p-0 text-[13px]"
          onClick={() => descargarRemisionParada(p.remision!.id, { nombre: p.evento ?? "Evento", fecha: ruta.fecha }).catch((e) => toast.error("No se pudo abrir la remisión", { description: mensajeError(e) }))}
        >
          <FileText className="mr-1 h-3.5 w-3.5" />Remisión {p.remision.numero}
        </Button>
      )}
      {p.tipo === "recogida" && <p className="text-xs text-muted-foreground">El conteo del menaje se hace al llegar a bodega.</p>}
      {p.nota && <p className="text-xs text-muted-foreground">Nota: {p.nota}</p>}
      {p.estado === "hecha" && pideEvidencia(p.tipo) && (
        <p className="text-xs text-muted-foreground">
          {[p.tiene_foto && "con foto", p.tiene_firma && "con firma", p.recibe_nombre && `recibió ${p.recibe_nombre}`].filter(Boolean).join(" · ")}
        </p>
      )}

      {!cerrada && (
        <div className="flex flex-wrap gap-2 pt-1">
          {p.tipo !== "cargue" && (
            <>
              <Button asChild size="sm" variant="outline"><a href={enlaceGoogleMaps(p.lat, p.lng, r?.direccion ?? p.lugar)} target="_blank" rel="noopener noreferrer"><Navigation className="mr-1 h-4 w-4" />Google Maps</a></Button>
              <Button asChild size="sm" variant="outline"><a href={enlaceWaze(p.lat, p.lng, r?.direccion ?? p.lugar)} target="_blank" rel="noopener noreferrer"><Navigation className="mr-1 h-4 w-4" />Waze</a></Button>
            </>
          )}
          {puedeOperar && accion && ruta.estado !== "terminada" && (
            <Button
              size="sm"
              className="ml-auto"
              disabled={avanzar.isPending}
              onClick={() => (accion.estado === "hecha" && pideEvidencia(p.tipo) ? setCerrando(true) : avanzar.mutate(accion.estado))}
            >
              {avanzar.isPending && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}{accion.etiqueta}
            </Button>
          )}
          {puedeSaltar && <Button size="sm" variant="ghost" onClick={() => setSaltando(true)}>Saltar</Button>}
        </div>
      )}
      {cerrando && <CerrarDialog parada={p} onClose={() => setCerrando(false)} onHecho={onCambio} />}
      {saltando && <SaltarDialog parada={p} onClose={() => setSaltando(false)} onHecho={onCambio} />}
    </Card>
  );
}

/** F3.2 · hoja de ruta del conductor en el celular: paradas del día, carga, contacto y estados. */
export default function MiRutaPage() {
  const can = useCan();
  const esLogistica = can(["admin", "logistica"]);
  const [fecha, setFecha] = useState(hoyJornada());
  const qc = useQueryClient();
  const { data = [], isLoading, error, refetch } = useQuery({ queryKey: ["hoja-ruta", fecha], queryFn: () => hojaRuta(fecha), refetchInterval: 60_000 });
  const recargar = () => qc.invalidateQueries({ queryKey: ["hoja-ruta", fecha] });

  return (
    <div className="mx-auto max-w-2xl space-y-4">
      <PageHeader kicker="Transporte" title="Mi ruta del día" description="Tus paradas en orden, con lo que llevas, a quién llamar y cómo llegar." />
      <div className="flex items-center gap-2">
        <Label htmlFor="fecha-ruta" className="text-sm">Día</Label>
        <Input id="fecha-ruta" type="date" className="w-auto" value={fecha} onChange={(e) => setFecha(e.target.value)} />
        {fecha !== hoyJornada() && <Button size="sm" variant="ghost" onClick={() => setFecha(hoyJornada())}>Hoy</Button>}
      </div>
      {error ? (
        <EstadoError titulo="No se pudo cargar la ruta" error={error} onRetry={() => refetch()} />
      ) : isLoading ? (
        <p className="py-10 text-center text-sm text-muted-foreground">Cargando…</p>
      ) : data.length === 0 ? (
        <Card className="py-12 text-center text-sm text-muted-foreground">
          {esLogistica ? `No hay plan aprobado para el ${formatFecha(fecha)}.` : `No tienes ruta asignada para el ${formatFecha(fecha)}.`}
        </Card>
      ) : (
        data.map((ruta) => {
          const actual = paradaActual(ruta.paradas);
          return (
            <section key={ruta.id} className="space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border pb-2">
                <p className="flex items-center gap-2 font-medium">
                  <Truck className="h-4 w-4" />{ruta.vehiculo}{ruta.placa ? ` · ${ruta.placa}` : ""}
                </p>
                <p className="text-[13px] text-muted-foreground">
                  Sale {hora(ruta.salida)} · regresa {hora(ruta.regreso)} · {formatNumero(ruta.km)} km ·{" "}
                  {ruta.estado === "terminada" ? "terminada" : ruta.estado === "en_curso" ? "en curso" : "por arrancar"}
                </p>
              </div>
              {ruta.avisos.length > 0 && <p className="text-xs text-warning">{ruta.avisos.join(" · ")}</p>}
              {ruta.paradas.map((p) => (
                <ParadaCard
                  key={p.id}
                  p={p}
                  ruta={ruta}
                  actual={actual?.id === p.id}
                  puedeOperar={!ruta.es_apoyo || esLogistica}
                  puedeSaltar={esLogistica}
                  onCambio={recargar}
                />
              ))}
            </section>
          );
        })
      )}
    </div>
  );
}

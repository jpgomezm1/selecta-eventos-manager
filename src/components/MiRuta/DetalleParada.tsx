import { useEffect, useState } from "react";
import { ArrowLeft, Camera, Check, FileText, Loader2, MapPin, Navigation, Phone, RotateCcw, TriangleAlert, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { FirmaPad } from "@/components/FirmaPad";
import { BarraAccion } from "@/components/movil/BarraAccion";
import { cn } from "@/lib/utils";
import { formatNumero } from "@/lib/formato";
import { cantidadEmbalaje, esRecogerEnEvento, etiquetaParada, enlaceGoogleMaps, enlaceTelefono, enlaceWaze, pideEvidencia, siguienteAccion, type EstadoParada } from "@/lib/hojaRuta";
import { claveParada, faltaParaCerrar, guardarBorrador, leerBorrador, borrarBorrador, type BorradorParada } from "@/lib/borradorMovil";
import { comprimirFoto } from "@/lib/fotoMovil";
import type { ParadaHoja } from "@/integrations/supabase/apiHojaRuta";
import { ESTADO_PARADA, hora } from "./formatoParada";

export interface AvanceParada {
  estado: EstadoParada;
  foto?: Blob | null;
  firma?: string | null;
  recibe?: string;
  nota?: string;
}

/**
 * Detalle de una parada en el celular: a dónde ir, a quién llamar, qué llevar (lista para chequear) y,
 * al llegar, la evidencia (foto o firma). La acción va en la barra fija de abajo. Todo lo que el
 * conductor llena queda guardado en el celular hasta que se confirma, aunque se caiga la señal.
 */
export function DetalleParada({ p, puedeOperar, puedeSaltar, onVolver, onAvanzar, onSaltar, onRemision }: {
  p: ParadaHoja;
  puedeOperar: boolean;
  puedeSaltar: boolean;
  onVolver: () => void;
  onAvanzar: (a: AvanceParada) => Promise<void>;
  onSaltar: () => void;
  onRemision?: () => void;
}) {
  const [b, setB] = useState<BorradorParada>({});
  const [listo, setListo] = useState(false);
  const [enviando, setEnviando] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [verFirma, setVerFirma] = useState(false);
  // Mientras se firma, el recuadro sigue abierto (una firma lleva varios trazos).
  const [firmando, setFirmando] = useState(false);
  const [fotoUrl, setFotoUrl] = useState<string | null>(null);
  const clave = claveParada(p.id);

  useEffect(() => {
    let vivo = true;
    leerBorrador<BorradorParada>(clave).then((g) => {
      if (vivo) {
        setB(g ?? {});
        setListo(true);
      }
    });
    return () => { vivo = false; };
  }, [clave]);

  useEffect(() => {
    if (!b.foto) return setFotoUrl(null);
    const u = URL.createObjectURL(b.foto);
    setFotoUrl(u);
    return () => URL.revokeObjectURL(u);
  }, [b.foto]);

  const cambiar = (parcial: Partial<BorradorParada>) => {
    setB((prev) => {
      const nuevo = { ...prev, ...parcial };
      guardarBorrador(clave, nuevo);
      return nuevo;
    });
  };

  const accion = siguienteAccion(p.tipo, p.estado, p.tramo_tipo);
  const recogeAqui = esRecogerEnEvento(p.tipo, p.tramo_tipo);
  const nombreTipo = etiquetaParada(p.tipo, p.tramo_tipo);
  const cerrada = p.estado === "hecha" || p.estado === "omitida";
  const cierre = accion?.estado === "hecha" && pideEvidencia(p.tipo, p.tramo_tipo);
  const falta = cierre ? faltaParaCerrar(b) : [];
  const destino = p.restricciones?.direccion ?? p.lugar;
  const r = p.restricciones;
  const telCliente = enlaceTelefono(p.contacto?.telefono);
  const telEncargado = enlaceTelefono(p.contacto?.encargado_telefono);
  const revisados = new Set(b.revisados ?? []);
  const items = p.carga ?? [];

  const avanzar = async () => {
    if (!accion) return;
    setEnviando(true);
    setError(null);
    try {
      await onAvanzar(cierre ? { estado: accion.estado, foto: b.foto, firma: b.firma, recibe: b.recibe, nota: b.nota } : { estado: accion.estado });
      if (accion.estado === "hecha") await borrarBorrador(clave);
    } catch (e) {
      setError(e instanceof Error ? e.message : "No se pudo guardar.");
    } finally {
      setEnviando(false);
    }
  };

  return (
    <div className="space-y-4">
      <button type="button" onClick={onVolver} className="-ml-1 flex items-center gap-1 text-sm font-medium text-muted-foreground active:text-foreground">
        <ArrowLeft className="h-4 w-4" />Volver a la ruta
      </button>

      <header className="space-y-1">
        <p className="font-mono text-xs text-muted-foreground">
          Parada {p.orden} · {nombreTipo} · {ESTADO_PARADA[p.estado]}
        </p>
        <h1 className="font-serif text-3xl leading-tight tracking-tight">{p.evento ?? p.lugar}</h1>
        {p.evento && <p className="flex items-start gap-1 text-[15px] text-muted-foreground"><MapPin className="mt-1 h-4 w-4 shrink-0" />{destino}</p>}
        <p className="text-sm">
          Llegar {hora(p.llegada_estimada)} · salir {hora(p.salida_estimada)}
          {p.llegada_real && <span className="text-muted-foreground"> · llegaste {hora(p.llegada_real)}</span>}
        </p>
      </header>

      {r && (r.horario_cargue?.desde || r.horario_cargue?.hasta || r.acceso_camion || r.notas || (r.tiene_cocina === false && p.tipo === "entrega_cocina")) && (
        <section className="space-y-1 rounded-3xl bg-warning/10 p-4 text-[15px]">
          <p className="flex items-center gap-2 font-medium"><TriangleAlert className="h-4 w-4 text-warning" />Ten en cuenta</p>
          {(r.horario_cargue?.desde || r.horario_cargue?.hasta) && <p>Cargue y descargue de {r.horario_cargue?.desde ?? "—"} a {r.horario_cargue?.hasta ?? "—"}</p>}
          {r.acceso_camion && <p>Acceso del camión: {r.acceso_camion}</p>}
          {r.tiene_cocina === false && p.tipo === "entrega_cocina" && <p>El lugar no tiene cocina.</p>}
          {r.notas && <p>{r.notas}</p>}
        </section>
      )}

      {(recogeAqui || (p.tipo !== "cargue" && p.tipo !== "regreso")) && !cerrada && (
        <section className="grid grid-cols-2 gap-2">
          <Button asChild variant="outline" className="h-12 rounded-2xl">
            <a href={enlaceGoogleMaps(p.lat, p.lng, destino)} target="_blank" rel="noopener noreferrer"><Navigation className="mr-2 h-4 w-4" />Google Maps</a>
          </Button>
          <Button asChild variant="outline" className="h-12 rounded-2xl">
            <a href={enlaceWaze(p.lat, p.lng, destino)} target="_blank" rel="noopener noreferrer"><Navigation className="mr-2 h-4 w-4" />Waze</a>
          </Button>
          {telCliente && (
            <Button asChild variant="outline" className="h-12 rounded-2xl">
              <a href={telCliente}><Phone className="mr-2 h-4 w-4" /><span className="truncate">{p.contacto?.cliente ?? "Cliente"}</span></a>
            </Button>
          )}
          {telEncargado && (
            <Button asChild variant="outline" className="h-12 rounded-2xl">
              <a href={telEncargado}><Phone className="mr-2 h-4 w-4" /><span className="truncate">{p.contacto?.encargado ?? "Encargado"}</span></a>
            </Button>
          )}
        </section>
      )}

      {p.alimentos && (
        <section className="rounded-3xl border border-border bg-card p-4">
          <p className="font-medium">Llevas comida</p>
          <p className="text-2xl font-semibold tabular-nums">{formatNumero(p.alimentos.porciones)} porciones</p>
          <p className="text-sm text-muted-foreground">{p.alimentos.cavas} cavas</p>
        </section>
      )}

      {items.length > 0 && (
        <section className="overflow-hidden rounded-3xl border border-border bg-card">
          <div className="flex items-center justify-between gap-2 border-b border-border px-4 py-3">
            <p className="font-medium">{recogeAqui ? "Revisa lo que recoges" : p.tipo === "recogida" ? "Lo que traes a bodega" : "Revisa lo que llevas"}</p>
            <span className="rounded-full bg-primary/10 px-2.5 py-1 text-xs font-medium text-primary">{revisados.size}/{items.length}</span>
          </div>
          <ul className="divide-y divide-border">
            {items.map((i) => {
              const ok = revisados.has(i.nombre);
              return (
                <li key={i.nombre}>
                  <button
                    type="button"
                    disabled={cerrada}
                    onClick={() => {
                      const s = new Set(revisados);
                      if (ok) s.delete(i.nombre); else s.add(i.nombre);
                      cambiar({ revisados: [...s] });
                    }}
                    className="flex w-full items-center gap-3 px-4 py-3 text-left active:bg-muted/60"
                  >
                    <span className={cn("flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border-2", ok ? "border-primary bg-primary text-primary-foreground" : "border-input")}>
                      {ok && <Check className="h-4 w-4" />}
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className={cn("block font-medium", ok && "text-muted-foreground line-through")}>{i.nombre}</span>
                      <span className="block text-xs text-muted-foreground">
                        {i.embalajes != null ? cantidadEmbalaje(i.embalajes, i.embalaje) : i.embalaje}
                        {i.ubicacion && p.tipo !== "recogida" ? ` · ${i.ubicacion}` : ""}
                      </span>
                    </span>
                    <span className="text-xl font-semibold tabular-nums">×{formatNumero(i.cantidad)}</span>
                  </button>
                </li>
              );
            })}
          </ul>
          {(p.viajes ?? 1) > 1 && <p className="border-t border-border px-4 py-2 text-xs text-warning">Este evento va en {p.viajes} viajes: lleva la parte que te asignó bodega.</p>}
        </section>
      )}

      {p.remision && p.tipo !== "cargue" && onRemision && (
        <button type="button" onClick={onRemision} className="flex w-full items-center gap-3 rounded-3xl border border-border bg-card px-4 py-3 text-left active:bg-muted/60">
          <FileText className="h-5 w-5 text-muted-foreground" />
          <span className="flex-1"><span className="block font-medium">Remisión {p.remision.numero}</span><span className="text-xs text-muted-foreground">Ver el PDF que firmó bodega</span></span>
        </button>
      )}
      {(recogeAqui || p.tipo === "recogida") && <p className="text-sm text-muted-foreground">El conteo del menaje se hace al llegar a bodega.</p>}

      {cierre && puedeOperar && listo && (
        <section className="space-y-4 rounded-3xl border border-border bg-card p-4">
          <div>
            <h2 className="font-serif text-2xl leading-none">{recogeAqui ? "recogida." : "entrega."}</h2>
            <p className="mt-1 text-sm text-muted-foreground">Una foto o la firma de quien recibe (al menos una).</p>
          </div>
          {fotoUrl ? (
            <div className="relative overflow-hidden rounded-2xl">
              <img src={fotoUrl} alt="Foto de la entrega" className="max-h-72 w-full object-cover" />
              <button type="button" onClick={() => cambiar({ foto: null })} className="absolute right-2 top-2 rounded-full bg-black/60 p-2 text-white" aria-label="Quitar foto"><X className="h-4 w-4" /></button>
            </div>
          ) : (
            <label className="flex cursor-pointer flex-col items-center rounded-2xl border-2 border-dashed border-primary/40 bg-primary/5 px-4 py-8 text-center active:bg-primary/10">
              <span className="mb-3 flex h-16 w-16 items-center justify-center rounded-full bg-primary text-primary-foreground shadow-md"><Camera className="h-7 w-7" /></span>
              <span className="font-semibold text-primary">Tomar foto</span>
              <span className="mt-1 text-sm text-muted-foreground">Que se vea lo entregado en el sitio.</span>
              <input
                type="file" accept="image/*" capture="environment" className="sr-only"
                onChange={async (e) => {
                  const f = e.target.files?.[0];
                  if (f) cambiar({ foto: await comprimirFoto(f) });
                }}
              />
            </label>
          )}
          <div className="space-y-1">
            <label htmlFor="recibe" className="text-sm font-medium">Quién recibe <span className="font-normal text-muted-foreground">(opcional)</span></label>
            <Input id="recibe" className="h-12 text-base" value={b.recibe ?? ""} onChange={(e) => cambiar({ recibe: e.target.value })} placeholder="Nombre" autoComplete="off" />
          </div>
          {b.firma && !verFirma && !firmando ? (
            <div className="flex items-center justify-between rounded-2xl border border-border px-4 py-3 text-sm">
              <span className="flex items-center gap-2"><Check className="h-4 w-4 text-primary" />Firma guardada</span>
              <button type="button" className="font-medium text-primary" onClick={() => { cambiar({ firma: null }); setVerFirma(true); }}>Volver a firmar</button>
            </div>
          ) : verFirma || !b.foto ? (
            <FirmaPad etiqueta="Firma de quien recibe" onChange={(f) => { cambiar({ firma: f }); setFirmando(true); }} />
          ) : (
            <button type="button" className="text-sm font-medium text-primary" onClick={() => setVerFirma(true)}>Agregar también la firma</button>
          )}
          <Textarea rows={2} className="text-base" placeholder="Novedades (opcional): faltó algo, llegó dañado…" value={b.nota ?? ""} onChange={(e) => cambiar({ nota: e.target.value })} />
        </section>
      )}

      {p.nota && <p className="text-sm text-muted-foreground">Nota: {p.nota}</p>}
      {cerrada && pideEvidencia(p.tipo, p.tramo_tipo) && (
        <p className="text-sm text-muted-foreground">
          {[p.tiene_foto && "Con foto", p.tiene_firma && "con firma", p.recibe_nombre && `recibió ${p.recibe_nombre}`].filter(Boolean).join(" · ") || "Cerrada"}
        </p>
      )}
      {puedeSaltar && !cerrada && (
        <button type="button" onClick={onSaltar} className="text-sm font-medium text-muted-foreground underline">Saltar esta parada</button>
      )}

      {puedeOperar && accion && !cerrada && (
        <BarraAccion
          estado={error ? "No se guardó" : falta.length ? "Falta" : cierre ? "Listo para cerrar" : ESTADO_PARADA[p.estado]}
          detalle={error ? "Tus datos siguen guardados en el celular." : falta.length ? falta.join(", ") : `${nombreTipo} · ${p.evento ?? p.lugar}`}
        >
          <Button
            size="lg"
            disabled={enviando || falta.length > 0}
            onClick={avanzar}
            className="rounded-full bg-primary-foreground px-5 text-primary hover:bg-primary-foreground/90 disabled:opacity-60"
          >
            {enviando ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : error ? <RotateCcw className="mr-2 h-4 w-4" /> : null}
            {error ? "Reintentar" : accion.etiqueta}
          </Button>
        </BarraAccion>
      )}
    </div>
  );
}

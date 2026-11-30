import { useEffect, useMemo, useState } from "react";
import { Link, useNavigate, useParams, useSearchParams } from "react-router-dom";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { ArrowLeft, Camera, Check, ChevronRight, CloudOff, RefreshCw, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Badge } from "@/components/ui/badge";
import { EstadoError } from "@/components/EstadoError";
import { FirmaPad } from "@/components/FirmaPad";
import {
  colaConteos,
  comprimirFoto,
  conteoDetalle,
  conteosPendientes,
  enviarConteosPendientes,
  type ItemPorContar,
} from "@/integrations/supabase/apiConteos";
import { useConteosEnCola } from "@/hooks/useColaConteos";
import { perdidos, type ItemConteo } from "@/lib/colaConteos";
import { confirmar } from "@/lib/confirmar";
import { formatFecha, formatNumero } from "@/lib/formato";
import { cn } from "@/lib/utils";

type Fila = { buenos: string; rotos: string; nota: string; foto?: string };

const claveBorrador = (id: string) => `selecta.conteo.borrador.${id}`;
/** F1.4.2 · en la recepción las columnas significan otra cosa. */
const ROT = {
  sitio: { buenos: "Buenos", rotos: "Rotos", perdidos: "Perdidos", todo: "Todo bien", salieron: "Salieron", titulo: "conteo en sitio", enviar: "Enviar conteo" },
  recepcion: { buenos: "Llegaron", rotos: "Llegaron rotos", perdidos: "No llegaron", todo: "Llegó completo", salieron: "Despachados", titulo: "recepción en el evento", enviar: "Confirmar recepción" },
};
const leerBorrador = (id: string): Record<string, Fila> => {
  try {
    return JSON.parse(localStorage.getItem(claveBorrador(id)) ?? "{}");
  } catch {
    return {};
  }
};

/** Cola local visible: lo que espera señal o fue rechazado. */
function EstadoCola() {
  useConteosEnCola();
  const cola = colaConteos.listar();
  const [enviando, setEnviando] = useState(false);
  if (cola.length === 0) return null;
  return (
    <Card className="space-y-2 border-warning/40 p-3" role="status">
      <p className="flex items-center gap-2 text-sm font-medium">
        <CloudOff className="h-4 w-4" />
        {cola.length === 1 ? "1 conteo guardado en este teléfono" : `${cola.length} conteos guardados en este teléfono`}
      </p>
      <ul className="space-y-1 text-xs text-muted-foreground">
        {cola.map((c) => (
          <li key={c.client_id} className="flex items-center gap-2">
            <span className="flex-1">
              {c.numero} · {c.nombre_evento}
              {c.rechazo ? <span className="text-destructive"> · no se aceptó: {c.rechazo}</span> : c.intentos > 0 ? " · esperando señal" : ""}
            </span>
            {c.rechazo && (
              <Button
                size="sm"
                variant="ghost"
                aria-label={`Descartar el conteo de ${c.numero}`}
                onClick={async () => {
                  if (await confirmar({ title: `¿Descartar el conteo de ${c.numero}?`, description: "Se borra de este teléfono.", destructive: true }))
                    colaConteos.quitar(c.client_id);
                }}
              >
                <Trash2 className="h-3.5 w-3.5" />
              </Button>
            )}
          </li>
        ))}
      </ul>
      <Button
        size="sm"
        variant="outline"
        disabled={enviando}
        onClick={async () => {
          setEnviando(true);
          const r = await enviarConteosPendientes().catch(() => null);
          setEnviando(false);
          if (r && r.enviados) toast.success(`${r.enviados} ${r.enviados === 1 ? "conteo enviado" : "conteos enviados"}`);
          else toast.info("Todavía no hay señal o el conteo fue rechazado");
        }}
      >
        <RefreshCw className={cn("mr-2 h-3.5 w-3.5", enviando && "animate-spin")} />
        Enviar ahora
      </Button>
    </Card>
  );
}

function ListaConteos() {
  const { data = [], isLoading, error, refetch } = useQuery({ queryKey: ["conteos-pendientes"], queryFn: conteosPendientes });
  const enCola = new Set(colaConteos.listar().map((c) => c.remision_id));
  useConteosEnCola();
  if (error) return <EstadoError titulo="No se pudieron cargar las remisiones" error={error} onRetry={() => refetch()} />;
  const pendientes = data.filter((r) => !r.contado && !enCola.has(r.remision_id));
  return (
    <div className="mx-auto max-w-xl space-y-4">
      <div>
        <p className="kicker text-muted-foreground">Conteo en sitio</p>
        <h1 className="font-serif text-2xl">Recoger y contar</h1>
        <p className="text-sm text-muted-foreground">Cuenta lo que vuelve de cada evento contra su remisión. Funciona sin señal.</p>
      </div>
      <EstadoCola />
      {isLoading ? (
        <p className="py-10 text-center text-sm text-muted-foreground">Cargando…</p>
      ) : pendientes.length === 0 ? (
        <Card className="py-10 text-center text-sm text-muted-foreground">No hay remisiones por contar.</Card>
      ) : (
        <ul className="space-y-2">
          {pendientes.map((r) => (
            <li key={r.remision_id}>
              <Link
                to={`/conteo/${r.remision_id}`}
                className="flex items-center gap-3 rounded-lg border border-border bg-card px-4 py-3 hover:bg-muted/30 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                <div className="min-w-0 flex-1">
                  <p className="truncate font-medium">{r.nombre_evento}</p>
                  <p className="text-xs text-muted-foreground tabular-nums">
                    {r.numero} · {formatFecha(r.fecha_evento)} · {r.items} ítems · {formatNumero(r.unidades)} unidades
                  </p>
                </div>
                <ChevronRight className="h-4 w-4 text-muted-foreground" />
              </Link>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function FormConteo({ remisionId, recepcion }: { remisionId: string; recepcion: boolean }) {
  const navigate = useNavigate();
  const qc = useQueryClient();
  const lista = useQuery({ queryKey: ["conteos-pendientes"], queryFn: conteosPendientes });
  const det = useQuery({ queryKey: ["conteo-detalle", remisionId], queryFn: () => conteoDetalle(remisionId) });
  const rem = lista.data?.find((r) => r.remision_id === remisionId);
  const t = recepcion ? ROT.recepcion : ROT.sitio;
  const claveB = recepcion ? `${remisionId}.recepcion` : remisionId;

  const [filas, setFilas] = useState<Record<string, Fila>>(() => leerBorrador(recepcion ? `${remisionId}.recepcion` : remisionId));
  const [contador, setContador] = useState("");
  const [cliente, setCliente] = useState("");
  const [firma, setFirma] = useState<string | null>(null);
  const [acepta, setAcepta] = useState(false);
  const [obs, setObs] = useState("");
  const [enviando, setEnviando] = useState(false);

  useEffect(() => {
    try {
      localStorage.setItem(claveBorrador(claveB), JSON.stringify(filas));
    } catch {
      /* sin espacio */
    }
  }, [filas, claveB]);

  const items = useMemo(() => det.data ?? [], [det.data]);
  const valor = (i: ItemPorContar) => {
    const f = filas[i.menaje_id];
    const buenos = f?.buenos === undefined || f.buenos === "" ? null : Number(f.buenos);
    const rotos = f?.rotos ? Number(f.rotos) : 0;
    return { buenos, rotos, nota: f?.nota ?? "", foto: f?.foto };
  };
  const contados = items.filter((i) => valor(i).buenos !== null).length;
  const novedades = items.filter((i) => {
    const v = valor(i);
    return v.buenos !== null && perdidos({ despachado: i.despachado, buenos: v.buenos, rotos: v.rotos }) + v.rotos > 0;
  }).length;
  const excede = items.filter((i) => {
    const v = valor(i);
    return v.buenos !== null && v.buenos + v.rotos > i.despachado;
  });
  const listo = contados === items.length && items.length > 0 && excede.length === 0 && contador.trim() && (recepcion || firma || (acepta && cliente.trim()));

  const set = (id: string, p: Partial<Fila>) =>
    setFilas((x) => ({ ...x, [id]: { buenos: x[id]?.buenos ?? "", rotos: x[id]?.rotos ?? "", nota: x[id]?.nota ?? "", foto: x[id]?.foto, ...p } }));

  if (det.error) return <EstadoError titulo="No se pudo cargar la remisión" error={det.error} onRetry={() => det.refetch()} />;
  if (det.isLoading) return <p className="py-16 text-center text-sm text-muted-foreground">Cargando remisión…</p>;

  const enviar = async () => {
    if (novedades > 0 && !(await confirmar({ title: `¿Enviar con ${novedades} ${novedades === 1 ? "ítem con novedad" : "ítems con novedad"}?`, description: recepcion ? "Se pide envío urgente a bodega y logística, y se avisa al comercial." : "Se avisa enseguida a bodega y al comercial.", confirmText: t.enviar })))
      return;
    setEnviando(true);
    const conteoItems: ItemConteo[] = items.map((i) => {
      const v = valor(i);
      return { menaje_id: i.menaje_id, nombre: i.nombre, despachado: i.despachado, buenos: v.buenos ?? 0, rotos: v.rotos, nota: v.nota || undefined, foto: v.foto };
    });
    colaConteos.encolar({
      client_id: crypto.randomUUID(),
      tipo: recepcion ? "recepcion" : "sitio",
      remision_id: remisionId,
      numero: rem?.numero ?? "Remisión",
      nombre_evento: rem?.nombre_evento ?? "",
      contado_nombre: contador.trim(),
      cliente_nombre: cliente.trim(),
      firma_cliente: firma,
      cliente_acepta: acepta,
      observaciones: obs.trim(),
      contado_at: new Date().toISOString(),
      items: conteoItems,
      intentos: 0,
    });
    try {
      localStorage.removeItem(claveBorrador(claveB));
    } catch {
      /* nada */
    }
    const r = await enviarConteosPendientes().catch(() => null);
    setEnviando(false);
    const sigue = colaConteos.listar().find((c) => c.remision_id === remisionId && (c.tipo ?? "sitio") === (recepcion ? "recepcion" : "sitio"));
    if (!sigue) toast.success(recepcion ? (novedades > 0 ? "Recepción confirmada: se pidió el envío urgente" : "Recepción confirmada") : "Conteo enviado");
    else if (sigue.rechazo) toast.error("El conteo no se aceptó", { description: sigue.rechazo });
    else toast.info("Sin señal: el conteo quedó guardado en el teléfono y se enviará solo");
    qc.invalidateQueries({ queryKey: ["conteos-pendientes"] });
    qc.invalidateQueries({ queryKey: ["mis-eventos"] });
    if (r !== null || sigue) navigate(recepcion ? "/hoy" : "/conteo");
  };

  return (
    <div className="mx-auto max-w-xl space-y-4 pb-10">
      <Button asChild variant="ghost" size="sm" className="-ml-2">
        <Link to={recepcion ? "/hoy" : "/conteo"}><ArrowLeft className="mr-1 h-4 w-4" />{recepcion ? "Mis eventos" : "Remisiones"}</Link>
      </Button>
      <div>
        <p className="kicker text-muted-foreground">{rem?.numero ?? "Remisión"} · {t.titulo}</p>
        <h1 className="font-serif text-2xl">{rem?.nombre_evento ?? "Evento"}</h1>
        <p className="text-sm text-muted-foreground" role="status">
          {contados} de {items.length} contados{novedades > 0 && <span className="text-warning"> · {novedades} con novedad</span>}
        </p>
      </div>

      <ul className="space-y-2">
        {items.map((i) => {
          const v = valor(i);
          const per = v.buenos === null ? 0 : perdidos({ despachado: i.despachado, buenos: v.buenos, rotos: v.rotos });
          const novedad = v.buenos !== null && (v.rotos > 0 || per > 0);
          const malo = v.buenos !== null && v.buenos + v.rotos > i.despachado;
          return (
            <li key={i.menaje_id} className={cn("space-y-2 rounded-lg border bg-card p-3", malo ? "border-destructive/50" : novedad ? "border-warning/50" : v.buenos !== null ? "border-primary/30" : "border-border")}>
              <div className="flex items-start justify-between gap-2">
                <div>
                  <p className="font-medium">{i.nombre}</p>
                  <p className="text-xs text-muted-foreground tabular-nums">{t.salieron} {formatNumero(i.despachado)}</p>
                </div>
                <Button size="sm" variant={v.buenos === i.despachado && v.rotos === 0 ? "secondary" : "outline"} onClick={() => set(i.menaje_id, { buenos: String(i.despachado), rotos: "" })}>
                  <Check className="mr-1 h-4 w-4" />{t.todo}
                </Button>
              </div>
              <div className="grid grid-cols-3 gap-2">
                <div className="space-y-1">
                  <Label className="text-xs" htmlFor={`b-${i.menaje_id}`}>{t.buenos}</Label>
                  <Input id={`b-${i.menaje_id}`} inputMode="numeric" className="h-11 text-center text-base tabular-nums" value={filas[i.menaje_id]?.buenos ?? ""} onChange={(e) => set(i.menaje_id, { buenos: e.target.value.replace(/\D/g, "") })} />
                </div>
                <div className="space-y-1">
                  <Label className="text-xs" htmlFor={`r-${i.menaje_id}`}>{t.rotos}</Label>
                  <Input id={`r-${i.menaje_id}`} inputMode="numeric" className="h-11 text-center text-base tabular-nums" value={filas[i.menaje_id]?.rotos ?? ""} onChange={(e) => set(i.menaje_id, { rotos: e.target.value.replace(/\D/g, "") })} />
                </div>
                <div className="space-y-1">
                  <p className="text-xs font-medium">{t.perdidos}</p>
                  <p className={cn("flex h-11 items-center justify-center rounded-md bg-muted/40 text-base tabular-nums", per > 0 && "text-warning")}>{v.buenos === null ? "—" : per}</p>
                </div>
              </div>
              {malo && <p className="text-xs text-destructive">Buenos y rotos suman más de lo que salió.</p>}
              {novedad && (
                <div className="space-y-2">
                  <Input aria-label={`Nota de ${i.nombre}`} placeholder="Qué pasó (opcional)" value={v.nota} onChange={(e) => set(i.menaje_id, { nota: e.target.value })} />
                  <div className="flex items-center gap-2">
                    <Label htmlFor={`f-${i.menaje_id}`} className="inline-flex cursor-pointer items-center gap-2 rounded-md border border-input px-3 py-2 text-sm">
                      <Camera className="h-4 w-4" />{v.foto ? "Cambiar foto" : "Tomar foto"}
                    </Label>
                    <input
                      id={`f-${i.menaje_id}`}
                      type="file"
                      accept="image/*"
                      capture="environment"
                      className="sr-only"
                      onChange={async (e) => {
                        const f = e.target.files?.[0];
                        if (!f) return;
                        try {
                          set(i.menaje_id, { foto: await comprimirFoto(f) });
                        } catch {
                          toast.error("No se pudo leer la foto");
                        }
                      }}
                    />
                    {v.foto && <img src={v.foto} alt={`Foto de ${i.nombre}`} className="h-12 w-12 rounded object-cover" />}
                  </div>
                </div>
              )}
            </li>
          );
        })}
      </ul>

      <Card className="space-y-3 p-3">
        <div className="space-y-1.5">
          <Label htmlFor="conteo-quien">{recepcion ? "Quién recibe *" : "Quién cuenta *"}</Label>
          <Input id="conteo-quien" value={contador} onChange={(e) => setContador(e.target.value)} placeholder="Nombre completo" />
        </div>
        {!recepcion && (
        <>
        <div className="space-y-1.5">
          <Label htmlFor="conteo-cliente">Contacto del cliente</Label>
          <Input id="conteo-cliente" value={cliente} onChange={(e) => setCliente(e.target.value)} placeholder="Nombre de quien recibe por el cliente" />
        </div>
        <FirmaPad etiqueta="Firma del contacto del cliente" onChange={setFirma} />
        <label className="flex items-start gap-2 text-sm">
          <Checkbox checked={acepta} onCheckedChange={(v) => setAcepta(v === true)} className="mt-0.5" />
          <span>El cliente no puede firmar: acepta el conteo de palabra (requiere su nombre).</span>
        </label>
        </>
        )}
        <div className="space-y-1.5">
          <Label htmlFor="conteo-obs">Observaciones</Label>
          <Textarea id="conteo-obs" rows={2} value={obs} onChange={(e) => setObs(e.target.value)} />
        </div>
      </Card>

      <Button className="h-12 w-full text-base" disabled={!listo || enviando} onClick={enviar}>
        {enviando ? "Enviando…" : t.enviar}
      </Button>
      {!listo && (
        <p className="text-center text-xs text-muted-foreground">
          {contados < items.length ? `Faltan ${items.length - contados} ítems por contar. ` : ""}
          {!contador.trim() ? "Falta quién cuenta. " : ""}
          {!recepcion && !firma && !(acepta && cliente.trim()) ? "Falta la firma del cliente o su aceptación con nombre." : ""}
        </p>
      )}
      <Badge variant="outline" className="mx-auto flex w-fit font-normal">Se guarda en el teléfono mientras cuentas</Badge>
    </div>
  );
}

/** Conteo en sitio (F1.3.7). /conteo lista las remisiones; /conteo/:id cuenta una. */
export default function ConteoPage() {
  const { id } = useParams();
  const [q] = useSearchParams();
  return id ? <FormConteo key={`${id}-${q.get("tipo")}`} remisionId={id} recepcion={q.get("tipo") === "recepcion"} /> : <ListaConteos />;
}

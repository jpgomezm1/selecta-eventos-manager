import { useState } from "react";
import { CampoFecha } from "@/components/Forms/CampoFecha";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { FileUp, Loader2, Plus, Sparkles, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { borrarReunion, crearReunion, resumirReunion, reunionesDeCliente, type Reunion } from "@/integrations/supabase/apiReuniones";
import { confirmar } from "@/lib/confirmar";
import { mensajeError } from "@/lib/errores";
import { formatFecha } from "@/lib/formato";
import { textoDeArchivo } from "@/lib/textoDeArchivo";

const hoy = () => new Date(Date.now() - 5 * 3600_000).toISOString().slice(0, 10);

function Lista({ titulo, items }: { titulo: string; items?: string[] }) {
  if (!items?.length) return null;
  return (
    <div>
      <p className="text-[12px] font-medium text-muted-foreground">{titulo}</p>
      <ul className="mt-0.5 list-disc space-y-0.5 pl-5 text-sm">
        {items.map((x, i) => (
          <li key={i}>{x}</li>
        ))}
      </ul>
    </div>
  );
}

function ResumenVista({ r }: { r: Reunion }) {
  const s = r.resumen;
  if (!s) return null;
  const p = s.pedido ?? {};
  const datos = [
    p.tipo_evento && `Tipo: ${p.tipo_evento}`,
    p.fecha && `Fecha: ${p.fecha}`,
    p.invitados && `Invitados: ${p.invitados}`,
    p.lugar && `Lugar: ${p.lugar}`,
    p.horario && `Horario: ${p.horario}`,
    p.presupuesto && `Presupuesto: ${p.presupuesto}`,
  ].filter(Boolean);
  return (
    <div className="space-y-2">
      <p className="text-sm">{s.resumen}</p>
      {datos.length > 0 && <p className="text-[13px] text-muted-foreground">{datos.join(" · ")}</p>}
      <Lista titulo="Menú" items={p.menu} />
      <Lista titulo="Restricciones" items={p.restricciones} />
      <Lista titulo="Servicios pedidos" items={p.servicios} />
      <Lista titulo="Pendientes" items={s.pendientes} />
      {s.sugerencias?.length ? (
        <div className="rounded-md bg-primary/5 p-3">
          <p className="flex items-center gap-1 text-[12px] font-medium text-primary">
            <Sparkles className="h-3.5 w-3.5" aria-hidden />
            Sugerencias
          </p>
          <ul className="mt-1 list-disc space-y-0.5 pl-5 text-sm">
            {s.sugerencias.map((x, i) => (
              <li key={i}>{x}</li>
            ))}
          </ul>
        </div>
      ) : null}
    </div>
  );
}

/**
 * Reuniones con el cliente: se pega el transcript o se sube el archivo de la grabadora, y la IA resume lo
 * pedido con sugerencias. Vive en el cliente; se muestra en sus cotizaciones y eventos.
 */
export function ReunionesCliente({ clienteId, cotizacionId, compacto }: { clienteId: string; cotizacionId?: string | null; compacto?: boolean }) {
  const qc = useQueryClient();
  const clave = ["reuniones-cliente", clienteId];
  const { data: reuniones = [], isLoading } = useQuery({ queryKey: clave, queryFn: () => reunionesDeCliente(clienteId) });
  const [abierto, setAbierto] = useState(false);
  const [titulo, setTitulo] = useState("");
  const [fecha, setFecha] = useState(hoy());
  const [texto, setTexto] = useState("");
  const [verTexto, setVerTexto] = useState<string | null>(null);

  const resumir = useMutation({
    mutationFn: (id: string) => resumirReunion(id),
    onSuccess: () => qc.invalidateQueries({ queryKey: clave }),
    onError: (e) => {
      qc.invalidateQueries({ queryKey: clave });
      toast.error("No se pudo resumir", { description: mensajeError(e) });
    },
  });
  const crear = useMutation({
    mutationFn: () => crearReunion({ clienteId, cotizacionId, fecha, titulo, texto }),
    onSuccess: (r) => {
      setAbierto(false);
      setTitulo("");
      setTexto("");
      qc.invalidateQueries({ queryKey: clave });
      toast.success("Reunión guardada: la IA la está resumiendo");
      resumir.mutate(r.id);
    },
    onError: (e) => toast.error("No se pudo guardar la reunión", { description: mensajeError(e) }),
  });
  const borrar = useMutation({
    mutationFn: borrarReunion,
    onSuccess: () => qc.invalidateQueries({ queryKey: clave }),
    onError: (e) => toast.error("No se pudo borrar", { description: mensajeError(e) }),
  });

  const subir = async (f: File | undefined) => {
    if (!f) return;
    try {
      const t = await textoDeArchivo(f);
      setTexto(t);
      if (!titulo) setTitulo(f.name.replace(/\.[^.]+$/, ""));
    } catch (e) {
      toast.error("No se pudo leer el archivo", { description: mensajeError(e) });
    }
  };

  const visibles = compacto ? reuniones.slice(0, 2) : reuniones;
  return (
    <section className="space-y-3">
      <div className="flex items-center justify-between gap-2">
        <div>
          <h2 className="text-[15px] font-semibold text-foreground">Reuniones con el cliente</h2>
          <p className="text-[13px] text-muted-foreground">Transcripciones de las reuniones y lo que pidió, resumido por la IA.</p>
        </div>
        <Button size="sm" variant="outline" onClick={() => setAbierto(true)}>
          <Plus className="mr-1 h-4 w-4" />
          Reunión
        </Button>
      </div>

      {isLoading ? (
        <p className="text-sm text-muted-foreground">Cargando…</p>
      ) : reuniones.length === 0 ? (
        <p className="text-sm text-muted-foreground">Todavía no hay reuniones. Pega el transcript de la próxima para tener todo el contexto.</p>
      ) : (
        <ul className="divide-y divide-border border-y border-border">
          {visibles.map((r) => (
            <li key={r.id} className="space-y-2 py-3">
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <p className="truncate text-sm font-medium">{r.titulo}</p>
                  <p className="text-[12px] text-muted-foreground">{formatFecha(r.fecha)}</p>
                </div>
                <div className="flex shrink-0 items-center gap-1">
                  <Button size="sm" variant="ghost" className="h-8 text-[12px]" onClick={() => setVerTexto(r.texto)}>
                    Ver texto
                  </Button>
                  <Button
                    size="sm"
                    variant="ghost"
                    className="h-8 w-8 p-0 text-muted-foreground hover:text-destructive"
                    aria-label={`Borrar la reunión ${r.titulo}`}
                    onClick={async () => {
                      if (await confirmar({ title: `¿Borrar la reunión "${r.titulo}"?`, description: "Se borran el texto y el resumen.", confirmText: "Borrar", destructive: true }))
                        borrar.mutate(r.id);
                    }}
                  >
                    <Trash2 className="h-4 w-4" />
                  </Button>
                </div>
              </div>
              {r.resumen ? (
                <ResumenVista r={r} />
              ) : resumir.isPending && resumir.variables === r.id ? (
                <p className="flex items-center gap-2 text-sm text-muted-foreground">
                  <Loader2 className="h-4 w-4 animate-spin" />
                  Resumiendo…
                </p>
              ) : (
                <div className="flex items-center gap-2 text-sm text-muted-foreground">
                  {r.resumen_error ? "No se pudo resumir." : "Sin resumen todavía."}
                  <Button size="sm" variant="outline" className="h-8" disabled={resumir.isPending} onClick={() => resumir.mutate(r.id)}>
                    <Sparkles className="mr-1 h-3.5 w-3.5" />
                    Resumir con IA
                  </Button>
                </div>
              )}
            </li>
          ))}
        </ul>
      )}
      {compacto && reuniones.length > 2 && <p className="text-[12px] text-muted-foreground">Y {reuniones.length - 2} reuniones más en la ficha del cliente.</p>}

      <Dialog open={abierto} onOpenChange={setAbierto}>
        <DialogContent className="sm:max-w-2xl">
          <DialogHeader>
            <DialogTitle>Nueva reunión</DialogTitle>
            <DialogDescription>Pega el transcript o súbelo (.txt, .docx, .vtt, .srt). La IA lo resume al guardar.</DialogDescription>
          </DialogHeader>
          <div className="space-y-3">
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-[1fr_160px]">
              <div className="space-y-1.5">
                <Label htmlFor="reu-titulo">Título *</Label>
                <Input id="reu-titulo" value={titulo} onChange={(e) => setTitulo(e.target.value)} placeholder="Ej: Primera reunión, degustación" />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="reu-fecha">Fecha</Label>
                <CampoFecha id="reu-fecha" value={fecha} onChange={(v) => setFecha(v)} />
              </div>
            </div>
            <div className="space-y-1.5">
              <div className="flex items-center justify-between">
                <Label htmlFor="reu-texto">Transcript o notas *</Label>
                <label className="inline-flex cursor-pointer items-center gap-1 text-[12px] text-primary hover:underline">
                  <FileUp className="h-3.5 w-3.5" />
                  Subir archivo
                  <input type="file" accept=".txt,.md,.docx,.vtt,.srt" className="sr-only" onChange={(e) => subir(e.target.files?.[0])} />
                </label>
              </div>
              <Textarea id="reu-texto" rows={12} value={texto} onChange={(e) => setTexto(e.target.value)} placeholder="Pega aquí lo que se habló en la reunión" />
              <p className="text-[12px] text-muted-foreground">{texto.length.toLocaleString("es-CO")} caracteres</p>
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setAbierto(false)}>
              Cancelar
            </Button>
            <Button disabled={!titulo.trim() || texto.trim().length < 20 || crear.isPending} onClick={() => crear.mutate()}>
              {crear.isPending ? "Guardando…" : "Guardar y resumir"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={verTexto !== null} onOpenChange={(o) => !o && setVerTexto(null)}>
        <DialogContent className="sm:max-w-2xl">
          <DialogHeader>
            <DialogTitle>Texto de la reunión</DialogTitle>
          </DialogHeader>
          <pre className="max-h-[60vh] overflow-y-auto whitespace-pre-wrap font-sans text-sm">{verTexto}</pre>
        </DialogContent>
      </Dialog>
    </section>
  );
}

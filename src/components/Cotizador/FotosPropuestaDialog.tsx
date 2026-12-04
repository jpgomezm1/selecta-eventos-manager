/**
 * Elegir la portada y la foto de sección de la propuesta desde el banco de fotos
 * (public/propuestas/<plantilla>/opciones). Sin elegir, cada plantilla usa la suya.
 */
import { useEffect, useState } from "react";
import { Check } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { setFotosPropuesta } from "@/integrations/supabase/apiCotizador";
import { mensajeError } from "@/lib/errores";
import { bancoDeFotos, IMAGENES_PROPUESTA, type SeccionImagen } from "@/lib/propuestaImagenes";
import { PLANTILLA_INFO, PLANTILLAS, type Plantilla } from "@/lib/propuestaPlantillas";
import { cn } from "@/lib/utils";

const BANCO = bancoDeFotos();

const SECCION_INFO: Record<SeccionImagen, { nombre: string; ayuda: string }> = {
  portada: { nombre: "Portada", ayuda: "La foto grande con la que abre la propuesta." },
  seccion: { nombre: "Foto de sección", ayuda: "La que acompaña el menú o la barra, más abajo." },
};

export function FotosPropuestaDialog({
  open,
  onOpenChange,
  cotizacionId,
  plantilla,
  actuales,
  onGuardado,
}: {
  open: boolean;
  onOpenChange: (v: boolean) => void;
  cotizacionId: string;
  plantilla: Plantilla;
  actuales: { imagen_portada?: string | null; imagen_seccion?: string | null };
  onGuardado: () => void;
}) {
  const [seccion, setSeccion] = useState<SeccionImagen>("portada");
  const [grupo, setGrupo] = useState<Plantilla>(plantilla);
  const [portada, setPortada] = useState<string | null>(actuales.imagen_portada ?? null);
  const [foto2, setFoto2] = useState<string | null>(actuales.imagen_seccion ?? null);
  const [guardando, setGuardando] = useState(false);

  useEffect(() => {
    if (!open) return;
    setPortada(actuales.imagen_portada ?? null);
    setFoto2(actuales.imagen_seccion ?? null);
    setGrupo(plantilla);
    setSeccion("portada");
  }, [open, actuales.imagen_portada, actuales.imagen_seccion, plantilla]);

  const elegida = seccion === "portada" ? portada : foto2;
  const elegir = (src: string | null) => (seccion === "portada" ? setPortada(src) : setFoto2(src));
  const porDefecto = IMAGENES_PROPUESTA[plantilla][seccion].src;

  const guardar = async () => {
    setGuardando(true);
    try {
      await setFotosPropuesta(cotizacionId, { imagen_portada: portada, imagen_seccion: foto2 });
      toast.success("Fotos de la propuesta guardadas");
      onGuardado();
      onOpenChange(false);
    } catch (e) {
      toast.error("No se pudieron guardar las fotos", { description: mensajeError(e) });
    } finally {
      setGuardando(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[92vh] max-w-4xl overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Fotos de la propuesta</DialogTitle>
          <DialogDescription>
            Elige la portada y la foto de sección que verá el cliente. Sin elegir, se usan las de la plantilla{" "}
            {PLANTILLA_INFO[plantilla].nombre}.
          </DialogDescription>
        </DialogHeader>

        <Tabs value={seccion} onValueChange={(v) => setSeccion(v as SeccionImagen)}>
          <TabsList>
            {(Object.keys(SECCION_INFO) as SeccionImagen[]).map((s) => (
              <TabsTrigger key={s} value={s}>
                {SECCION_INFO[s].nombre}
              </TabsTrigger>
            ))}
          </TabsList>
          {(Object.keys(SECCION_INFO) as SeccionImagen[]).map((s) => (
            <TabsContent key={s} value={s} className="space-y-4">
              <p className="text-sm text-muted-foreground">{SECCION_INFO[s].ayuda}</p>
              <div className="flex flex-wrap gap-2">
                {PLANTILLAS.map((p) => (
                  <Button
                    key={p}
                    type="button"
                    size="sm"
                    variant={grupo === p ? "default" : "outline"}
                    onClick={() => setGrupo(p)}
                  >
                    {PLANTILLA_INFO[p].nombre}
                  </Button>
                ))}
              </div>
              <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
                <li>
                  <FotoOpcion
                    src={porDefecto}
                    etiqueta="La de la plantilla"
                    activa={elegida === null}
                    onClick={() => elegir(null)}
                  />
                </li>
                {BANCO[grupo].map((f, i) => (
                  <li key={f.src}>
                    <FotoOpcion
                      src={f.mini}
                      etiqueta={`${PLANTILLA_INFO[grupo].nombre} ${i + 1}`}
                      activa={elegida === f.src}
                      onClick={() => elegir(f.src)}
                    />
                  </li>
                ))}
              </ul>
            </TabsContent>
          ))}
        </Tabs>

        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>
            Cancelar
          </Button>
          <Button onClick={guardar} disabled={guardando}>
            {guardando ? "Guardando…" : "Guardar fotos"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function FotoOpcion({ src, etiqueta, activa, onClick }: { src: string; etiqueta: string; activa: boolean; onClick: () => void }) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={activa}
      className={cn(
        "group relative block w-full overflow-hidden rounded-lg border-2 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
        activa ? "border-primary" : "border-transparent hover:border-border"
      )}
    >
      <img src={src} alt="" loading="lazy" className="aspect-[3/2] w-full bg-muted object-cover" />
      <span className="block px-2 py-1.5 text-xs text-foreground">{etiqueta}</span>
      {activa && (
        <span className="absolute right-2 top-2 rounded-full bg-primary p-1 text-primary-foreground">
          <Check className="h-3.5 w-3.5" aria-hidden />
        </span>
      )}
    </button>
  );
}

import { useEffect, useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Eye } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Sheet, SheetContent, SheetDescription, SheetTitle } from "@/components/ui/sheet";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { getCondicionesPrevia, type OrigenCondiciones } from "@/integrations/supabase/apiShare";
import { enlaceContacto } from "@/lib/contactoSelecta";
import { PLANTILLA_INFO, PLANTILLAS, esPlantilla, type Plantilla } from "@/lib/propuestaPlantillas";
import { datosPropuesta, type DatosPublicos } from "@/lib/vistaPreviaPropuesta";
import { PiePropuesta } from "@/components/Propuesta/compartido";
import { PlantillaBoda } from "@/components/Propuesta/PlantillaBoda";
import { PlantillaCorporativo } from "@/components/Propuesta/PlantillaCorporativo";
import { PlantillaSocial } from "@/components/Propuesta/PlantillaSocial";
import { PlantillaCoctel } from "@/components/Propuesta/PlantillaCoctel";
import { PlantillaToGo } from "@/components/Propuesta/PlantillaToGo";
import { FUENTES, PreviaPropuesta, useFuentesPropuesta, type VistaPropuesta } from "@/components/Propuesta/tipos";

const PLANTILLA_COMPONENTE: Record<Plantilla, (p: { vista: VistaPropuesta }) => JSX.Element> = {
  boda: PlantillaBoda,
  corporativo: PlantillaCorporativo,
  social: PlantillaSocial,
  coctel: PlantillaCoctel,
  togo: PlantillaToGo,
};

/** Botón que abre la vista previa; mismo aspecto en el cotizador y en el editor de una opción. */
export function BotonVistaPrevia({ onClick, className }: { onClick: () => void; className?: string }) {
  return (
    <Button type="button" variant="outline" size="sm" onClick={onClick} className={className}>
      <Eye className="mr-1.5 h-4 w-4" strokeWidth={1.75} />
      Vista previa
    </Button>
  );
}

/**
 * "Vista previa" de la propuesta mientras se arma: dibuja la misma plantilla que
 * ve el cliente en /compartido/:token, con los datos del borrador en memoria.
 * No guarda nada (solo consulta las condiciones comerciales); aceptar, pedir cambios y conversar quedan
 * deshabilitados. En PC es un panel lateral ancho; en el celular, pantalla completa.
 */
export function VistaPreviaPropuesta({
  abierta,
  onAbiertaChange,
  datos,
  condicionesDe,
  indiceInicial = 0,
}: {
  abierta: boolean;
  onAbiertaChange: (abierta: boolean) => void;
  /** Datos armados con `propuestaDesdeBorrador`; null mientras está cerrada. */
  datos: DatosPublicos | null;
  condicionesDe: OrigenCondiciones;
  /** Opción que se muestra al abrir (la que se está editando). */
  indiceInicial?: number;
}) {
  return (
    <Sheet open={abierta} onOpenChange={onAbiertaChange}>
      <SheetContent
        side="right"
        className="flex w-full flex-col gap-0 p-0 sm:max-w-none lg:w-[min(1120px,92vw)]"
      >
        {abierta && datos && <Contenido datos={datos} condicionesDe={condicionesDe} indiceInicial={indiceInicial} />}
      </SheetContent>
    </Sheet>
  );
}

function Contenido({
  datos: borrador,
  condicionesDe,
  indiceInicial,
}: {
  datos: DatosPublicos;
  condicionesDe: OrigenCondiciones;
  indiceInicial: number;
}) {
  useFuentesPropuesta();
  const condiciones = useQuery({
    queryKey: ["condiciones-previa", condicionesDe],
    queryFn: () => getCondicionesPrevia(condicionesDe),
    staleTime: 0,
  });
  const datos: DatosPublicos = { ...borrador, condiciones: condiciones.data ?? [] };
  const [indice, setIndice] = useState(Math.min(indiceInicial, Math.max(0, datos.versiones.length - 1)));
  const [plantillaElegida, setPlantillaElegida] = useState<Plantilla | "auto">("auto");
  const portadaRef = useRef<HTMLElement>(null);
  const totalRef = useRef<HTMLElement>(null);
  const pieRef = useRef<HTMLElement>(null);
  const scrollRef = useRef<HTMLDivElement>(null);

  // Si se borra una opción con la vista abierta, volver a una que exista.
  useEffect(() => {
    if (indice > datos.versiones.length - 1) setIndice(Math.max(0, datos.versiones.length - 1));
  }, [datos.versiones.length, indice]);

  const d = datosPropuesta(datos, { indice, plantillaForzada: plantillaElegida === "auto" ? null : plantillaElegida });
  const automatica = datosPropuesta(datos, { indice }).plantilla;
  const { cotizacion } = datos;

  const vista: VistaPropuesta = {
    ...d,
    token: "",
    cotizacion,
    versiones: datos.versiones,
    indiceActual: indice,
    cambiarOpcion: setIndice,
    transicion: false,
    contacto: enlaceContacto(`Hola, me interesa la propuesta "${cotizacion.nombre_cotizacion}".`),
    pedidos: [],
    pedidosDe: () => [],
    pedirCambio: () => {},
    refs: { portada: portadaRef, total: totalRef, pie: pieRef },
  };

  const Componente = PLANTILLA_COMPONENTE[d.plantilla];
  const oscuro = d.plantilla === "coctel";
  const vacia = d.secciones.length === 0;

  return (
    <>
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2 border-b border-border bg-background py-3 pl-4 pr-14 sm:pl-6">
        <div className="min-w-0 flex-1">
          <SheetTitle className="text-[15px] font-semibold text-foreground">Vista previa</SheetTitle>
          <SheetDescription className="text-[13px] text-muted-foreground">
            Así la verá el cliente. Sin guardar; aceptar y pedir cambios están deshabilitados.
          </SheetDescription>
        </div>
        <Select
          value={plantillaElegida}
          onValueChange={(v) => {
            setPlantillaElegida(esPlantilla(v) ? v : "auto");
            scrollRef.current?.scrollTo({ top: 0 });
          }}
        >
          <SelectTrigger aria-label="Plantilla de la vista previa" className="h-9 w-auto gap-2 text-[13px]">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="auto">
              {esPlantilla(cotizacion.plantilla_propuesta) ? "Plantilla elegida" : "Plantilla automática"} ({PLANTILLA_INFO[automatica].nombre})
            </SelectItem>
            {PLANTILLAS.map((p) => (
              <SelectItem key={p} value={p}>
                {PLANTILLA_INFO[p].nombre}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>

      {condiciones.isError && (
        <p className="border-b border-border bg-muted/40 px-4 py-2 text-[13px] text-warning sm:px-6">
          No se pudieron cargar las condiciones comerciales. El cliente sí las verá en la propuesta.
        </p>
      )}

      {vacia && (
        <p className="border-b border-border bg-muted/40 px-4 py-2 text-[13px] text-muted-foreground sm:px-6">
          {datos.versiones[indice]?.nombre_opcion ?? "Esta opción"} todavía no tiene ítems: agrega platos, personal o menaje para ver la propuesta completa.
        </p>
      )}

      <div ref={scrollRef} className="min-h-0 flex-1 overflow-y-auto">
        <PreviaPropuesta.Provider value={true}>
          <div data-plantilla={d.plantilla} className={oscuro ? "bg-sidebar" : "bg-paper"}>
            <Componente vista={vista} />
            <PiePropuesta vista={vista} tono={oscuro ? "oscuro" : "claro"} fuenteTitulo={FUENTES[d.plantilla].titulo} />
          </div>
        </PreviaPropuesta.Provider>
      </div>
    </>
  );
}

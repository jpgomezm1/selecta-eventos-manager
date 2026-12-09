import { useEffect, useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Boxes } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { menajeCatalogoUpdate } from "@/integrations/supabase/apiMenaje";
import { mensajeError } from "@/lib/errores";
import { useParametro } from "@/hooks/useParametro";
import { TIPOS_BODEGA, type MenajeCatalogo, type TipoBodega } from "@/types/menaje";

const num = (v: string) => (v.trim() === "" ? null : Number(v.replace(",", ".")));
const txt = (v: number | null | undefined) => (v == null ? "" : String(v));

/**
 * Ficha de bodega de un ítem (F1.3.1): tipo, embalaje, volumen y peso (para el
 * cálculo de transporte), ubicación en la bodega y días de lavado.
 */
export function FichaBodegaDialog({ item, puedeEditar }: { item: MenajeCatalogo; puedeEditar: boolean }) {
  const qc = useQueryClient();
  const lavadoHoras = Number(useParametro("lavado_horas", 24));
  const lavadoDefecto = Math.ceil(lavadoHoras / 24);
  const [abierto, setAbierto] = useState(false);
  const [tipo, setTipo] = useState<TipoBodega>("menaje");
  const [embalaje, setEmbalaje] = useState("");
  const [unidades, setUnidades] = useState("");
  const [volumen, setVolumen] = useState("");
  const [peso, setPeso] = useState("");
  const [ubicacion, setUbicacion] = useState("");
  const [lavado, setLavado] = useState("");
  const [medidas, setMedidas] = useState("");
  const [fuera, setFuera] = useState("");
  const [fueraNota, setFueraNota] = useState("");
  const [porContar, setPorContar] = useState(false);
  const diasAlistamiento = Number(useParametro("menaje_dias_alistamiento", 2));

  useEffect(() => {
    if (!abierto) return;
    setTipo(item.tipo_bodega ?? "menaje");
    setEmbalaje(item.embalaje_nombre ?? "");
    setUnidades(txt(item.unidades_por_embalaje));
    setVolumen(txt(item.volumen_embalaje_m3));
    setPeso(txt(item.peso_embalaje_kg));
    setUbicacion(item.ubicacion_bodega ?? "");
    setLavado(txt(item.dias_lavado));
    setMedidas(item.medidas ?? "");
    setFuera(item.fuera_bodega ? String(item.fuera_bodega) : "");
    setFueraNota(item.fuera_bodega_nota ?? "");
    setPorContar(!!item.por_contar);
  }, [abierto, item]);

  const guardar = useMutation({
    mutationFn: () =>
      menajeCatalogoUpdate(item.id, {
        tipo_bodega: tipo,
        embalaje_nombre: embalaje.trim() || null,
        unidades_por_embalaje: num(unidades),
        volumen_embalaje_m3: num(volumen),
        peso_embalaje_kg: num(peso),
        ubicacion_bodega: ubicacion.trim() || null,
        dias_lavado: num(lavado),
        medidas: medidas.trim() || null,
        fuera_bodega: Math.max(0, Math.floor(num(fuera) ?? 0)),
        fuera_bodega_nota: fueraNota.trim() || null,
        por_contar: porContar,
      }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["menaje-catalogo"] });
      toast.success(`Ficha de "${item.nombre}" guardada`);
      setAbierto(false);
    },
    onError: (e) => toast.error("No se pudo guardar la ficha", { description: mensajeError(e) }),
  });

  const embalajes =
    item.unidades_por_embalaje && item.stock_total
      ? Math.ceil(item.stock_total / item.unidades_por_embalaje)
      : null;

  return (
    <>
      <Button
        variant="ghost"
        size="sm"
        onClick={() => setAbierto(true)}
        className="h-8 w-8 p-0 text-muted-foreground hover:bg-muted hover:text-foreground"
        aria-label={`Ficha de bodega de ${item.nombre}`}
        title="Ficha de bodega"
      >
        <Boxes className="h-4 w-4" />
      </Button>
      <Dialog open={abierto} onOpenChange={setAbierto}>
        <DialogContent className="sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>Ficha de bodega · {item.nombre}</DialogTitle>
            <DialogDescription>
              El embalaje, el volumen y el peso sirven para alistar y para calcular el transporte.
              {embalajes != null && ` Hoy son ${embalajes} ${item.embalaje_nombre || "embalajes"}.`}
            </DialogDescription>
          </DialogHeader>
          {item.embalaje_estimado && (
            <p className="text-[13px] text-warning">Estos datos son un supuesto por categoría. Cuenta una canasta real y corrígelos.</p>
          )}

          <fieldset disabled={!puedeEditar} className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div className="space-y-1.5 sm:col-span-2">
              <Label htmlFor="ficha-tipo">Tipo</Label>
              <Select value={tipo} onValueChange={(v) => setTipo(v as TipoBodega)} disabled={!puedeEditar}>
                <SelectTrigger id="ficha-tipo">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {TIPOS_BODEGA.map((t) => (
                    <SelectItem key={t.value} value={t.value}>
                      {t.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="ficha-embalaje">Embalaje</Label>
              <Input id="ficha-embalaje" placeholder="Ej: canasta" value={embalaje} onChange={(e) => setEmbalaje(e.target.value)} />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="ficha-unidades">Unidades por embalaje</Label>
              <Input id="ficha-unidades" inputMode="numeric" placeholder="Ej: 25" value={unidades} onChange={(e) => setUnidades(e.target.value)} />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="ficha-volumen">Volumen del embalaje (m³)</Label>
              <Input id="ficha-volumen" inputMode="decimal" placeholder="Ej: 0,06" value={volumen} onChange={(e) => setVolumen(e.target.value)} />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="ficha-peso">Peso del embalaje (kg)</Label>
              <Input id="ficha-peso" inputMode="decimal" placeholder="Ej: 9" value={peso} onChange={(e) => setPeso(e.target.value)} />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="ficha-ubicacion">Ubicación en bodega</Label>
              <Input id="ficha-ubicacion" placeholder="Ej: estante B3" value={ubicacion} onChange={(e) => setUbicacion(e.target.value)} />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="ficha-lavado">Días de lavado</Label>
              <Input
                id="ficha-lavado"
                inputMode="numeric"
                placeholder={`${lavadoDefecto} (por defecto)`}
                value={lavado}
                onChange={(e) => setLavado(e.target.value)}
              />
            </div>
            <div className="space-y-1.5 sm:col-span-2">
              <Label htmlFor="ficha-medidas">Medidas</Label>
              <Input id="ficha-medidas" placeholder="Ej: largo 220 cm · ancho 94 cm · alto 79 cm" value={medidas} onChange={(e) => setMedidas(e.target.value)} />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="ficha-fuera">Fuera de bodega (prestadas)</Label>
              <Input id="ficha-fuera" inputMode="numeric" placeholder="0" value={fuera} onChange={(e) => setFuera(e.target.value)} />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="ficha-fuera-nota">Dónde están</Label>
              <Input id="ficha-fuera-nota" placeholder="Ej: préstamo a la sede del Poblado" value={fueraNota} onChange={(e) => setFueraNota(e.target.value)} />
            </div>
            <label className="flex items-center gap-2 text-[13px] text-foreground sm:col-span-2">
              <input type="checkbox" className="h-4 w-4 accent-primary" checked={porContar} onChange={(e) => setPorContar(e.target.checked)} />
              Por contar: el inventario no trae un número confiable
            </label>
          </fieldset>
          <p className="text-xs text-muted-foreground">
            Una reserva ocupa el ítem desde {diasAlistamiento} {diasAlistamiento === 1 ? "día" : "días"} antes del evento (alistamiento) hasta el día siguiente, más los días de lavado.
            Lo que está fuera de bodega no cuenta como disponible.
          </p>

          <DialogFooter>
            <Button variant="ghost" onClick={() => setAbierto(false)}>
              {puedeEditar ? "Cancelar" : "Cerrar"}
            </Button>
            {puedeEditar && (
              <Button onClick={() => guardar.mutate()} disabled={guardar.isPending}>
                {guardar.isPending ? "Guardando…" : "Guardar ficha"}
              </Button>
            )}
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}

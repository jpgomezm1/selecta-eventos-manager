import { useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { addMonths, endOfMonth, format, startOfMonth } from "date-fns";
import { es } from "date-fns/locale";
import { toast } from "sonner";
import { ChevronLeft, ChevronRight, Loader2, Trash2, UtensilsCrossed, Trash } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Command, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList } from "@/components/ui/command";
import { EstadoError } from "@/components/EstadoError";
import { useCan } from "@/hooks/useCan";
import { mensajeError } from "@/lib/errores";
import { formatFecha, formatNumero } from "@/lib/formato";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { cn } from "@/lib/utils";
import {
  MOTIVOS_MERMA,
  buscarItemsCocina,
  consumosPorPersona,
  eliminarRegistroCocina,
  marcarConsumosDescontados,
  motivoMermaTxt,
  personalParaConsumo,
  registrarConsumoInterno,
  registrarMerma,
  eventosCercanosMerma,
  registrosCocina,
  type ItemCocina,
  type MotivoMerma,
  type RegistroCocina,
} from "@/integrations/supabase/apiCocina";

const num = (s: string) => Number(s.replace(",", ".")) || 0;
const pesos = (n: number) => `$${formatNumero(Math.round(n))}`;
const hoy = () => format(new Date(), "yyyy-MM-dd");

/**
 * Lo que pasa en cocina fuera del plan: mermas (vencido, se quemó, se cayó, sobró) y el
 * almuerzo del equipo, que descuenta inventario y queda al costo para descontar de nómina.
 */
export default function MermasAlmuerzos() {
  const can = useCan();
  const puedeRegistrar = can(["admin", "produccion", "cocina", "bodega_alimentos"]);
  const puedeAlmuerzo = can(["admin", "produccion", "cocina"]);
  const esFinanzas = can(["admin", "finanzas"]);
  const [dialogo, setDialogo] = useState<"merma" | "almuerzo" | null>(null);
  const qc = useQueryClient();

  const dia = hoy();
  const registros = useQuery({ queryKey: ["registros-cocina", dia], queryFn: () => registrosCocina(dia, dia) });
  const borrar = useMutation({
    mutationFn: (r: RegistroCocina) => eliminarRegistroCocina(r.tipo, r.id),
    onSuccess: () => {
      toast.success("Borrado; lo descontado volvió al inventario");
      qc.invalidateQueries({ queryKey: ["registros-cocina"] });
      qc.invalidateQueries({ queryKey: ["consumos-persona"] });
    },
    onError: (e) => toast.error("No se pudo borrar", { description: mensajeError(e) }),
  });

  return (
    <div className="space-y-8">
      {(puedeRegistrar || puedeAlmuerzo) && (
        <div className="grid grid-cols-2 gap-3 sm:max-w-md">
          {puedeRegistrar && (
            <Button variant="outline" className="h-16 flex-col gap-1 text-[14px]" onClick={() => setDialogo("merma")}>
              <Trash className="h-5 w-5" />Merma
            </Button>
          )}
          {puedeAlmuerzo && (
            <Button variant="outline" className="h-16 flex-col gap-1 text-[14px]" onClick={() => setDialogo("almuerzo")}>
              <UtensilsCrossed className="h-5 w-5" />Almuerzo del equipo
            </Button>
          )}
        </div>
      )}

      <section className="space-y-2">
        <h2 className="text-[15px] font-semibold text-foreground">Hoy</h2>
        {registros.error ? (
          <EstadoError titulo="No se pudo cargar" error={registros.error} onRetry={() => registros.refetch()} />
        ) : (registros.data ?? []).length === 0 ? (
          <p className="border-t border-border py-3 text-[13px] text-muted-foreground">Nada registrado hoy.</p>
        ) : (
          (registros.data ?? []).map((r) => (
            <div key={`${r.tipo}-${r.id}`} className="flex items-center gap-3 border-t border-border py-2 text-[13px]">
              <span className="w-20 shrink-0 text-[12px] text-muted-foreground">{r.tipo === "merma" ? "Merma" : "Almuerzo"}</span>
              <span className="min-w-0 flex-1">
                {r.que} <span className="tabular-nums text-muted-foreground">× {formatNumero(r.cantidad)} {r.unidad}</span>
                <span className="block text-[12px] text-muted-foreground">
                  {r.tipo === "merma" ? motivoMermaTxt(r.detalle ?? "") : r.persona}
                  {r.sin_stock && " · no había todo en inventario"}
                  {r.estado === "descontado" && " · descontado de nómina"}
                </span>
              </span>
              <span className="shrink-0 tabular-nums">{pesos(r.costo)}</span>
              {puedeRegistrar && r.estado !== "descontado" && (
                <Button size="sm" variant="ghost" className="h-11 w-11 shrink-0 p-0 text-muted-foreground sm:h-8 sm:w-8" aria-label="Borrar"
                  disabled={borrar.isPending} onClick={() => borrar.mutate(r)}>
                  <Trash2 className="h-4 w-4" />
                </Button>
              )}
            </div>
          ))
        )}
      </section>

      <ConsumosDelMes esFinanzas={esFinanzas} />

      {dialogo === "merma" && <MermaDialog onClose={() => setDialogo(null)} />}
      {dialogo === "almuerzo" && <AlmuerzoDialog onClose={() => setDialogo(null)} />}
    </div>
  );
}

/**
 * Lo que cada persona consumió en el mes, para descontarlo de la nómina. Quien está en el personal de
 * eventos se descuenta solo en su liquidación quincenal; finanzas marca aquí a mano los de planta.
 */
export function ConsumosDelMes({ esFinanzas }: { esFinanzas: boolean }) {
  const qc = useQueryClient();
  const [mes, setMes] = useState(() => startOfMonth(new Date()));
  const desde = format(mes, "yyyy-MM-dd");
  const hasta = format(endOfMonth(mes), "yyyy-MM-dd");
  const { data = [], error, refetch } = useQuery({ queryKey: ["consumos-persona", desde], queryFn: () => consumosPorPersona(desde, hasta) });
  const marcar = useMutation({
    mutationFn: (persona: string) => marcarConsumosDescontados(persona, desde, hasta),
    onSuccess: () => {
      toast.success("Marcado como descontado de nómina");
      qc.invalidateQueries({ queryKey: ["consumos-persona"] });
      qc.invalidateQueries({ queryKey: ["registros-cocina"] });
    },
    onError: (e) => toast.error("No se pudo marcar", { description: mensajeError(e) }),
  });
  const total = data.reduce((s, p) => s + p.por_descontar, 0);

  return (
    <section className="space-y-2">
      <div className="flex items-baseline justify-between gap-2">
        <h2 className="flex items-center gap-1 text-[15px] font-semibold text-foreground">
          <Button size="icon" variant="ghost" className="h-8 w-8" aria-label="Mes anterior" onClick={() => setMes((m) => addMonths(m, -1))}>
            <ChevronLeft className="h-4 w-4" />
          </Button>
          <span className="first-letter:uppercase">Almuerzos de {format(mes, "MMMM yyyy", { locale: es })}</span>
          <Button size="icon" variant="ghost" className="h-8 w-8" aria-label="Mes siguiente" onClick={() => setMes((m) => addMonths(m, 1))}>
            <ChevronRight className="h-4 w-4" />
          </Button>
        </h2>
        {total > 0 && <span className="tabular-nums text-[13px] font-medium">{pesos(total)} por descontar</span>}
      </div>
      {error ? (
        <EstadoError titulo="No se pudo cargar" error={error} onRetry={() => refetch()} />
      ) : data.length === 0 ? (
        <p className="border-t border-border py-3 text-[13px] text-muted-foreground">Nadie pidió almuerzo en este mes.</p>
      ) : (
        data.map((p) => (
          <div key={p.persona} className="flex items-center gap-3 border-t border-border py-2 text-[13px]">
            <span className="min-w-0 flex-1">
              {p.persona}
              <span className="block text-[12px] text-muted-foreground">{p.consumos} {p.consumos === 1 ? "consumo" : "consumos"} · {pesos(p.costo)} al costo</span>
            </span>
            {p.por_descontar > 0 ? (
              <>
                <span className="shrink-0 tabular-nums">{pesos(p.por_descontar)}</span>
                {p.personal_id ? (
                  <span className="shrink-0 text-[12px] text-muted-foreground" title="Está en el personal de eventos: se descuenta solo en su liquidación quincenal">
                    sale en la liquidación
                  </span>
                ) : esFinanzas && (
                  <Button size="sm" variant="ghost" className="h-11 shrink-0 text-primary sm:h-8" disabled={marcar.isPending} onClick={() => marcar.mutate(p.persona)}>
                    Ya se descontó
                  </Button>
                )}
              </>
            ) : (
              <span className="shrink-0 text-[12px] text-muted-foreground">Descontado</span>
            )}
          </div>
        ))
      )}
    </section>
  );
}

/** Buscador de un plato o insumo, pensado para el dedo: lista grande, sin popovers. */
function ElegirItem({ value, onChange, soloPlatos }: { value: ItemCocina | null; onChange: (i: ItemCocina | null) => void; soloPlatos?: boolean }) {
  const { data = [], isLoading } = useQuery({ queryKey: ["items-cocina"], queryFn: buscarItemsCocina, staleTime: 5 * 60_000 });
  const lista = useMemo(() => (soloPlatos ? data.filter((i) => i.tipo === "plato") : data), [data, soloPlatos]);
  if (value) {
    return (
      <div className="flex items-center justify-between gap-2 rounded-md border border-border px-3 py-2 text-sm">
        <span className="min-w-0">
          {value.nombre}
          <span className="ml-2 text-[12px] text-muted-foreground">{value.tipo === "plato" ? "plato" : value.unidad}</span>
        </span>
        <Button type="button" size="sm" variant="ghost" className="h-9" onClick={() => onChange(null)}>Cambiar</Button>
      </div>
    );
  }
  return (
    <Command className="rounded-md border border-border">
      <CommandInput placeholder={soloPlatos ? "Buscar plato…" : "Buscar insumo, preparación o plato…"} className="h-11" />
      <CommandList className="max-h-56">
        <CommandEmpty>{isLoading ? "Cargando…" : "No aparece."}</CommandEmpty>
        {(["plato", "insumo"] as const).map((t) => {
          const items = lista.filter((i) => i.tipo === t);
          if (items.length === 0) return null;
          return (
            <CommandGroup key={t} heading={t === "plato" ? "Platos" : "Insumos y preparaciones"}>
              {items.map((i) => (
                <CommandItem key={`${t}-${i.id}`} value={`${i.nombre} ${t}`} className="min-h-[40px]" onSelect={() => onChange(i)}>
                  {i.nombre}
                  <span className="ml-auto text-[12px] text-muted-foreground">{i.tipo === "plato" ? "" : i.unidad}</span>
                </CommandItem>
              ))}
            </CommandGroup>
          );
        })}
      </CommandList>
    </Command>
  );
}

const SIN_EVENTO = "__ninguno__";

function MermaDialog({ onClose }: { onClose: () => void }) {
  const qc = useQueryClient();
  const [item, setItem] = useState<ItemCocina | null>(null);
  const [cantidad, setCantidad] = useState("");
  const [motivo, setMotivo] = useState<MotivoMerma | null>(null);
  const [notas, setNotas] = useState("");
  // QA2 #31 · la merma de un evento va a su ficha (Gerencia → evento → mermas).
  const [eventoId, setEventoId] = useState<string>(SIN_EVENTO);
  const { data: eventos = [] } = useQuery({ queryKey: ["eventos-cercanos-merma"], queryFn: eventosCercanosMerma, staleTime: 5 * 60_000 });
  const guardar = useMutation({
    mutationFn: () =>
      registrarMerma({ item: item!, cantidad: num(cantidad), motivo: motivo!, notas, eventoId: eventoId === SIN_EVENTO ? null : eventoId }),
    onSuccess: () => {
      toast.success(`Merma registrada: ${item!.nombre}`);
      qc.invalidateQueries({ queryKey: ["registros-cocina"] });
      onClose();
    },
    onError: (e) => toast.error("No se pudo registrar", { description: mensajeError(e) }),
  });
  const listo = item && num(cantidad) > 0 && motivo && (motivo !== "otro" || notas.trim());

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-h-[90vh] max-w-md overflow-y-auto">
        <DialogHeader><DialogTitle className="text-base">Merma</DialogTitle></DialogHeader>
        <ElegirItem value={item} onChange={setItem} />
        <div className="space-y-1">
          <Label htmlFor="mm-cant" className="text-xs">Cantidad {item ? `(${item.unidad})` : ""}</Label>
          <Input id="mm-cant" className="h-11 text-lg" inputMode="decimal" value={cantidad} onChange={(e) => setCantidad(e.target.value)} />
        </div>
        <div className="grid grid-cols-3 gap-2">
          {MOTIVOS_MERMA.map(([k, t]) => (
            <Button key={k} type="button" variant={motivo === k ? "default" : "outline"} className="h-11 text-[13px]" onClick={() => setMotivo(k)}>{t}</Button>
          ))}
        </div>
        <div className="space-y-1">
          <Label className="text-xs">¿De qué evento?</Label>
          <Select value={eventoId} onValueChange={setEventoId}>
            <SelectTrigger className="h-11"><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value={SIN_EVENTO}>De ningún evento (producción general)</SelectItem>
              {eventos.map((e) => (
                <SelectItem key={e.id} value={e.id}>{e.nombre} · {formatFecha(e.fecha)}</SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        <Textarea rows={2} placeholder={motivo === "otro" ? "¿Qué pasó? (obligatorio)" : "Nota (opcional)"} value={notas} onChange={(e) => setNotas(e.target.value)} />
        {item?.tipo === "plato" && (
          <p className="text-[11px] text-muted-foreground">Un plato ya producido no se vuelve a descontar del inventario: queda su costo como pérdida.</p>
        )}
        <DialogFooter>
          <Button variant="ghost" onClick={onClose}>Cancelar</Button>
          <Button className="h-11 px-6" disabled={!listo || guardar.isPending} onClick={() => guardar.mutate()}>
            {guardar.isPending && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}Registrar
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function AlmuerzoDialog({ onClose }: { onClose: () => void }) {
  const qc = useQueryClient();
  const [buscar, setBuscar] = useState("");
  const [persona, setPersona] = useState<{ id: string | null; nombre: string } | null>(null);
  const [item, setItem] = useState<ItemCocina | null>(null);
  const [cantidad, setCantidad] = useState("1");
  const { data: equipo = [] } = useQuery({ queryKey: ["personal-consumo"], queryFn: personalParaConsumo, staleTime: 5 * 60_000 });
  const filtrados = useMemo(() => {
    const q = buscar.trim().toLowerCase();
    return q ? equipo.filter((p) => p.nombre.toLowerCase().includes(q)).slice(0, 6) : [];
  }, [buscar, equipo]);
  const guardar = useMutation({
    mutationFn: () => registrarConsumoInterno({ personalId: persona!.id, persona: persona!.nombre, item: item!, cantidad: num(cantidad) }),
    onSuccess: () => {
      toast.success(`Almuerzo de ${persona!.nombre} registrado`);
      qc.invalidateQueries({ queryKey: ["registros-cocina"] });
      qc.invalidateQueries({ queryKey: ["consumos-persona"] });
      onClose();
    },
    onError: (e) => toast.error("No se pudo registrar", { description: mensajeError(e) }),
  });

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-h-[90vh] max-w-md overflow-y-auto">
        <DialogHeader>
          <DialogTitle className="text-base">Almuerzo del equipo</DialogTitle>
          <p className="text-xs text-muted-foreground">Se descuenta del inventario y queda al costo para descontar de nómina.</p>
        </DialogHeader>
        {persona ? (
          <div className="flex items-center justify-between gap-2 rounded-md border border-border px-3 py-2 text-sm">
            <span>{persona.nombre}</span>
            <Button type="button" size="sm" variant="ghost" className="h-9" onClick={() => setPersona(null)}>Cambiar</Button>
          </div>
        ) : (
          <div className="space-y-1">
            <Label htmlFor="al-quien" className="text-xs">¿Para quién?</Label>
            <Input id="al-quien" className="h-11" placeholder="Nombre" value={buscar} onChange={(e) => setBuscar(e.target.value)} />
            {filtrados.map((p) => (
              <button key={p.id} type="button" className="block min-h-[40px] w-full rounded px-2 text-left text-sm hover:bg-muted/60" onClick={() => setPersona(p)}>
                {p.nombre}
              </button>
            ))}
            {buscar.trim().length > 2 && (
              <button type="button" className={cn("block min-h-[40px] w-full rounded px-2 text-left text-sm text-primary hover:bg-muted/60")}
                onClick={() => setPersona({ id: null, nombre: buscar.trim() })}>
                Usar «{buscar.trim()}» (no está en Personal)
              </button>
            )}
          </div>
        )}
        <ElegirItem value={item} onChange={setItem} />
        <div className="space-y-1">
          <Label htmlFor="al-cant" className="text-xs">Cantidad {item ? `(${item.unidad})` : ""}</Label>
          <Input id="al-cant" className="h-11 text-lg" inputMode="decimal" value={cantidad} onChange={(e) => setCantidad(e.target.value)} />
        </div>
        <DialogFooter>
          <Button variant="ghost" onClick={onClose}>Cancelar</Button>
          <Button className="h-11 px-6" disabled={!persona || !item || num(cantidad) <= 0 || guardar.isPending} onClick={() => guardar.mutate()}>
            {guardar.isPending && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}Registrar
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

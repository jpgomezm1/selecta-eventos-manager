import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { format, parseISO } from "date-fns";
import { toast } from "sonner";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { es } from "date-fns/locale";
import { ArrowLeft, Trash, Trash2, UtensilsCrossed } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useCan } from "@/hooks/useCan";
import { formatCantidad, hoyISO } from "@/lib/formato";
import { mensajeError } from "@/lib/errores";
import { confirmar } from "@/lib/confirmar";
import { eliminarRegistroCocina, registrosCocina, type RegistroCocina } from "@/integrations/supabase/apiCocina";
import PlanProduccion from "@/components/Cocina/PlanProduccion";
import RecetaEscaladaSheet from "@/components/Cocina/RecetaEscaladaSheet";
import { AlmuerzoDialog, MermaDialog } from "@/components/Cocina/MermasAlmuerzos";

interface SheetState {
  open: boolean;
  platoId: string | null;
  cantidad: number;
  nombre: string;
  unidad?: string;
  base?: number;
}

/** Que la tableta fija no se apague mientras la pantalla está abierta (si el navegador lo permite). */
function usePantallaEncendida() {
  useEffect(() => {
    type Lock = { release: () => Promise<void> };
    const nav = navigator as Navigator & { wakeLock?: { request: (t: "screen") => Promise<Lock> } };
    let lock: Lock | null = null;
    const pedir = () => {
      if (document.visibilityState === "visible" && nav.wakeLock) nav.wakeLock.request("screen").then((l) => (lock = l)).catch(() => {});
    };
    pedir();
    document.addEventListener("visibilitychange", pedir);
    return () => {
      document.removeEventListener("visibilitychange", pedir);
      lock?.release().catch(() => {});
    };
  }, []);
}

/**
 * QA3 idea 5 · "Hoy en cocina": la pantalla de la tableta fija. Solo hoy (y lo atrasado), sin menú
 * ni precios: tandas abiertas con "Listo", lo que sigue para empezar, y dos botones grandes para lo
 * que pasa fuera del plan. Se refresca sola.
 */
/**
 * QA5 · en la tableta todo lo que se toca mide al menos 44 px, también dentro de las ventanas
 * (se abren fuera de la página, en un portal): la clase va en <html> mientras la pantalla está abierta.
 */
function useModoTactil() {
  useEffect(() => {
    document.documentElement.classList.add("tactil");
    return () => document.documentElement.classList.remove("tactil");
  }, []);
}

export default function HoyEnCocinaPage() {
  usePantallaEncendida();
  useModoTactil();
  const can = useCan();
  const puedeMerma = can(["admin", "produccion", "cocina", "bodega_alimentos"]);
  const puedeAlmuerzo = can(["admin", "produccion", "cocina"]);
  const [dialogo, setDialogo] = useState<"merma" | "almuerzo" | null>(null);
  const [sheet, setSheet] = useState<SheetState>({ open: false, platoId: null, cantidad: 0, nombre: "" });
  const [hoy, setHoy] = useState(hoyISO());

  // Si la tableta queda prendida toda la noche, pasa sola al día siguiente.
  useEffect(() => {
    const t = setInterval(() => setHoy(hoyISO()), 60_000);
    return () => clearInterval(t);
  }, []);

  return (
    <div className="mx-auto min-h-screen max-w-5xl space-y-6 px-4 py-5 sm:px-6">
      <header className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <Button asChild variant="ghost" size="icon" className="h-11 w-11" aria-label="Volver a Producción">
            <Link to="/cocina"><ArrowLeft className="h-5 w-5" /></Link>
          </Button>
          <div>
            <h1 className="text-[22px] font-semibold text-foreground">Hoy en cocina</h1>
            <p className="text-[14px] text-muted-foreground first-letter:uppercase">{format(new Date(`${hoy}T12:00:00`), "EEEE d 'de' MMMM", { locale: es })}</p>
          </div>
        </div>
        <div className="grid w-full grid-cols-2 gap-3 sm:w-auto">
          {puedeMerma && (
            <Button variant="outline" className="h-16 gap-2 px-6 text-[16px]" onClick={() => setDialogo("merma")}>
              <Trash className="h-5 w-5" />Se perdió
            </Button>
          )}
          {puedeAlmuerzo && (
            <Button variant="outline" className="h-16 gap-2 px-6 text-[16px]" onClick={() => setDialogo("almuerzo")}>
              <UtensilsCrossed className="h-5 w-5" />Almuerzo
            </Button>
          )}
        </div>
      </header>

      {/* QA4 #17 / QA5 · los tamaños táctiles salen de la clase "tactil" (index.css). */}
      <PlanProduccion
        fechaInicio={hoy}
        fechaFin={hoy}
        onOpen={(platoId, cantidad, nombre, unidad, base) => setSheet({ open: true, platoId, cantidad, nombre, unidad, base })}
      />

      <RegistradoHoy dia={hoy} />

      {dialogo === "merma" && <MermaDialog onClose={() => setDialogo(null)} />}
      {dialogo === "almuerzo" && <AlmuerzoDialog onClose={() => setDialogo(null)} />}
      <RecetaEscaladaSheet
        open={sheet.open}
        onOpenChange={(open) => setSheet((s) => ({ ...s, open }))}
        platoId={sheet.platoId}
        cantidad={sheet.cantidad}
        nombre={sheet.nombre}
        unidad={sheet.unidad}
        base={sheet.base}
      />
    </div>
  );
}

/** QA4 #9 · lo que se registró hoy desde la tableta (mermas y almuerzos), sin costos, y se corrige ahí mismo. */
function RegistradoHoy({ dia }: { dia: string }) {
  const qc = useQueryClient();
  const { data = [] } = useQuery({ queryKey: ["registros-cocina", dia], queryFn: () => registrosCocina(dia, dia), refetchInterval: 60_000 });
  const borrar = useMutation({
    mutationFn: (r: RegistroCocina) => eliminarRegistroCocina(r.tipo, r.id),
    onSuccess: () => {
      toast.success("Borrado; lo descontado volvió al inventario");
      qc.invalidateQueries({ queryKey: ["registros-cocina"] });
      qc.invalidateQueries({ queryKey: ["ingredientes-catalogo"] });
    },
    onError: (e) => toast.error("No se pudo borrar", { description: mensajeError(e) }),
  });
  if (data.length === 0) return null;
  return (
    <section className="space-y-1">
      <h2 className="text-[16px] font-semibold text-foreground">Registrado hoy</h2>
      <ul className="divide-y divide-border border-y border-border">
        {data.map((r) => (
          <li key={`${r.tipo}-${r.id}`} className="flex items-center justify-between gap-3 py-2 text-[14px]">
            <span className="min-w-0">
              {r.tipo === "merma" ? "Se perdió" : "Almuerzo"}: {r.que} · {formatCantidad(r.cantidad, r.unidad)} {r.unidad}
              <span className="block text-[12.5px] text-muted-foreground">
                {[format(parseISO(r.created_at), "h:mm a"), r.persona, r.quien && `por ${r.quien}`, r.notas].filter(Boolean).join(" · ")}
              </span>
            </span>
            {r.puede_borrar && (
              <Button
                variant="outline"
                className="h-11 shrink-0"
                disabled={borrar.isPending}
                onClick={async () => {
                  if (
                    await confirmar({
                      title: `¿Borrar ${r.tipo === "merma" ? "la merma" : "el almuerzo"} de ${r.que}?`,
                      description: "Lo descontado vuelve al inventario.",
                      confirmText: "Borrar",
                      destructive: true,
                    })
                  )
                    borrar.mutate(r);
                }}
              >
                <Trash2 className="mr-1 h-4 w-4" />Borrar
              </Button>
            )}
          </li>
        ))}
      </ul>
    </section>
  );
}

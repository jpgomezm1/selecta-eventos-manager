import { useCan } from "@/hooks/useCan";
import { ACCESO } from "@/types/roles";
import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { addDays, addWeeks, endOfWeek, format, isSameDay, startOfWeek } from "date-fns";
import { es } from "date-fns/locale";
import { CalendarRange, ChefHat, MonitorSmartphone, ChevronLeft, ChevronRight, LayoutList, ListChecks, Trash, Truck } from "lucide-react";
import MermasAlmuerzos from "@/components/Cocina/MermasAlmuerzos";
import PlanProduccion from "@/components/Cocina/PlanProduccion";
import { PageHeader, KPI, KPIFila } from "@/components/Layout/PageHeader";
import { VacioPlano } from "@/components/Layout/SeccionPlana";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { getProduccionPorRango } from "@/integrations/supabase/apiCocina";
import { pruebasEnRango } from "@/integrations/supabase/apiPruebaMenu";
import { cuandoPrueba } from "@/lib/pruebaMenu";
import { Link } from "react-router-dom";
import { formatNumero } from "@/lib/formato";
import EventoProduccionCard from "@/components/Cocina/EventoProduccionCard";
import PlatosConsolidadosTable from "@/components/Cocina/PlatosConsolidadosTable";
import RecetaEscaladaSheet from "@/components/Cocina/RecetaEscaladaSheet";
import Despacho from "@/components/Cocina/Despacho";

type Rango = "proximos" | "dia" | "semana";
type Vista = "por_evento" | "consolidado" | "plan" | "registros" | "despacho";

interface SheetState {
  open: boolean;
  platoId: string | null;
  cantidad: number;
  nombre: string;
  unidad?: string;
  base?: number;
}

export default function CocinaProduccionPage() {
  const can = useCan();
  const verCotizacion = can(ACCESO.cotizacionesVer);
  // QA3 #12 · la bodega de alimentos entra directo a lo que tiene que despachar.
  const esBodegaAlimentos = can(["bodega_alimentos"]) && !can(["admin", "produccion", "cocina"]);
  // Recorrido #44 · la cocina abre viendo lo que viene, no un día vacío.
  const [rango, setRango] = useState<Rango>("proximos");
  const [vista, setVista] = useState<Vista>(() => (esBodegaAlimentos ? "despacho" : "plan"));
  const [fecha, setFecha] = useState<Date>(() => new Date());
  const [sheet, setSheet] = useState<SheetState>({ open: false, platoId: null, cantidad: 0, nombre: "" });

  const { fechaInicio, fechaFin, label } = useMemo(() => {
    if (rango === "proximos") {
      const fin = addDays(fecha, 6);
      return {
        fechaInicio: format(fecha, "yyyy-MM-dd"),
        fechaFin: format(fin, "yyyy-MM-dd"),
        label: isSameDay(fecha, new Date()) ? "Próximos 7 días" : `Del ${format(fecha, "d MMM", { locale: es })} al ${format(fin, "d MMM", { locale: es })}`,
      };
    }
    if (rango === "dia") {
      const ymd = format(fecha, "yyyy-MM-dd");
      const hoy = isSameDay(fecha, new Date());
      const lbl = hoy
        ? `Hoy · ${format(fecha, "EEEE d 'de' MMMM", { locale: es })}`
        : format(fecha, "EEEE d 'de' MMMM", { locale: es });
      return { fechaInicio: ymd, fechaFin: ymd, label: lbl };
    }
    const ini = startOfWeek(fecha, { weekStartsOn: 1 });
    const fin = endOfWeek(fecha, { weekStartsOn: 1 });
    return {
      fechaInicio: format(ini, "yyyy-MM-dd"),
      fechaFin: format(fin, "yyyy-MM-dd"),
      label: `Semana del ${format(ini, "d MMM", { locale: es })} al ${format(fin, "d MMM", { locale: es })}`,
    };
  }, [fecha, rango]);

  const { data: eventos, isLoading, error } = useQuery({
    queryKey: ["cocina-produccion", fechaInicio, fechaFin],
    queryFn: () => getProduccionPorRango(fechaInicio, fechaFin),
  });

  const { data: pruebas = [] } = useQuery({
    queryKey: ["pruebas-menu", "rango", fechaInicio, fechaFin],
    queryFn: () => pruebasEnRango(fechaInicio, fechaFin),
  });

  const handlePrev = () => setFecha((d) => (rango === "dia" ? addDays(d, -1) : rango === "proximos" ? addDays(d, -7) : addWeeks(d, -1)));
  const handleNext = () => setFecha((d) => (rango === "dia" ? addDays(d, 1) : rango === "proximos" ? addDays(d, 7) : addWeeks(d, 1)));
  const handleHoy = () => setFecha(new Date());

  const totalEventos = eventos?.length ?? 0;
  const totalPlatos = useMemo(
    () => (eventos ?? []).reduce((sum, ev) => sum + ev.platos.reduce((s, p) => s + p.cantidad, 0), 0),
    [eventos]
  );

  const openPlato = (platoId: string, cantidad: number, nombre: string) =>
    setSheet({ open: true, platoId, cantidad, nombre, unidad: "porciones" });
  const closeSheet = (open: boolean) => setSheet((s) => ({ ...s, open }));

  return (
    <div className="space-y-6">
      <PageHeader
        title="Producción"
        description="Platos a preparar para los próximos eventos, por día o por semana."
        actions={
          !esBodegaAlimentos && (
            <Button asChild variant="outline" className="h-11 gap-1.5">
              <Link to="/cocina/hoy"><MonitorSmartphone className="h-4 w-4" />Hoy en cocina (tableta)</Link>
            </Button>
          )
        }
      />

      {/* Vista: pestañas subrayadas */}
      <div className="flex overflow-x-auto border-b border-border [scrollbar-width:none] [&::-webkit-scrollbar]:hidden" role="group" aria-label="Vista">
        {([
          ["plan", "Producción", CalendarRange],
          ["por_evento", "Por evento", LayoutList],
          ["consolidado", "Consolidado", ListChecks],
          ["despacho", "Despacho", Truck],
          ["registros", "Mermas y almuerzos", Trash],
        ] as const).map(([k, t, Icono]) => (
          <button
            key={k}
            type="button"
            aria-pressed={vista === k}
            onClick={() => setVista(k)}
            className={cn(
              "-mb-px flex min-h-[44px] shrink-0 items-center gap-1.5 border-b-2 px-3 text-[13px] font-medium",
              vista === k ? "border-primary text-foreground" : "border-transparent text-muted-foreground hover:text-foreground"
            )}
          >
            <Icono className="hidden h-3.5 w-3.5 sm:block" strokeWidth={1.75} />
            {t}
          </button>
        ))}
      </div>

      {/* Rango + navegación (mermas y almuerzos son siempre de hoy) */}
      <div className={cn("flex flex-wrap items-center justify-between gap-x-4 gap-y-2", vista === "registros" && "hidden")}>
        <ToggleGroup
          type="single"
          value={rango}
          onValueChange={(v) => v && setRango(v as Rango)}
          size="sm"
        >
          <ToggleGroupItem value="proximos" className="h-11 px-4 sm:h-9">7 días</ToggleGroupItem>
          <ToggleGroupItem value="dia" className="h-11 px-4 sm:h-9">Día</ToggleGroupItem>
          <ToggleGroupItem value="semana" className="h-11 px-4 sm:h-9">Semana</ToggleGroupItem>
        </ToggleGroup>

        <div className="flex items-center gap-1">
          <Button variant="ghost" size="sm" className="h-11 w-11 p-0 sm:h-9 sm:w-9" onClick={handlePrev} aria-label="Anterior">
            <ChevronLeft className="h-4 w-4" strokeWidth={1.75} />
          </Button>
          <div className="min-w-[10rem] text-center text-[13px] font-medium text-foreground first-letter:uppercase sm:min-w-[220px]">
            {label}
          </div>
          <Button variant="ghost" size="sm" className="h-11 w-11 p-0 sm:h-9 sm:w-9" onClick={handleNext} aria-label="Siguiente">
            <ChevronRight className="h-4 w-4" strokeWidth={1.75} />
          </Button>
          <Button variant="ghost" size="sm" className="h-11 text-muted-foreground sm:h-9" onClick={handleHoy}>
            Hoy
          </Button>
        </div>
      </div>

      {/* QA4 #8 · el plan va por el día en que se cocina; las demás vistas, por la fecha del evento. */}
      {vista !== "registros" && (
        <p className="-mt-3 text-[12.5px] text-muted-foreground">
          {vista === "plan"
            ? "Lo que se cocina en estos días (puede ser para eventos que vienen después)."
            : "Eventos cuya fecha cae en estos días (en el plan salen el día en que se cocinan)."}
        </p>
      )}

      {/* Resumen */}
      {(vista === "por_evento" || vista === "consolidado") && !isLoading && !error && totalEventos > 0 && (
        <KPIFila>
          <KPI kicker="Eventos" value={totalEventos} />
          <KPI kicker="Porciones en el menú" value={totalPlatos} />
        </KPIFila>
      )}

      {/* Pruebas de menú del rango: también se cocinan, en porciones de prueba */}
      {pruebas.length > 0 && vista !== "registros" && (
        <section className="space-y-3" aria-labelledby="pruebas-menu-cocina">
          <h2 id="pruebas-menu-cocina" className="text-[15px] font-semibold text-foreground">Pruebas de menú</h2>
          <p className="text-[12.5px] text-muted-foreground">Las programadas ya están en el plan del día de la prueba y se producen en tanda como cualquier plato.</p>
          {pruebas.map((p) => (
            <div key={p.id} className="space-y-1 border-t border-border pt-3 text-[13px]">
              <p className="flex flex-wrap items-baseline justify-between gap-2">
                <span className="font-medium text-foreground first-letter:uppercase">{cuandoPrueba(p)}</span>
                {verCotizacion ? <Link to={`/cotizaciones/${p.cotizacion_id}`} className="text-primary hover:underline">{p.cotizacion}</Link> : <span className="text-muted-foreground">{p.cotizacion}</span>}
              </p>
              <p className="text-muted-foreground">
                {[p.opcion, `${p.personas} personas`, p.lugar, p.estado === "realizada" ? "Realizada" : null].filter(Boolean).join(" · ")}
              </p>
              <ul className="flex flex-wrap gap-x-4 gap-y-1">
                {p.platos.map((x) => (
                  <li key={x.id}>
                    <button
                      type="button"
                      className="min-h-[32px] text-left hover:underline"
                      onClick={() => setSheet({ open: true, platoId: x.plato_id, cantidad: Number(x.porciones), nombre: x.nombre })}
                    >
                      {x.nombre} <span className="tabular-nums text-muted-foreground">× {formatNumero(x.porciones)}</span>
                    </button>
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </section>
      )}

      {/* Cuerpo */}
      {vista === "plan" ? (
        <PlanProduccion
          fechaInicio={fechaInicio}
          fechaFin={fechaFin}
          onOpen={(platoId, cantidad, nombre, unidad, base) => setSheet({ open: true, platoId, cantidad, nombre, unidad, base })}
        />
      ) : vista === "registros" ? (
        <MermasAlmuerzos />
      ) : vista === "despacho" ? (
        isLoading ? <p className="py-10 text-center text-sm text-muted-foreground">Cargando…</p> : <Despacho eventos={eventos ?? []} />
      ) : isLoading ? (
        <div className="flex flex-col items-center justify-center gap-3 py-20">
          <div className="h-10 w-10 animate-pulse rounded-full bg-muted/70" />
          <p className="text-sm italic text-muted-foreground">Cargando producción…</p>
        </div>
      ) : error ? (
        <p className="border-l-2 border-destructive py-1 pl-3 text-[13px] text-destructive">
          No se pudo cargar la producción: {(error as Error).message}
        </p>
      ) : !eventos || eventos.length === 0 ? (
        <VacioPlano
          icono={ChefHat}
          titulo="Sin eventos en este rango"
          texto={rango === "dia" ? "No hay eventos para esta fecha." : "No hay eventos en estos días."}
        />
      ) : vista === "por_evento" ? (
        <div className="grid gap-x-10 gap-y-8 lg:grid-cols-2">
          {eventos.map((ev) => (
            <EventoProduccionCard key={ev.id} evento={ev} onOpenPlato={openPlato} />
          ))}
        </div>
      ) : (
        <PlatosConsolidadosTable eventos={eventos} onOpenPlato={openPlato} />
      )}

      <RecetaEscaladaSheet
        open={sheet.open}
        onOpenChange={closeSheet}
        platoId={sheet.platoId}
        cantidad={sheet.cantidad}
        nombre={sheet.nombre}
        unidad={sheet.unidad}
        base={sheet.base}
      />
    </div>
  );
}

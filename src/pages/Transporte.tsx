import { EstadoError } from "@/components/EstadoError";
import { useState, useMemo, useEffect } from "react";
import { useQuery } from "@tanstack/react-query";
import { Link, useNavigate } from "react-router-dom";
import { format } from "date-fns";
import { es } from "date-fns/locale";
import { Truck, Search, ChevronLeft, ChevronRight, CalendarRange } from "lucide-react";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { listAllTransporteOrdenes } from "@/integrations/supabase/apiTransporte";
import { parseLocalDate } from "@/lib/dateLocal";
import { PageHeader, KPI, KPIFila } from "@/components/Layout/PageHeader";
import { EstadoPunto, type TonoEstado } from "@/components/Layout/EstadoPunto";
import { PestanasLista, Pestana } from "@/components/Layout/PestanasSubrayadas";
import { Tabs, TabsContent } from "@/components/ui/tabs";
import { cn } from "@/lib/utils";
import { VehiculosPanel } from "@/components/Transporte/VehiculosPanel";
import { PeajesPanel } from "@/components/Transporte/PeajesPanel";
import { ZonasMotoPanel } from "@/components/Transporte/ZonasMotoPanel";

type Estado = "borrador" | "programado" | "finalizado" | "cancelado";

const estadoConfig: Record<Estado, { label: string; tono: TonoEstado }> = {
  borrador: { label: "Borrador", tono: "warning" },
  programado: { label: "Programado", tono: "primary" },
  finalizado: { label: "Finalizado", tono: "muted" },
  cancelado: { label: "Cancelado", tono: "destructive" },
};

function formatTimeRange(inicio: string | null, fin: string | null) {
  if (!inicio && !fin) return "—";
  const fmt = (t: string | null) => (t ? t.slice(0, 5) : "");
  if (inicio && fin) return `${fmt(inicio)}–${fmt(fin)}`;
  return fmt(inicio) || fmt(fin);
}

const ITEMS_PER_PAGE = 15;

export default function TransportePage() {
  const nav = useNavigate();
  const [search, setSearch] = useState("");
  const [estadoFilter, setEstadoFilter] = useState("todos");
  const [currentPage, setCurrentPage] = useState(1);

  const { data: ordenes = [], isLoading, error, refetch } = useQuery({
    queryKey: ["transporte-ordenes"],
    queryFn: listAllTransporteOrdenes,
  });

  useEffect(() => {
    setCurrentPage(1);
  }, [search, estadoFilter]);

  const stats = useMemo(() => {
    const total = ordenes.length;
    const programadas = ordenes.filter((o) => o.estado === "programado").length;
    const borradores = ordenes.filter((o) => o.estado === "borrador").length;
    const finalizadas = ordenes.filter((o) => o.estado === "finalizado").length;
    return { total, programadas, borradores, finalizadas };
  }, [ordenes]);

  const filtered = useMemo(() => {
    return ordenes.filter((o) => {
      const matchSearch =
        search === "" ||
        o.nombre_evento.toLowerCase().includes(search.toLowerCase()) ||
        (o.destino_direccion ?? "").toLowerCase().includes(search.toLowerCase()) ||
        (o.contacto_nombre ?? "").toLowerCase().includes(search.toLowerCase());
      const matchEstado = estadoFilter === "todos" || o.estado === estadoFilter;
      return matchSearch && matchEstado;
    });
  }, [ordenes, search, estadoFilter]);

  const totalPages = Math.max(1, Math.ceil(filtered.length / ITEMS_PER_PAGE));
  const startIndex = (currentPage - 1) * ITEMS_PER_PAGE;
  const paginated = filtered.slice(startIndex, startIndex + ITEMS_PER_PAGE);

  if (error) return <EstadoError error={error} onRetry={() => refetch()} />;

  if (isLoading) {
    return (
      <div className="flex h-64 items-center justify-center">
        <div className="flex flex-col items-center gap-3">
          <div className="h-8 w-8 animate-spin rounded-full border-2 border-border border-t-primary" />
          <p className="text-sm italic text-muted-foreground">Cargando órdenes…</p>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <PageHeader
        title="Transporte"
        description="Los camiones, los peajes y la tarifa de moto. El plan de cada día se arma en Logística de la semana."
        actions={
          /* F3.1.3 · el plan de los camiones vive en Logística de la semana */
          <Button asChild size="sm" variant="ghost" className="gap-1.5 text-primary">
            <Link to="/logistica">
              <CalendarRange className="h-4 w-4" strokeWidth={1.75} />
              Logística de la semana
              <ChevronRight className="h-4 w-4" />
            </Link>
          </Button>
        }
      />

      <Tabs defaultValue="flota">
        <PestanasLista>
          <Pestana value="flota">Camiones</Pestana>
          <Pestana value="peajes">Peajes</Pestana>
          <Pestana value="moto">Moto</Pestana>
          {/* Recorrido #77 · las órdenes son del sistema anterior: solo se ven si quedan */}
          {stats.total > 0 && <Pestana value="ordenes" contador={stats.programadas}>Órdenes anteriores</Pestana>}
        </PestanasLista>

        {/* F2.4.1 · flota */}
        <TabsContent value="flota" className="mt-6"><VehiculosPanel /></TabsContent>

        {/* F2.4.5 · peajes */}
        <TabsContent value="peajes" className="mt-6"><PeajesPanel /></TabsContent>

        {/* F2.4.8 · moto */}
        <TabsContent value="moto" className="mt-6"><ZonasMotoPanel /></TabsContent>

        {/* Órdenes de transporte del sistema anterior (el cálculo nuevo va por tramos y Logística de la semana) */}
        <TabsContent value="ordenes" className="mt-6 space-y-6">
      <section className="space-y-5">
        <div>
          <h2 className="text-[15px] font-semibold text-foreground">Órdenes de transporte</h2>
          <p className="text-[13px] text-muted-foreground">Órdenes de traslado creadas desde el detalle de cada evento (recepción, recogida y destino).</p>
        </div>
        <KPIFila>
          <KPI kicker="Total" value={stats.total} />
          <KPI kicker="Programadas" value={stats.programadas} />
          <KPI kicker="Borradores" value={stats.borradores} tone={stats.borradores > 0 ? "warning" : "neutral"} />
          <KPI kicker="Finalizadas" value={stats.finalizadas} />
        </KPIFila>
      </section>

      {/* Filtros */}
      <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
        <div className="relative max-w-sm flex-1">
          <Search className="absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" strokeWidth={1.75} />
          <Input
            placeholder="Buscar por evento, destino o contacto…"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="h-9 pl-9 text-[13px]"
          />
        </div>
        <Select value={estadoFilter} onValueChange={setEstadoFilter}>
          <SelectTrigger className="h-9 w-full text-[13px] sm:w-56">
            <SelectValue placeholder="Estado" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="todos">Todos los estados</SelectItem>
            <SelectItem value="borrador">Borradores</SelectItem>
            <SelectItem value="programado">Programadas</SelectItem>
            <SelectItem value="finalizado">Finalizadas</SelectItem>
            <SelectItem value="cancelado">Canceladas</SelectItem>
          </SelectContent>
        </Select>
      </div>

      {/* Tabla / empty */}
      {filtered.length === 0 ? (
        <div className="flex flex-col items-center border-y border-border py-10 text-center">
          <Truck className="mb-2 h-6 w-6 text-muted-foreground/60" strokeWidth={1.5} />
          <p className="text-[14px] font-medium text-foreground">
            {ordenes.length === 0 ? "Aún no hay órdenes de transporte" : "Sin resultados"}
          </p>
          <p className="mt-1 max-w-[40ch] text-[12.5px] text-muted-foreground">
            {ordenes.length === 0
              ? "Las órdenes se crean desde el detalle de cada evento."
              : "Ajustar los filtros o la búsqueda."}
          </p>
        </div>
      ) : (
        <div>
          <div className="overflow-x-auto">
            <table className="w-full text-[13px]">
              <thead>
                <tr className="border-b border-border">
                  <Th>Evento</Th>
                  <Th>Fecha</Th>
                  <Th>Estado</Th>
                  <Th>Recepción</Th>
                  <Th>Recogida</Th>
                  <Th>Destino</Th>
                  <Th>Contacto</Th>
                  <Th className="text-right" />
                </tr>
              </thead>
              <tbody>
                {paginated.map((o) => {
                  const cfg = estadoConfig[(o.estado as Estado) ?? "borrador"];
                  return (
                    <tr
                      key={o.id}
                      role="link"
                      tabIndex={0}
                      onClick={() => nav(`/eventos/${o.evento_id}`)}
                      onKeyDown={(e) => {
                        if (e.key === "Enter" && e.target === e.currentTarget) nav(`/eventos/${o.evento_id}`);
                      }}
                      className="group cursor-pointer border-b border-border transition-colors hover:bg-muted/40 focus-visible:bg-muted/40 focus-visible:outline-none"
                    >
                      <td className="max-w-[220px] truncate px-2 py-2.5 font-medium text-foreground">
                        {o.nombre_evento}
                      </td>
                      <td className="whitespace-nowrap px-2 py-2.5 tabular-nums text-muted-foreground">
                        {o.fecha_evento
                          ? format(parseLocalDate(o.fecha_evento) ?? new Date(), "d MMM yyyy", { locale: es })
                          : "—"}
                      </td>
                      <td className="px-2 py-2.5">
                        <EstadoPunto tono={cfg.tono}>{cfg.label}</EstadoPunto>
                      </td>
                      <td className="whitespace-nowrap px-2 py-2.5 tabular-nums text-muted-foreground">
                        {formatTimeRange(o.hora_recepcion_inicio, o.hora_recepcion_fin)}
                      </td>
                      <td className="whitespace-nowrap px-2 py-2.5 tabular-nums text-muted-foreground">
                        {formatTimeRange(o.hora_recogida_inicio, o.hora_recogida_fin)}
                      </td>
                      <td className="max-w-[200px] truncate px-2 py-2.5 text-muted-foreground">
                        {o.destino_direccion || "—"}
                      </td>
                      <td className="whitespace-nowrap px-2 py-2.5 text-muted-foreground">
                        {o.contacto_nombre || "—"}
                      </td>
                      <td className="px-2 py-2.5 text-right">
                        <ChevronRight className="ml-auto h-4 w-4 text-muted-foreground opacity-0 transition-opacity group-hover:opacity-100" />
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          {totalPages > 1 && (
            <div className="mt-4 flex items-center justify-between">
              <p className="text-xs tabular-nums text-muted-foreground">
                {startIndex + 1}–{Math.min(startIndex + ITEMS_PER_PAGE, filtered.length)} de {filtered.length}
              </p>
              <div className="flex items-center gap-1">
                <Button
                  variant="ghost"
                  size="sm"
                  disabled={currentPage === 1}
                  onClick={() => setCurrentPage((p) => p - 1)}
                  className="h-8 w-8 p-0"
                  aria-label="Página anterior"
                >
                  <ChevronLeft className="h-4 w-4" />
                </Button>
                <span className="px-3 text-xs tabular-nums text-muted-foreground">
                  {currentPage} / {totalPages}
                </span>
                <Button
                  variant="ghost"
                  size="sm"
                  disabled={currentPage >= totalPages}
                  onClick={() => setCurrentPage((p) => p + 1)}
                  className="h-8 w-8 p-0"
                  aria-label="Página siguiente"
                >
                  <ChevronRight className="h-4 w-4" />
                </Button>
              </div>
            </div>
          )}
        </div>
      )}
        </TabsContent>
      </Tabs>
    </div>
  );
}

function Th({ children, className }: { children?: React.ReactNode; className?: string }) {
  return (
    <th
      className={cn(
        "px-2 py-2 text-left text-[12px] font-medium text-muted-foreground",
        className
      )}
    >
      {children}
    </th>
  );
}

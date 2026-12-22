import NovedadesPanel from "@/components/Eventos/NovedadesPanel";
import { EncargadoSelector } from "@/components/Eventos/EncargadoSelector";
import { CambioEventoDialog } from "@/components/Eventos/CambioEventoDialog";
import { PlanPagosPanel } from "@/components/Eventos/PlanPagosPanel";
import { EstadoEventoAcciones, LineaEstados } from "@/components/Eventos/EstadoEventoAcciones";
import type { EstadoEvento } from "@/lib/estadosEvento";
import { useCan } from "@/hooks/useCan";
import { formatCOP, hoyISO } from "@/lib/formato";
import { useParams, useNavigate, useSearchParams } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Button } from "@/components/ui/button";
import { Tabs, TabsList, TabsTrigger, TabsContent } from "@/components/ui/tabs";
import { supabase } from "@/integrations/supabase/client";
import { getEventoRequerimiento, getRecargoPersonalEvento } from "@/integrations/supabase/apiCotizador";
import { fetchChecklistData } from "@/integrations/supabase/apiEventoChecklist";
import { computeChecklist } from "@/lib/eventoChecklist";
import { PruebaMenuChip, PruebaMenuPanel } from "@/components/PruebaMenu/PruebaMenuPanel";
import { FacturacionEventoPanel } from "@/components/Eventos/FacturacionEventoPanel";
import { DecisionesCierrePanel } from "@/components/Eventos/DecisionesCierrePanel";
import {
  ArrowLeft,
  ChevronDown,
  Users,
  Truck,
  UtensilsCrossed,
  FileText,
  ShoppingCart,
  DollarSign,
  Building2,
  PlusCircle,
} from "lucide-react";
import { parseLocalDate, formatLocalDate } from "@/lib/dateLocal";
import PersonalPanel from "@/components/Eventos/PersonalPanel";
import PersonalEventoLectura from "@/components/Eventos/PersonalEventoLectura";
import { useAuth } from "@/hooks/useAuth";
import { ACCESO } from "@/types/roles";
import MenajePanel from "@/components/Eventos/MenajePanel";
import TransportePanel from "@/components/Eventos/TransportePanel";
import SolicitudCompraPanel from "@/components/Eventos/SolicitudCompraPanel";
import EventoChecklist from "@/components/Eventos/EventoChecklist";
import CierreEventoPanel from "@/components/Eventos/CierreEventoPanel";
import ConsumosPanel from "@/components/Eventos/ConsumosPanel";
import RentabilidadPanel from "@/components/Eventos/RentabilidadPanel";
import { TercerosEventoCard } from "@/components/Eventos/TercerosEventoCard";
import { ReunionesCliente } from "@/components/Clientes/ReunionesCliente";
import { cn } from "@/lib/utils";
import { nombrePersonal, precioPorPersona, textoRecargo } from "@/lib/cotizacionPersonal";

type EventoHead = {
  id: string;
  nombre_evento: string;
  ubicacion: string;
  fecha_evento: string;
  descripcion: string | null;
  estado_liquidacion: "pendiente" | "liquidado";
  cotizacion_version_id: string | null;
  comercial_encargado?: string | null;
  estado?: string;
  hora_inicio?: string | null;
  hora_fin?: string | null;
  hora_montaje_inicio?: string | null;
  numero_invitados?: number | null;
  encargado_id?: string | null;
  cliente_id?: string | null;
  cotizacion_id?: string | null;
};

async function getEventoHead(id: string): Promise<EventoHead> {
  const { data, error } = await supabase
    .from("eventos")
    .select(`
      *,
      cotizacion_versiones (
        cotizacion_id,
        cotizaciones:cotizaciones!cotizacion_versiones_cotizacion_id_fkey (
          ubicacion_evento,
          comercial_encargado,
          cliente_id
        )
      )
    `)
    .eq("id", id)
    .single();

  if (error) throw error;

  const cotizacionInfo = data.cotizacion_versiones?.cotizaciones;
  const ubicacionEvento = cotizacionInfo?.ubicacion_evento || data.ubicacion;
  const comercialEncargado = cotizacionInfo?.comercial_encargado;
  const clienteId = (cotizacionInfo as { cliente_id?: string | null } | undefined)?.cliente_id ?? null;

  return {
    ...data,
    ubicacion: ubicacionEvento,
    comercial_encargado: comercialEncargado,
    cliente_id: clienteId,
    cotizacion_id: (data.cotizacion_versiones as { cotizacion_id?: string } | null)?.cotizacion_id ?? null,
  } as EventoHead;
}

export default function EventoDetallePage() {
  const { id } = useParams();
  const navigate = useNavigate();
  // F0.7.13 · la pestaña vive en la dirección (?tab=): recargar o compartir el enlace la mantiene.
  // F0.1.8 · márgenes y costos solo para administración, comercial y finanzas.
  const can = useCan();
  const verFinanzas = can(["admin", "comercial", "finanzas"]);
  // QA 21-dic: precios de venta solo para quien vende o lleva la plata; el personal con pago solo para Personal.
  const verPrecios = can(ACCESO.preciosVenta);
  const gestionaPersonal = can(ACCESO.personalGestionar) || can(["finanzas"]);
  const vePersonal = can(ACCESO.personalEventoVer);
  const { user } = useAuth();
  const [searchParams, setSearchParams] = useSearchParams();
  const tabPedida = searchParams.get("tab") ?? "requerimientos";
  const activeTab = tabPedida === "financiero" && !verFinanzas ? "requerimientos" : tabPedida;
  const setActiveTab = (tab: string) =>
    setSearchParams(
      (prev) => {
        const p = new URLSearchParams(prev);
        p.set("tab", tab);
        return p;
      },
      { replace: true }
    );

  const { data: head, isLoading: loadingHead, error: errorHead } = useQuery({
    queryKey: ["evento-head", id],
    queryFn: () => getEventoHead(id!),
    enabled: !!id,
  });

  const { data: req, isLoading: loadingReq, error: errorReq } = useQuery({
    queryKey: ["evento-requerimiento", id],
    queryFn: () => getEventoRequerimiento(id!),
    enabled: !!id,
  });
  const { data: recargoEvento } = useQuery({
    queryKey: ["evento-recargo-personal", id],
    queryFn: () => getRecargoPersonalEvento(id!),
    enabled: !!id && verPrecios,
  });

  const { data: checklistData, refetch: refetchChecklist } = useQuery({
    queryKey: ["evento-checklist", id],
    queryFn: () => fetchChecklistData(id!),
    enabled: !!id,
  });

  const checklist = checklistData ? computeChecklist(checklistData) : null;

  // Valor actual del evento (cotizado + cambios + menaje roto − lo que no salió) y lo que falta por cobrar:
  // el mismo cálculo del cierre (fn_reporte_facturacion_evento). Solo para quien ve dinero.
  const { data: valor } = useQuery({
    queryKey: ["evento-valor", id],
    enabled: !!id && verFinanzas,
    staleTime: 0,
    queryFn: async () => {
      const { data, error } = await supabase.rpc("fn_reporte_facturacion_evento", { p_evento_id: id! });
      if (error) throw error;
      const r = data as { total_a_facturar?: number; prefactura?: { saldo?: number; anticipos?: number } } | null;
      return {
        total: Number(r?.total_a_facturar ?? 0),
        porCobrar: Number(r?.prefactura?.saldo ?? 0),
        pagado: Number(r?.prefactura?.anticipos ?? 0),
      };
    },
  });

  const isLoading = loadingHead || loadingReq;
  const hasError = errorHead || errorReq;

  if (isLoading) {
    return (
      <div className="flex h-64 items-center justify-center">
        <div className="flex flex-col items-center gap-3">
          <div className="h-8 w-8 animate-spin rounded-full border-2 border-border border-t-primary" />
          <p className="text-sm italic text-muted-foreground">Cargando evento…</p>
        </div>
      </div>
    );
  }

  if (hasError || !head || !req) {
    return (
      <div className="flex h-64 flex-col items-center justify-center">
        <FileText className="mb-3 h-8 w-8 text-muted-foreground/60" strokeWidth={1.5} />
        <p className="font-serif text-[18px] text-foreground">No se pudo cargar el evento</p>
        <p className="mt-1 text-[12.5px] text-muted-foreground">
          Probablemente haya sido eliminado o no se tenga acceso.
        </p>
        <Button onClick={() => navigate("/eventos")} variant="outline" size="sm" className="mt-4 gap-2">
          <ArrowLeft className="h-3.5 w-3.5" strokeWidth={1.75} />
          Volver a Eventos
        </Button>
      </div>
    );
  }

  const totalRequerimiento = req.totalCotizacion;

  // QA 21-dic (hallazgo 2): la ruta queda abierta para el encargado del evento (registra consumos
  // desde "Mis eventos de hoy" aunque su rol no tenga Eventos); los demás sin acceso no ven la ficha.
  const esEncargado = !!user && head.encargado_id === user.id;
  if (!can(ACCESO.eventos) && !esEncargado) {
    return (
      <div className="flex h-64 flex-col items-center justify-center text-center">
        <p className="font-serif text-[18px] text-foreground">No tienes acceso a este evento</p>
        <Button onClick={() => navigate("/")} variant="outline" size="sm" className="mt-4">Ir a mi inicio</Button>
      </div>
    );
  }

  return (
    <div className="space-y-7">
      <div className="-mt-2">
        <Button
          variant="ghost"
          size="sm"
          onClick={() => navigate("/eventos")}
          className="-ml-2 h-7 gap-1.5 text-[11.5px] text-muted-foreground hover:text-foreground"
        >
          <ArrowLeft className="h-3.5 w-3.5" strokeWidth={1.75} />
          Eventos
        </Button>
      </div>

      {/* Encabezado: nombre y datos en una línea; etapas; una acción principal; valor a la derecha. */}
      <header className="space-y-5 border-b border-border pb-6">
        <div className="flex flex-col gap-4 md:flex-row md:items-start md:justify-between">
          <div className="min-w-0 space-y-2">
            <h1 className="font-serif text-[30px] leading-[1.1] tracking-[-0.02em] text-foreground md:text-[38px]">
              {head.nombre_evento}
            </h1>
            <p className="text-[13px] text-muted-foreground">
              {[
                fechaLarga(head.fecha_evento),
                horario(head),
                head.ubicacion || "Sin ubicación",
                head.numero_invitados ? `${head.numero_invitados} invitados` : null,
                head.comercial_encargado,
              ]
                .filter(Boolean)
                .join(" · ")}
            </p>
          </div>

          {verFinanzas && valor && (
            <div className="shrink-0 md:text-right">
              {/* Recorrido #100 · antes de IVA, con cambios y consumos: por eso no coincide con el total cotizado */}
              <p className="text-[11px] font-medium uppercase tracking-[0.12em] text-muted-foreground" title="Total cotizado más cambios, consumos y menaje cobrado, antes de IVA">
                A facturar · antes de IVA
              </p>
              <p className="font-serif text-[28px] leading-none tracking-tight tabular-nums text-foreground md:text-[34px]">
                {formatCOP(valor.total || totalRequerimiento)}
              </p>
              {head.estado === "cancelado" ? (
                // QA2 #19 · cancelado no se cobra: lo pagado se queda como ingreso por cancelación.
                <p className="mt-1 text-[12.5px] tabular-nums text-muted-foreground">
                  Cancelado · no se cobra{valor.pagado > 0.5 ? ` · se retienen ${formatCOP(valor.pagado)} pagados` : ""}
                </p>
              ) : valor.porCobrar > 0.5 ? (
                <button
                  type="button"
                  onClick={() => setActiveTab("financiero")}
                  className="mt-1 text-[12.5px] tabular-nums text-warning hover:underline"
                >
                  Por cobrar {formatCOP(valor.porCobrar)}
                </button>
              ) : (
                <p className="mt-1 text-[12.5px] text-muted-foreground">Sin saldo por cobrar</p>
              )}
            </div>
          )}
        </div>

        <LineaEstados estado={(head.estado ?? "confirmado") as EstadoEvento} />

        <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
          <EstadoEventoAcciones
            eventoId={head.id}
            estado={(head.estado ?? "confirmado") as EstadoEvento}
            fechaEvento={head.fecha_evento}
          >
            {["tentativo", "confirmado", "congelado"].includes(head.estado ?? "") && can(["admin", "comercial"]) && (
              <CambioEventoDialog
                eventoId={head.id}
                estado={head.estado ?? ""}
                invitados={head.numero_invitados}
                horaInicio={head.hora_inicio}
                horaFin={head.hora_fin}
              />
            )}
          </EstadoEventoAcciones>
          <span className="hidden h-5 w-px bg-border sm:block" aria-hidden />
          <EncargadoSelector
            eventoId={head.id}
            encargadoId={head.encargado_id}
            editable={can(["admin", "comercial"]) && head.estado !== "cerrado_operativo" && head.estado !== "cancelado"}
          />
          {head.cotizacion_id && (
            <PruebaMenuChip cotizacionId={head.cotizacion_id} onClick={() => setActiveTab("requerimientos")} />
          )}
          {(head.estado_liquidacion === "liquidado" || head.fecha_evento < hoyISO()) && (
            <span className={cn("text-[12.5px]", head.estado_liquidacion === "liquidado" ? "text-muted-foreground" : "text-warning")}>
              {head.estado_liquidacion === "liquidado" ? "Personal liquidado" : "Personal sin liquidar"}
            </span>
          )}
        </div>
      </header>

      {/* Progreso: una línea con la barra y lo siguiente; la lista completa se abre aparte. */}
      {checklist && (
        <details className="group border-b border-border pb-4">
          <summary className="flex cursor-pointer list-none items-center gap-4 [&::-webkit-details-marker]:hidden">
            <span className="text-[13px] tabular-nums text-foreground">
              {checklist.completedCount} de {checklist.totalCount} tareas
            </span>
            <span className="h-1 flex-1 overflow-hidden rounded-full bg-muted">
              <span className="block h-full rounded-full bg-primary/80" style={{ width: `${checklist.percent}%` }} />
            </span>
            <span className="hidden max-w-[45%] truncate text-[12.5px] text-muted-foreground sm:inline">
              {siguiente(checklist.items)}
            </span>
            <ChevronDown className="h-4 w-4 shrink-0 text-muted-foreground transition-transform group-open:rotate-180" aria-hidden />
          </summary>
          <div className="pt-3">
            <EventoChecklist checklist={checklist} onItemClick={(tab) => setActiveTab(tab)} sinResumen />
          </div>
        </details>
      )}

      {/* Tabs */}
      <Tabs value={activeTab} onValueChange={setActiveTab}>
        <TabsList className="flex h-auto w-full justify-start gap-0 overflow-x-auto rounded-none border-b border-border bg-transparent p-0 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
          <EditorialTab value="requerimientos" icon={FileText} label="Requerimientos" />
          {vePersonal && <EditorialTab value="personal" icon={Users} label="Personal" />}
          <EditorialTab value="menaje" icon={UtensilsCrossed} label="Menaje" />
          <EditorialTab value="compras" icon={ShoppingCart} label="Compras" />
          <EditorialTab value="transporte" icon={Truck} label="Transporte" />
          <EditorialTab value="consumos" icon={PlusCircle} label="Consumos" />
          {verFinanzas && <EditorialTab value="financiero" icon={DollarSign} label="Financiero" />}
        </TabsList>

        {/* Tab: Requerimientos */}
        <TabsContent value="requerimientos" className="mt-6">
          <section className="space-y-8">
            <p className="text-[13px] text-muted-foreground">Lo que se le vendió al cliente, con los cambios ya aplicados.</p>
            <div className="space-y-8">
              <SeccionTabla
                titulo="Menú y platos"
                emptyHint="Este evento no tiene platos en el requerimiento original."
                conPrecios={verPrecios}
                icon={UtensilsCrossed}
                rows={req.platos.map((p) => ({ nombre: p.nombre, precio: p.precio_unitario, cantidad: p.cantidad, subtotal: p.subtotal }))}
              />
              <SeccionTabla
                titulo="Personal requerido"
                emptyHint="No se definió personal en la cotización."
                conPrecios={verPrecios}
                icon={Users}
                rows={[
                  ...req.personal.map((p) => ({ nombre: nombrePersonal(p), precio: precioPorPersona(p), cantidad: p.cantidad, subtotal: p.subtotal })),
                  // QA2 #22 · el recargo de ley cobrado va en su línea, como en la propuesta.
                  ...(recargoEvento && recargoEvento.total > 0
                    ? [{ nombre: `Recargo de ley (${textoRecargo(recargoEvento.detalle)})`, precio: recargoEvento.total, cantidad: 1, subtotal: recargoEvento.total }]
                    : []),
                ]}
              />
              <SeccionTabla
                titulo="Logística y transporte"
                emptyHint="No se definió transporte en la cotización."
                conPrecios={verPrecios}
                icon={Truck}
                rows={req.transportes.map((t) => ({ nombre: t.lugar, precio: t.tarifa_unitaria, cantidad: t.cantidad, subtotal: t.subtotal }))}
              />
              <SeccionTabla
                titulo="Menaje"
                emptyHint="No se definió menaje en la cotización."
                conPrecios={verPrecios}
                icon={UtensilsCrossed}
                rows={(req.menaje ?? []).map((m) => ({ nombre: m.nombre, precio: m.precio_alquiler, cantidad: m.cantidad, subtotal: m.subtotal }))}
              />
              <SeccionTabla
                titulo="Salón / lugar"
                emptyHint="No se seleccionó un lugar en la cotización."
                conPrecios={verPrecios}
                icon={Building2}
                rows={req.lugar
                  ? [{
                      nombre:
                        [req.lugar.nombre, req.lugar.ciudad].filter(Boolean).join(", ") +
                        ((req.lugar as { pagadoPorCliente?: boolean }).pagadoPorCliente ? " · lo paga el cliente directamente" : ""),
                      precio: req.lugar.precio,
                      cantidad: 1,
                      subtotal: req.lugar.precio,
                    }]
                  : []}
              />

              {id && can(["admin", "comercial", "finanzas", "compras", "logistica", "bodega", "gerencia"]) && <TercerosEventoCard eventoId={id} />}

              {head.cotizacion_id && head.cotizacion_version_id && can(["admin", "comercial", "produccion", "compras", "finanzas"]) && (
                <div className="border-t border-border pt-6">
                  <PruebaMenuPanel
                    cotizacionId={head.cotizacion_id}
                    versiones={[{ id: head.cotizacion_version_id, nombre_opcion: "Opción aprobada", is_definitiva: true }]}
                  />
                </div>
              )}

              {head.cliente_id && can(["admin", "comercial"]) && (
                <div className="border-t border-border pt-6">
                  <ReunionesCliente clienteId={head.cliente_id} compacto />
                </div>
              )}

              {verPrecios && <div className="flex items-baseline justify-between border-t border-border pt-4">
                <span className="text-[13px] font-medium text-foreground">Total cotizado <span className="font-normal text-muted-foreground">(sin cambios ni consumos)</span></span>
                <span className="font-serif text-[24px] leading-none tracking-tight tabular-nums text-foreground">
                  {formatCOP(totalRequerimiento)}
                </span>
              </div>}
            </div>
          </section>
        </TabsContent>

        <TabsContent value="personal" className="mt-6">
          {!vePersonal ? null : !gestionaPersonal ? <PersonalEventoLectura eventoId={head.id} /> : <PersonalPanel
            eventoId={head.id}
            fechaEvento={head.fecha_evento}
            estadoLiquidacion={head.estado_liquidacion}
            nombreEvento={head.nombre_evento}
            ubicacion={head.ubicacion}
            onChanged={() => refetchChecklist()}
          />}
        </TabsContent>

        <TabsContent value="menaje" className="mt-6">
          <MenajePanel
            eventoId={head.id}
            fechaEvento={head.fecha_evento}
            eventoInfo={{
              nombre_evento: head.nombre_evento,
              fecha_evento: head.fecha_evento,
              ubicacion: head.ubicacion,
              comercial_encargado: head.comercial_encargado,
            }}
            onChanged={() => refetchChecklist()}
          />
        </TabsContent>

        <TabsContent value="compras" className="mt-6">
          <Seccion titulo="Solicitudes de compra">
            <SolicitudCompraPanel eventoId={head.id} estadoEvento={head.estado ?? null} onChanged={() => refetchChecklist()} />
          </Seccion>
        </TabsContent>

        <TabsContent value="transporte" className="mt-6">
          <TransportePanel eventoId={head.id} />
        </TabsContent>

        {/* Pestaña propia y no dentro de Financiero: el comercial la abre
            durante el evento, con el celular, y no debería tener que pasar por
            la pantalla de márgenes para registrar dos botellas de vino. */}
        <TabsContent value="consumos" className="mt-6">
          <div className="space-y-10">
            {/* QA3 #18 · cocina no ve lo que se le cobra al cliente; el encargado del evento sí (los registra). */}
            {(verPrecios || esEncargado) && <ConsumosPanel eventoId={head.id} encargadoId={head.encargado_id} />}
            <NovedadesPanel eventoId={head.id} encargadoId={head.encargado_id} />
          </div>
        </TabsContent>

        {verFinanzas && <TabsContent value="financiero" className="mt-6 space-y-12">
          <Seccion titulo="Facturación" descripcion="Con qué empresa se factura. La define Finanzas.">
            <FacturacionEventoPanel eventoId={head.id} />
          </Seccion>
          <PlanPagosPanel eventoId={head.id} />
          <Seccion titulo="Sobrecostos del evento" descripcion="Horas extra y compras durante el evento: Finanzas decide si se le cobran al cliente o las asume Selecta.">
            <DecisionesCierrePanel eventoId={head.id} />
          </Seccion>

          <Seccion titulo="Rentabilidad" descripcion="Ingresos, costos y margen del evento.">
            <RentabilidadPanel eventoId={head.id} />
          </Seccion>

          <Seccion titulo="Cierre" descripcion="Lo que hay que facturar al cliente.">
            {/* El reporte trae todo desde fn_reporte_facturacion_evento: el
                total cotizado sale de cotizaciones.total_cotizado (que
                respeta descuentos y lugar), no de sumar los requerimientos. */}
            <CierreEventoPanel eventoId={head.id} />
          </Seccion>
        </TabsContent>}
      </Tabs>
    </div>
  );
}

/* ============= helpers ============= */

const hhmm = (t?: string | null) => (t ? t.slice(0, 5) : null);

/** "18:00–23:00 (montaje 13:00)" o null. */
function horario(e: { hora_inicio?: string | null; hora_fin?: string | null; hora_montaje_inicio?: string | null }): string | null {
  if (!hhmm(e.hora_inicio) || !hhmm(e.hora_fin)) return null;
  return `${hhmm(e.hora_inicio)}–${hhmm(e.hora_fin)}${hhmm(e.hora_montaje_inicio) ? ` (montaje ${hhmm(e.hora_montaje_inicio)})` : ""}`;
}

/** "Sábado, 23 de enero de 2027": solo la primera letra en mayúscula. */
function fechaLarga(fecha: string): string {
  const t = formatLocalDate(fecha, "es-CO", { weekday: "long", day: "numeric", month: "long", year: "numeric" });
  return t.charAt(0).toUpperCase() + t.slice(1);
}

/** Lo siguiente por hacer en la lista de progreso. */
function siguiente(items: Array<{ label: string; completed: boolean }>): string {
  const pendiente = items.find((i) => !i.completed);
  return pendiente ? `Sigue: ${pendiente.label}` : "Todo listo";
}

function EditorialTab({
  value,
  icon: Icon,
  label,
}: {
  value: string;
  icon: typeof FileText;
  label: string;
}) {
  return (
    <TabsTrigger
      value={value}
      className="-mb-px flex min-h-[44px] shrink-0 items-center gap-1.5 rounded-none border-b-2 border-transparent bg-transparent px-3 text-[13px] font-medium text-muted-foreground shadow-none data-[state=active]:border-primary data-[state=active]:bg-transparent data-[state=active]:text-foreground data-[state=active]:shadow-none"
    >
      <Icon className="h-3.5 w-3.5" strokeWidth={1.75} />
      {label}
    </TabsTrigger>
  );
}

/* =======================
 *   SUB-COMPONENTES
 * ======================= */

/** Sección sin tarjeta: título, descripción opcional y contenido, separada por espacio. */
function Seccion({ titulo, descripcion, children }: { titulo: string; descripcion?: string; children: React.ReactNode }) {
  return (
    <section className="space-y-4">
      <div>
        <h2 className="text-[15px] font-semibold text-foreground">{titulo}</h2>
        {descripcion && <p className="text-[13px] text-muted-foreground">{descripcion}</p>}
      </div>
      {children}
    </section>
  );
}

function SeccionTabla({
  titulo,
  rows,
  emptyHint,
  icon: Icon,
  conPrecios,
}: {
  conPrecios: boolean;
  titulo: string;
  emptyHint: string;
  icon: typeof FileText;
  rows: Array<{ nombre: string; precio: number; cantidad: number; subtotal: number }>;
}) {
  return (
    <div className="space-y-3">
      <div className="flex items-baseline justify-between">
        <div className="flex items-center gap-2">
          <Icon className="h-3.5 w-3.5 text-muted-foreground" strokeWidth={1.75} />
          <h3 className="text-[14px] font-semibold text-foreground">{titulo}</h3>
        </div>
        <span className="text-[11px] font-medium tabular-nums text-muted-foreground">
          {rows.length}
        </span>
      </div>

      {rows.length === 0 ? (
        <p className="py-4 text-[12.5px] italic text-muted-foreground">{emptyHint}</p>
      ) : (
        <div className="overflow-x-auto">
          <Table>
            <TableHeader>
              <TableRow className="border-border hover:bg-transparent">
                <TableHead className="text-[10.5px] font-semibold uppercase tracking-[0.14em] text-muted-foreground">
                  Item
                </TableHead>
                {conPrecios && <TableHead className="text-right text-[10.5px] font-semibold uppercase tracking-[0.14em] text-muted-foreground">
                  Precio unit.
                </TableHead>}
                <TableHead className="text-center text-[10.5px] font-semibold uppercase tracking-[0.14em] text-muted-foreground">
                  Cant.
                </TableHead>
                {conPrecios && <TableHead className="text-right text-[10.5px] font-semibold uppercase tracking-[0.14em] text-muted-foreground">
                  Subtotal
                </TableHead>}
              </TableRow>
            </TableHeader>
            <TableBody>
              {rows.map((r, i) => (
                <TableRow key={i} className="border-border">
                  <TableCell className="text-[13px] text-foreground">{r.nombre}</TableCell>
                  {conPrecios && <TableCell className="text-right tabular-nums text-muted-foreground">
                    {formatCOP(r.precio)}
                  </TableCell>}
                  <TableCell className="text-center tabular-nums text-foreground">
                    {r.cantidad}
                  </TableCell>
                  {conPrecios && <TableCell className="text-right font-medium tabular-nums text-foreground">
                    {formatCOP(r.subtotal)}
                  </TableCell>}
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      )}
    </div>
  );
}
